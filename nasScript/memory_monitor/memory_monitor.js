/**
 * 安装依赖：npm install systeminformation dockerode
 * 运行脚本：node memory_monitor.js
 * v20261127 增加向ntfy发送drawcmd消息，显示CPU和内存使用率
 * v20260703 修改log时间错为本地时间
 * v20260625
 * * 代码如果需要自动执行，需要pm2进程守护
 * 全局安装:
 * npm install pm2 -g
 * 定位到app.js所在文件夹后，开启进程守护
 * pm2 start memory_monitor.js
 */


const si = require('systeminformation');
const Docker = require('dockerode');
const fs = require('fs');
const path = require('path');

const DRAWCMD_NTFY_URL = 'https://ntfy.hotine.wang/htesp32';

//引入消息发送模块：
const { sendNotify, NOTIFY_CONFIG } = require('../sendNotify/sendNotify.js');

// Configure logging
const logFile = path.join(__dirname, 'memory_monitor.log');
const maxLogSize = 2 * 1024 * 1024; // 2 MB

function logMessage(message) {
    const timestamp = new Date().toLocaleString('zh-CN');
    const logEntry = `${timestamp}: ${message}\n`;

    // Check log file size and rotate if necessary
    checkAndRotateLogFile(logFile, maxLogSize);

    logStream.write(logEntry);
    console.log(logEntry);
}

function checkAndRotateLogFile(filePath, maxSize) {
    if (fs.existsSync(filePath)) {
        const stats = fs.statSync(filePath);
        if (stats.size > maxSize) {
            const oldFilePath = path.join(__dirname, 'memory_monitor.old.log');
            if (fs.existsSync(oldFilePath)) {
                fs.unlinkSync(oldFilePath); // Delete the old log file if it exists
            }
            fs.renameSync(filePath, oldFilePath); // Rename current log file to old log file
            logStream = fs.createWriteStream(filePath, { flags: 'a' }); // Create a new log file
            logMessage(`日志文件已超过 ${maxSize / (1024 * 1024)} MB，已重命名为 memory_monitor.old.log 并创建新的日志文件。`);
        }
    }
}

let logStream = fs.createWriteStream(logFile, { flags: 'a' });

// Initialize Docker client
const docker = new Docker();

async function getTopProcesses(n = 3) {
    try {
        const processes = await si.processes();
        const topProcesses = processes.list
            .filter(proc => proc.mem > 0)
            .sort((a, b) => b.mem - a.mem)
            .slice(0, n);
        return topProcesses.map(proc => ({
            pid: proc.pid,
            name: proc.name,
            mem: proc.mem
        }));
    } catch (error) {
        logMessage(`获取进程信息时出错: ${error.message}`);
        return [];
    }
}

async function getTopDockerContainers(n = 3, totalSystemMemory = 0) {
    try {
        const memTotal = totalSystemMemory || (await si.mem()).total;
        const containers = await docker.listContainers({ all: false }); // Only running containers
        const containersInfo = [];
        for (const container of containers) {
            try {
                const stats = await docker.getContainer(container.Id).stats({ stream: false });
                const memoryUsage = stats.memory_stats.usage;
                const memoryUsagePercent = (memoryUsage / memTotal) * 100;
                containersInfo.push({ id: container.Id.slice(0, 12), name: container.Names[0].replace('/', ''), mem: memoryUsage, memPercent: memoryUsagePercent });
            } catch (error) {
                logMessage(`获取容器 ${container.Id} 统计信息时出错: ${error.message}`);
                containersInfo.push({ id: container.Id.slice(0, 12), name: container.Names[0].replace('/', ''), mem: 'undefined', memPercent: 'undefined' });
            }
        }
        containersInfo.sort((a, b) => {
            if (a.mem === 'undefined') return 1;
            if (b.mem === 'undefined') return -1;
            return b.mem - a.mem;
        });
        return containersInfo.slice(0, n);
    } catch (error) {
        logMessage(`获取 Docker 容器信息时出错: ${error.message}`);
        return [];
    }
}

async function stopContainer(containerId, containerName = '') {
    const label = containerName ? `${containerName} (${containerId})` : containerId;
    try {
        const container = docker.getContainer(containerId);
        await container.stop();
        logMessage(`已停止 Docker 容器: ${label}`);
        await sendMSG(`已停止 Docker 容器: ${label}`);
    } catch (error) {
        logMessage(`停止 Docker 容器 ${label} 时出错: ${error.message}`);
        await sendMSG(`停止 Docker 容器 ${label} 时出错: ${error.message}`);
    }
}

