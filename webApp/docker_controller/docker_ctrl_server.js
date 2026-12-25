//v20261225
const Docker = require('dockerode');
const express = require('express');
const path = require('path');
const os = require('os');

const docker = new Docker({ socketPath: '/var/run/docker.sock' });
const app = express();

app.use(express.json());

//-------------------设置----------------------------
//该网页运行的端口：
const WEB_PORT = 3876;
const NTFY_URL = 'https://ntfy.hotine.wang/htesp32';
const NTFY_INTERVAL_MS = 10 * 60 * 1000;
const TOP_N_CONTAINERS = 7;
// 容器 stats 短时缓存时长（毫秒）：多个页面/推送任务共用一次采样结果
const STATS_TTL_MS = 2500;

// 是否向 ntfy 推送 ESP32 的 drawcmd 消息：
// 环境变量 NTFY_ENABLED，默认开启；设为 false / 0 / no / off 时关闭推送
/*const NTFY_ENABLED = !['false', '0', 'no', 'off'].includes(
    String(process.env.NTFY_ENABLED ?? '').trim().toLowerCase()
);*/
const NTFY_ENABLED = false;
// ntfy 访问令牌：环境变量 NTFY_TOKEN，未设置时使用内置值
const NTFY_TOKEN = process.env.NTFY_TOKEN || 'tk_mkh7znahjadntstp7648qmsuolikc';

// 运行时间文案中文化：docker 的 Status 形如 "Up 5 minutes (Paused)" / "Exited (0) 3 minutes ago"
function formatUptime(status) {
    if (!status) return '-';

    const unitMap = {
        second: '秒', seconds: '秒',
        minute: '分钟', minutes: '分钟',
        hour: '小时', hours: '小时',
        day: '天', days: '天',
        week: '周', weeks: '周',
        month: '个月', months: '个月',
        year: '年', years: '年'
    };
    // "3 minutes ago" -> "3分钟前"；"5 hours" -> "5小时"
    let s = String(status).replace(
        /(\d+)\s*(seconds?|minutes?|hours?|days?|weeks?|months?|years?)(\s+ago)?\b/g,
        (m, num, unit, ago) => `${num}${unitMap[unit]}${ago ? '前' : ''}`
    );

    if (s.startsWith('Up ')) s = '运行 ' + s.slice(3);
    else if (s.startsWith('Exited ')) s = '已停止 ' + s.slice(7);
    else if (s.startsWith('Restarting ')) s = '重启中 ' + s.slice(11);
    else if (s === 'Created') s = '已创建';
    else if (s === 'Dead') s = '已失效';
    else if (s === 'Removal In Progress') s = '删除中';

    return s.replace('(Paused)', '(已暂停)');
}

async function getContainerStats(container) {
    try {
        const stats = await container.stats({ stream: false });

        // 1. CPU 百分比（占整机，0~100）
        // system_cpu_usage 已是整机所有核心的累计时间，不能再乘在线核心数
        const cpuUsage = stats.cpu_stats?.cpu_usage?.total_usage || 0;
        const preCpuUsage = stats.precpu_stats?.cpu_usage?.total_usage || 0;
        const systemUsage = stats.cpu_stats?.system_cpu_usage || 0;
        const preSystemUsage = stats.precpu_stats?.system_cpu_usage || 0;

        const cpuDelta = cpuUsage - preCpuUsage;
        const systemDelta = systemUsage - preSystemUsage;

        const cpuPercent =
            cpuDelta > 0 && systemDelta > 0
                ? Math.min(100, (cpuDelta / systemDelta) * 100)
                : 0;

        // 2. 内存使用量（扣减文件缓存，兼容 cgroup v1 / v2）
        const rawMemUsage = stats.memory_stats?.usage || 0;
        const memStats = stats.memory_stats?.stats || {};
        const cacheUsage =
            memStats.inactive_file ??
            memStats.total_inactive_file ??
            memStats.cache ??
            0;
        const memUsage = Math.max(0, rawMemUsage - Math.min(cacheUsage, rawMemUsage));

        // 3. 内存百分比（按整机总内存计算占比，限制在 0~100）
        const totalMem = os.totalmem();
        const memPercent = totalMem > 0 ? Math.min(100, (memUsage / totalMem) * 100) : 0;

        // 展示用：≥1GB 用 GB，否则用 MB
        const memoryStr = memUsage >= 1024 * 1024 * 1024
            ? `${(memUsage / 1024 / 1024 / 1024).toFixed(2)} GB`
            : `${(memUsage / 1024 / 1024).toFixed(2)} MB`;

        return {
            cpu: parseFloat(cpuPercent.toFixed(2)),
            memory: memUsage,
            memoryPercent: parseFloat(memPercent.toFixed(2)),
            memoryStr
        };
    } catch (e) {
        return { cpu: 0, memory: 0, memoryPercent: 0, memoryStr: "-" };
    }
}

// 容器 stats 短时缓存：同一容器在 TTL 内复用同一次采样（并发的请求共用同一个 promise）
const statsCache = new Map(); // id -> { t, promise }

function getContainerStatsCached(id, container) {
    const now = Date.now();
    const hit = statsCache.get(id);
    if (hit && now - hit.t < STATS_TTL_MS) return hit.promise;

    const promise = getContainerStats(container);
    statsCache.set(id, { t: now, promise });

    // 顺手清理过期条目，避免容器被删除后缓存无限增长
    if (statsCache.size > 32) {
        for (const [key, value] of statsCache) {
            if (now - value.t >= STATS_TTL_MS) statsCache.delete(key);
        }
    }
    return promise;
}

