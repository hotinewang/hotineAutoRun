/**
 * 网络流量监控脚本 - 完整整合版
 * 使用node-schedule定时执行，需要pm2等程序进行保活
 * 功能：
 * 1. 每小时 01 分检查流量，发送屏幕刷新指令，超过阈值则发送报警（每小时触发）。
 * 2. 每天 23:59 发送当日流量汇总报告。
 * 3. 支持 Debug 模式，查看系统所有网口信息及详细执行流程。
 * 4. 月度统计从每月 28 日起算。
 * 在脚本根文件夹执行 npm install node-schedule 安装所需依赖
 * * v2026-12-01
 */

const fs = require('fs');
const path = require('path');
const schedule = require('node-schedule');

// 引入消息发送模块：
const { sendNotify, NOTIFY_CONFIG } = require('../sendNotify/sendNotify.js');

// --- 核心配置区域 (CONFIG) ---
const CONFIG = {
    debugMode: false,                  // 调试模式：true 时输出详细过程并列出系统所有网口
    netName: "ens18",                   // 要监控的网口名称（如 eth0, ens18）
    dailyLimitGB: 10,                   // 每日流量阈值 (GB)，超过后每小时报警
    monthlyQuotaGB: 1024,               // 月度总额度 1T（按 1024GB 算；若按 1000GB 算可改为 1000）
    //ntfyTopic: "hotine",              // ntfy.sh 的主题名
    //ntfyServer: "https://ntfy.sh",    // ntfy 服务器地址
    logFileName: 'network_traffic.log'  // 流量记录文件名
};
//esp32小屏幕专用消息接收网址
const NTFY_URL_DRAWCMD = 'https://ntfy.hotine.wang/htesp32';

/**
 * 调试输出助手：根据 debugMode 决定是否在控制台打印
 */
function debugLog(message, data = "") {
    if (CONFIG.debugMode) {
        const time = new Date().toLocaleString();
        console.log(`[DEBUG][${time}] ${message}`, data);
    }
}

/**
 * 读取 /proc/net/dev 获取网口实时流量
 */
function readNetworkStats() {
    const statsPath = '/proc/net/dev';
    if (!fs.existsSync(statsPath)) {
        console.error("[E] 错误：无法找到 /proc/net/dev，该脚本仅支持 Linux 系统。");
        return [];
    }

    const stats = fs.readFileSync(statsPath, 'utf-8');
    const lines = stats.split('\n');
    const result = [];

    debugLog("--- 开始扫描系统可用网口 ---");

    for (let i = 2; i < lines.length; i++) {
        const line = lines[i].trimStart();
        const parts = line.split(/\s+/);
        if (parts.length > 1) {
            const interfaceName = parts[0].replace(':', '');
            const rxBytes = parseInt(parts[1]);
            const txBytes = parseInt(parts[9]);

            // Debug 模式下打印所有发现的网口
            debugLog(`发现网口: [${interfaceName}] | 接收: ${rxBytes} | 发送: ${txBytes}`);

            if (interfaceName === CONFIG.netName) {
                result.push([interfaceName, rxBytes, txBytes]);
            }
        }
    }

    if (result.length === 0) {
        console.warn(`[!] 警告：未找到配置的网口 "${CONFIG.netName}"，请检查 CONFIG 中的网口名。`);
    }

    return result;
}

/**
 * 获取日志文件绝对路径
 */
function getLogFilePath() {
    return path.join(__dirname, CONFIG.logFileName);
}

/**
 * 将当前流量快照写入日志（完全使用 UTC 时间）
 */
function logTraffic(trafficData) {
    if (!trafficData || trafficData.length < 1) return;
    const now = new Date();
    // 格式: YYYY-MM-DD HH:mm:ss RX TX
    const logEntry = `${now.toISOString().slice(0, 19).replace('T', ' ')} ${trafficData[0][1]} ${trafficData[0][2]}\n`;
    fs.appendFileSync(getLogFilePath(), logEntry);
    debugLog("已成功写入当前流量快照到日志(UTC)。");
}

/**
 * 从日志文件中计算当日及本月（28日起）的累计流量
 */
