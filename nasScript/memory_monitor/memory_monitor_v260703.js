/**
 * 安装依赖：npm install systeminformation dockerode
 * 运行脚本：node memory_monitor.js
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

async function getTopDockerContainers(n = 3) {
    try {
        const memData = await si.mem();
        const totalSystemMemory = memData.total;
        const containers = await docker.listContainers({ all: false }); // Only running containers
        const containersInfo = [];
        for (const container of containers) {
            try {
                const stats = await docker.getContainer(container.Id).stats({ stream: false });
                const memoryUsage = stats.memory_stats.usage;
                const memoryUsagePercent = (memoryUsage / totalSystemMemory) * 100;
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

async function stopContainer(containerId) {
    try {
        const container = docker.getContainer(containerId);
        await container.stop();
        logMessage(`已停止 Docker 容器 ID: ${containerId}`);
        await sendMSG(`已停止 Docker 容器 ID: ${containerId}`);
    } catch (error) {
        logMessage(`停止 Docker 容器 ID ${containerId} 时出错: ${error.message}`);
        await sendMSG(`停止 Docker 容器 ID ${containerId} 时出错: ${error.message}`);
    }
}

async function monitorMemory() {
    await sendMSG('启用memory_monitor.js内存监控程序');
    let interval = 300000; // 5 minutes
    while (true) {
        try {
            const memData = await si.mem();
            const memoryUsagePercent = ((memData.total - memData.available) / memData.total) * 100;

            const topProcesses = await getTopProcesses();
            const topContainers = await getTopDockerContainers();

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
                    await stopContainer(topContainers[0].id);
                }
                interval = 60000; // 每分钟检查一次
            } else if (memoryUsagePercent > 60) {
                interval = 60000; // 每分钟检查一次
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
async function sendMSG(text=""){
  await sendNotify({
      title:"🖥️内存监控",
      message:text,
      priority:3,
      tags:["nas","warning","skull_and_crossbones"]
  })
}