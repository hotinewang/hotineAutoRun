//v20261126-ntfy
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

// 格式化运行时间
function formatUptime(status) {
    return status.replace('Up ', '').replace('Exited ', '已停止 ');
}

async function getContainerStats(container) {
    try {
        const stats = await container.stats({ stream: false });

        // 1. CPU 百分比（乘以在线核心数，与 docker stats 一致）
        const cpuUsage = stats.cpu_stats?.cpu_usage?.total_usage || 0;
        const preCpuUsage = stats.precpu_stats?.cpu_usage?.total_usage || 0;
        const systemUsage = stats.cpu_stats?.system_cpu_usage || 0;
        const preSystemUsage = stats.precpu_stats?.system_cpu_usage || 0;

        const cpuDelta = cpuUsage - preCpuUsage;
        const systemDelta = systemUsage - preSystemUsage;
        const onlineCpus =
            stats.cpu_stats?.online_cpus ||
            stats.cpu_stats?.cpu_usage?.percpu_usage?.length ||
            1;

        const cpuPercent =
            cpuDelta > 0 && systemDelta > 0
                ? ((cpuDelta / systemDelta) * onlineCpus * 100).toFixed(2)
                : "0.00";

        // 2. 内存使用量（扣减文件缓存，兼容 cgroup v1 / v2）
        const rawMemUsage = stats.memory_stats?.usage || 0;
        const cacheUsage =
            stats.memory_stats?.stats?.inactive_file ??
            stats.memory_stats?.stats?.cache ??
            0;
        const memUsage = Math.max(0, rawMemUsage - cacheUsage);

        // 修改为（按整机总内存计算占比）：
        const totalMem = os.totalmem();
        const memPercent = totalMem > 0 ? (memUsage / totalMem) * 100 : 0;

        return {
            cpu: parseFloat(cpuPercent),
            memory: memUsage,
            memoryPercent: parseFloat(memPercent.toFixed(2)),
            memoryStr: `${(memUsage / 1024 / 1024).toFixed(2)} MB`
        };
    } catch (e) {
        return { cpu: 0, memory: 0, memoryStr: "-" };
    }
}

app.get('/api/containers', async (req, res) => {
    try {
        const containers = await docker.listContainers({ all: true });
        const data = await Promise.all(containers.map(async (info) => {
            const container = docker.getContainer(info.Id);
            let stats = { cpu: 0, memory: 0, memoryStr: "0 MB" };
            if (info.State === 'running') stats = await getContainerStats(container);
            return {
                id: info.Id,
                name: info.Names[0].replace(/^\//, ''),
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

app.post('/api/action', async (req, res) => {
    const { id, action } = req.body;
    const container = docker.getContainer(id);
    try {
        if (action === 'start') await container.start();
        else if (action === 'stop') await container.stop();
        else if (action === 'restart') await container.restart();
        else if (action === 'unpause') await container.unpause();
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

    await fetch(NTFY_URL, {
        method: 'POST',
        headers: {
                'Content-Type': 'application/json; charset=utf-8',
                'Authorization': 'Bearer tk_mkh7znahjadntstp7648qmsuolikc'
            },
        body: JSON.stringify(payload),
        signal: AbortSignal.timeout(10000)
    });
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

async function sendTopStatsToNtfy() {
    try {
        const containers = await docker.listContainers({ all: true });
        const runningList = (await Promise.all(
            containers.map(async (info) => {
                if (info.State !== 'running') return null;
                const container = docker.getContainer(info.Id);
                const stats = await getContainerStats(container);
                return {
                    name: info.Names[0].replace(/^\//, ''),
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
    }
}

app.listen(WEB_PORT, '0.0.0.0', () => {
    console.log(`管理面板运行在: http://localhost:${WEB_PORT}`);
    sendTopStatsToNtfy();
    setInterval(sendTopStatsToNtfy, NTFY_INTERVAL_MS);
});