function calculateTrafficStats() {
    debugLog("正在分析日志并计算流量统计...");
    const logFile = getLogFilePath();
    let todayReceived = 0, todaySent = 0, monthlyReceived = 0, monthlySent = 0;

    const now = new Date();
    const todayStr = now.toISOString().slice(0, 10);

    if (!fs.existsSync(logFile)) {
        debugLog("日志文件尚未创建，跳过统计。");
        return { todayReceived: 0, todaySent: 0, monthlyReceived: 0, monthlySent: 0 };
    }

    const logArray = fs.readFileSync(logFile, 'utf-8').split('\n').filter(line => line.trim() !== '');
    if (logArray.length === 0) return { todayReceived: 0, todaySent: 0, monthlyReceived: 0, monthlySent: 0 };

    // 1. 当日统计：找到今天的第一条和最后一条
    const todayEntries = logArray.filter(line => line.startsWith(todayStr));
    if (todayEntries.length > 0) {
        const firstData = todayEntries[0].split(' ').slice(2).map(Number);
        const lastData = todayEntries[todayEntries.length - 1].split(' ').slice(2).map(Number);
        todayReceived = lastData[0] - firstData[0];
        todaySent = lastData[1] - firstData[1];
    }

    // 2. 月度统计：从本月（或上月）28日开始
    const utcDate = now.getUTCDate();
    const targetDay = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 28));
    if (utcDate < 28) {
        targetDay.setUTCMonth(targetDay.getUTCMonth() - 1);
    }
    const targetDateStr = targetDay.toISOString().substring(0, 10);

    const monthEntries = logArray.filter(line => line.startsWith(targetDateStr));
    if (monthEntries.length > 0) {
        const monthFirstData = monthEntries[0].split(' ').slice(2).map(Number);
        const lastTotalEntry = logArray[logArray.length - 1].split(' ').slice(2).map(Number);
        monthlyReceived = lastTotalEntry[0] - monthFirstData[0];
        monthlySent = lastTotalEntry[1] - monthFirstData[1];
    }

    return { todayReceived, todaySent, monthlyReceived, monthlySent };
}

// 单位转换助手
function bytesToMB(bytes) { return Math.round(bytes / (1024 * 1024)); }
function bytesToGB(bytes) { return (bytes / (1024 * 1024 * 1024)).toFixed(2); }
function bytesToIntGB(bytes) {
    const safeBytes = Math.max(0, Number(bytes) || 0);
    return Math.round(safeBytes / (1024 * 1024 * 1024));
}

/**
 * 格式化当前时间为北京时间 "MM-DD HH:mm"（不受宿主机美国时区影响）
 */
function formatBeijingTime(date = new Date()) {
    const parts = new Intl.DateTimeFormat('zh-CN', {
        timeZone: 'Asia/Shanghai',
        month: '2-digit',
        day: '2-digit',
        hour: '2-digit',
        minute: '2-digit',
        hour12: false
    }).formatToParts(date);

    const map = Object.fromEntries(parts.map(p => [p.type, p.value]));
    return `${map.month}-${map.day} ${map.hour}:${map.minute}`;
}

/**
 * 生成每小时屏幕指令消息内容
 */
function buildHourlyDisplayMessage(stats) {
    const beijingTime = formatBeijingTime(new Date());
    const todayBytes = Math.max(0, Number(stats.todayReceived || 0) + Number(stats.todaySent || 0));
    const monthlyBytes = Math.max(0, Number(stats.monthlyReceived || 0) + Number(stats.monthlySent || 0));

    const todayIntGB = bytesToIntGB(todayBytes);
    const monthIntGB = bytesToIntGB(monthlyBytes);
    const quotaBytes = CONFIG.monthlyQuotaGB * 1024 * 1024 * 1024;
    const monthPercent = Math.round((monthlyBytes / quotaBytes) * 100);

    return [
        "fillRect,0,0,128,128,0xA245",
        "printText,4,6,3,0xEF11,NULL,false,NULL,BWG",
        "printText,59,8,1,0xEF11,NULL,false,NULL,NET TRAFFIC",
        `printText,59,19,1,0xEF11,NULL,false,NULL,${beijingTime}`,
        "printText,4,42,1,0xEF11,NULL,false,NULL,Today:",
        "printText,64,42,1,0xEF11,NULL,false,NULL,ThisMonth:",
        "printText,3,72,1,0xEF11,NULL,false,NULL,TotalUsage:",
        `printText,4,54,1,0xFFFF,NULL,false,NULL,${todayIntGB}G`,
        `printText,64,54,1,0xFFFF,NULL,false,NULL,${monthIntGB}G`,
        `printText,4,85,5,0xFFFF,NULL,false,NULL,${monthPercent}%`
    ].join("\n");
}