async function monitorMemory() {
    await sendMSG('启用memory_monitor.js内存监控程序');
    let interval = 300000; // 5 minutes
    while (true) {
        try {
            const memData = await si.mem();
            const memoryUsagePercent = ((memData.total - memData.available) / memData.total) * 100;

            const cpuData = await si.currentLoad();

            await sendDrawCMDMsg(cpuData.currentLoad, memoryUsagePercent);

            const topProcesses = await getTopProcesses();
            const topContainers = await getTopDockerContainers(3, memData.total);

            // 1. 组装 TOP3 进程字符串
            const procStrings = topProcesses.map(proc => `${proc.name}(${proc.mem.toFixed(2)}%)`);
            const procLogText = `TOP3进程:${procStrings.join('、')}`;

            // 2. 组装 TOP3 Docker 字符串
            const contStrings = topContainers.map(cont => {
                const memMB = cont.mem === 'undefined' ? '未定义' : `${(cont.mem / (1024 * 1024)).toFixed(2)} MB`;
                const memPercent = cont.memPercent === 'undefined' ? '未定义' : `${cont.memPercent.toFixed(2)}%`;
                return `${cont.name}(${memPercent} ${memMB})`;
            });
            const contLogText = `TOP3Docker:${contStrings.join('、')}`;

            // 3. 拼接最终的单行日志内容
            const prefix = memoryUsagePercent > 80 ? '[异常]' : '';
            const finalLogMessage = `${prefix}MEM${memoryUsagePercent.toFixed(2)}% ${procLogText}  ${contLogText}`;

            // 4. 一次性写入日志并根据情况发送通知
            logMessage(finalLogMessage);
            if (memoryUsagePercent > 80) {
                await sendMSG(finalLogMessage);
            }

            // 触发内存过高保护机制
            if (memoryUsagePercent > 80) {
                if (topContainers.length > 0 && topContainers[0].mem !== 'undefined') {
                    await stopContainer(topContainers[0].id, topContainers[0].name);
                }
                interval = 60000; // 每分钟检查一次
            } else if (memoryUsagePercent > 60) {
                interval = 120000; // 每2分钟检查一次
            } else {
                interval = 300000; // 每 5 分钟检查一次
            }
        } catch (error) {
            logMessage(`监控内存时出错: ${error.message}`);
        }

        await new Promise(resolve => setTimeout(resolve, interval));
    }
}

monitorMemory();


/**
 * 发送推送消息到ntfy服务
 */
async function sendMSG(text = "") {
    await sendNotify({
        title: "🖥️内存监控",
        message: text,
        priority: 3,
        tags: ["nas", "warning", "skull_and_crossbones"]
    })
}

/*
 * 格式化百分比为两位数，范围在 0% 到 99% 之间
 * @param {number} value - 要格式化的百分比值
 * @returns {string} 格式化后的百分比字符串，例如 "_5%" 或 "99%"
 */
function formatTwoDigitPct(value) {
    const num = Number.isFinite(value) ? value : 0;
    const clamped = Math.min(99, Math.max(0, Math.round(num)));
    return `${String(clamped).padStart(2, '_')}%`;
}

async function sendDrawCMDMsg(cpuPercent, memPercent) {
    const cpuText = formatTwoDigitPct(cpuPercent);
    const memText = formatTwoDigitPct(memPercent);
    const now = new Date();
    const currentTime = `${String(now.getMonth() + 1).padStart(2, '0')}/${String(now.getDate()).padStart(2, '0')}   ${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}:${String(now.getSeconds()).padStart(2, '0')}`;

    const data = [
        'fillRect,0,0,128,128,0x4B1',
        'printText,17,3,2,0xAFFE,NULL,false,NULL,NAS INFO',
        `printText,17,20,1,0xB6BA,NULL,false,NULL,${currentTime}`,
        'drawLine,3,30,122,30,0xAFFE',
        'printText,2,40,2,0xAFFE,NULL,false,NULL,CPU',
        `printText,39,40,5,0xEFE7,NULL,false,NULL,${cpuText}`,
        'printText,2,84,2,0xAFFE,NULL,false,NULL,MEM',
        `printText,39,85,5,0xEFE7,NULL,false,NULL,${memText}`
    ].join('\n');

    const payload = {
        channel: 'all',
        title: 'NAS',
        maxItem: '1',
        data_type: 'drawcmd',
        data
    };

    try {
        await fetch(DRAWCMD_NTFY_URL, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json; charset=utf-8',
                'Authorization': 'Bearer tk_mkh7znahjadntstp7648qmsuolikc'
            },
            body: JSON.stringify(payload),
            signal: AbortSignal.timeout(10000)
        });
    } catch (error) {
        logMessage(`发送 drawcmd 通知失败: ${error.message}`);
    }
}