// 容器名兜底：Names 缺失时退化成短 ID
function containerName(info) {
    return info.Names?.[0]?.replace(/^\//, '') || info.Id.slice(0, 12);
}

app.get('/api/containers', async (req, res) => {
    try {
        const containers = await docker.listContainers({ all: true });
        const data = await Promise.all(containers.map(async (info) => {
            const container = docker.getContainer(info.Id);
            let stats = { cpu: 0, memory: 0, memoryPercent: 0, memoryStr: "0 MB" };
            if (info.State === 'running') stats = await getContainerStatsCached(info.Id, container);
            return {
                id: info.Id,
                name: containerName(info),
                state: info.State,
                uptime: formatUptime(info.Status),
                cpu: stats.cpu,
                memory: stats.memory,
                memoryStr: stats.memoryStr
            };
        }));
        res.json(data);
    } catch (err) { res.status(500).json({ error: err.message }); }
});

// 容器操作白名单
const ACTIONS = {
    start: (c) => c.start(),
    stop: (c) => c.stop(),
    restart: (c) => c.restart(),
    unpause: (c) => c.unpause()
};

app.post('/api/action', async (req, res) => {
    try {
        const { id, action } = req.body || {};
        if (!id || typeof ACTIONS[action] !== 'function') {
            return res.status(400).json({ error: '无效的 id 或 action' });
        }
        await ACTIONS[action](docker.getContainer(id));
        res.json({ success: true });
    } catch (err) { res.status(500).json({ error: err.message }); }
});

app.get('/', (req, res) => res.sendFile(path.join(__dirname, 'index.html')));

function formatNowTime() {
    const d = new Date();
    const pad = (n) => String(n).padStart(2, '0');
    return `${d.getFullYear()}/${pad(d.getMonth() + 1)}/${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
}

function buildDrawCmdData(subTitle, items) {
    let p = "";
    if(subTitle=="CPU"){
        p="1/2"
    }else if(subTitle=="MEM"){
        p="2/2"
    }
    const cmdLines = [
        'fillRect,0,0,128,128,0x5FA',
        `printText,4,4,2,0xFFFF,NULL,false,NULL,DOCKER ${subTitle}`,
        `printText,4,21,1,0xFFFF,NULL,false,NULL,Page:${p}`,
        'drawLine,4,32,122,32,0xFFFF'
    ];

    items.forEach((item, idx) => {
        const y = 39 + idx * 10;
        cmdLines.push(`printText,4,${y},1,0xFFFF,NULL,false,NULL,${item}`);
    });

    cmdLines.push(
        'drawLine,4,113,122,113,0xFFFF',
        `printText,13,118,1,0xFFFF,NULL,false,NULL,${formatNowTime()}`
    );

    return cmdLines.join('\n');
}

async function postNtfyDrawCmd(subTitle, items) {
    const payload = {
        channel: 'all',
        title: 'DOCKER',
        maxItem: '2',
        data_type: 'drawcmd',
        data: buildDrawCmdData(subTitle, items)
    };

    const resp = await fetch(NTFY_URL, {
        method: 'POST',
        headers: {
            'Content-Type': 'application/json; charset=utf-8',
            'Authorization': `Bearer ${NTFY_TOKEN}`
        },
        body: JSON.stringify(payload),
        signal: AbortSignal.timeout(10000)
    });
    // fetch 对 4xx/5xx 不会抛异常，需手动检查，否则推送失败是静默的
    if (!resp.ok) {
        const text = await resp.text().catch(() => '');
        throw new Error(`HTTP ${resp.status} ${text}`.trim());
    }
}

function formatTopItems(runningList, sortBy) {
    return [...runningList]
        .sort((a, b) => b[sortBy] - a[sortBy])
        .slice(0, TOP_N_CONTAINERS)
        .map(c => {
            const rawPct = sortBy === 'memory' ? (c.memoryPercent || 0) : (c.cpu || 0);
            const pct = `${Math.round(rawPct)}%`.padStart(3, ' ');
            return `${pct} - ${c.name}`;
        });
}

// 防止多轮定时任务重叠：上一轮推送还没结束时，下一轮直接跳过
let ntfyPushing = false;

async function sendTopStatsToNtfy() {
    if (!NTFY_ENABLED) return;
    if (ntfyPushing) return;
    ntfyPushing = true;
    try {
        const containers = await docker.listContainers({ all: true });
        const runningList = (await Promise.all(
            containers.map(async (info) => {
                if (info.State !== 'running') return null;
                const container = docker.getContainer(info.Id);
                const stats = await getContainerStatsCached(info.Id, container);
                return {
                    name: containerName(info),
                    cpu: stats.cpu || 0,
                    memory: stats.memory || 0,
                    memoryPercent: stats.memoryPercent || 0
                };
            })
        )).filter(Boolean);

        // 1. 先发送内存降序（最多 7 条）
        const memItems = formatTopItems(runningList, 'memory');
        await postNtfyDrawCmd('MEM', memItems);

        // 2. 间隔 1 秒后发送 CPU 降序（最多 7 条）
        await new Promise(resolve => setTimeout(resolve, 1000));
        const cpuItems = formatTopItems(runningList, 'cpu');
        await postNtfyDrawCmd('CPU', cpuItems);
    } catch (e) {
        console.error('ntfy 推送失败:', e.message);
    } finally {
        ntfyPushing = false;
    }
}

app.listen(WEB_PORT, '0.0.0.0', () => {
    console.log(`管理面板运行在: http://localhost:${WEB_PORT}`);
    if (!NTFY_ENABLED) {
        console.log('ntfy 推送已关闭（环境变量 NTFY_ENABLED=false），不向 ESP32 发送消息');
        return;
    }
    sendTopStatsToNtfy();
    setInterval(sendTopStatsToNtfy, NTFY_INTERVAL_MS);
});