/**
 * 仅向 NTFY_URL_DRAWCMD 发送封装后的 drawcmd JSON（超时 10 秒）
 */
async function sendDrawcmdNotify(drawcmdText) {
    if (!drawcmdText) return;

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 10000);

    const payload = {
        channel: 'all',
        title: 'BWG',
        maxItem: '1',
        data_type: 'drawcmd',
        data: drawcmdText
    };

    try {
        const res = await fetch(NTFY_URL_DRAWCMD, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json; charset=utf-8',
                'Authorization': 'Bearer tk_mkh7znahjadntstp7648qmsuolikc'
            },
            body: JSON.stringify(payload),
            signal: controller.signal
        });

        if (!res.ok) {
            console.error(`[E] drawcmd 发送失败，HTTP 状态码: ${res.status}`);
        } else {
            debugLog('drawcmd 发送成功');
        }
    } catch (err) {
        if (err.name === 'AbortError') {
            console.error('[E] drawcmd 发送超时（10秒）');
        } else {
            console.error('[E] drawcmd 发送异常:', err.message);
        }
    } finally {
        clearTimeout(timer);
    }
}

/**
 * 主执行函数
 * @param {boolean} isEndOfDay - 是否是日终汇总模式
 */
async function main(isEndOfDay = false) {
    debugLog(`--- [任务启动] 模式: ${isEndOfDay ? '日终汇总' : '常规检查'} ---`);

    const trafficData = readNetworkStats();
    if (trafficData.length === 0) return;

    // 记录最新数据
    logTraffic(trafficData);

    // 计算统计量
    const stats = calculateTrafficStats();
    const todayTotalGB = bytesToGB(stats.todaySent + stats.todayReceived);
    const monthlyTotalGB = bytesToGB(stats.monthlySent + stats.monthlyReceived);

    // 构造通用报告文本
    let report = `当日累计: ${todayTotalGB} GB (↑${bytesToGB(stats.todaySent)} / ↓${bytesToGB(stats.todayReceived)})\n`;
    report += `月度累计: ${monthlyTotalGB} GB (${((monthlyTotalGB / 1000) * 100).toFixed(1)}%,28日重置)`;

    // 分支 1: 日终汇总报告 (23:59 发送)
    if (isEndOfDay) {
        console.log(`[I] ${new Date().toLocaleDateString()} 日终汇总任务执行中...`);
        await sendNotify({
            title: 'BWG流量日终报告🌙',
            message: report,
            priority: 2,
            tags: ['calendar', 'BWG']
        });
    }
    // 分支 2: 常规超量报警检查 (每小时运行)
    else {
        const displayMsg = buildHourlyDisplayMessage(stats);
        await sendDrawcmdNotify(displayMsg);

        if (todayTotalGB > CONFIG.dailyLimitGB) {
            debugLog(`警告触发：当前流量 ${todayTotalGB} GB > 阈值 ${CONFIG.dailyLimitGB} GB`);
            const alertMsg = `注意：今日流量已达 ${todayTotalGB} GB，已超过预设阈值！\n\n${report}`;
            await sendNotify({
                title: 'BWG流量警报🌙',
                message: alertMsg,
                priority: 3,
                tags: ['warning', 'loudspeaker']
            });
        } else {
            debugLog(`正常：当前流量 ${todayTotalGB} GB，未达阈值。`);
        }
    }

    debugLog("--- [任务结束] ---");
}

// --- 定时任务配置 ---

// 1. 每小时的 01 分：例行流量记录、屏幕刷新与超量报警
schedule.scheduleJob("1 * * * *", () => {
    main(false);
});

// 2. 每天北京时间 07:59（对应 UTC 时间 23:59）：发送当日最终汇总
schedule.scheduleJob("59 7 * * *", () => {
    main(true);
});

// 启动提示
console.log(`[I] 流量监控服务已启动！`);
console.log(`[I] 当前模式: ${CONFIG.debugMode ? 'DEBUG (输出详细信息)' : 'PRODUCTION (仅关键信息)'}`);
console.log(`[I] 监控网口: ${CONFIG.netName} | 报警阈值: ${CONFIG.dailyLimitGB} GB`);

// 如果是调试模式，启动时立即跑一遍，方便查看网口列表和连通性
/*if (CONFIG.debugMode) {
    console.log("[D] 调试模式：正在执行首次即时扫描...");
    main(false);
}*/
main(false);