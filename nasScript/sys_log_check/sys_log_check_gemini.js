#!/usr/bin/env node

/**
 * 系统日志检查脚本 - Node.js版本
 * 功能：获取系统日志，推送到AI分析异常，通过Gotify和ntfy发送告警
 * 使用Gemini大模型
 */

const { exec } = require('child_process');
const fs = require('fs');
const path = require('path');
const https = require('https');

// ============================================
// 配置区域
// ============================================

const CONFIG = {
    // 主机名设置
    hostName: 'MiniNAS',

    // Gotify配置
    gotify: {
        url: 'https://gotify.hotine.wang',
        token: 'AnXQQF6N6Uf6sf-',
        timeout: 10000 // 10秒
    },

    // ntfy配置
    ntfy: {
        url: 'https://ntfy.sh/hotine',
        timeout: 10000 // 10秒
    },

    // Gemini AI API配置
    ai: {
        url: 'https://generativelanguage.googleapis.com/v1beta/models/gemini-3.5-flash:generateContent',
        apiKey: 'AQ.Ab8RN6JSBq5mUGxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx',
        model: 'gemini-3.5-flash',
        timeout: 120000 // 60秒
    },

    // 日志配置
    logs: {
        retentionHours: 24,
        maxLines: 5000,
        maxSize: 100000 // 字符
    }
};

// ============================================
// 工具函数
// ============================================

// 格式化日志时间
function formatLogTime() {
    return new Date().toLocaleString('zh-CN', { timeZone: 'Asia/Shanghai' });
}

// 执行命令并返回Promise
function executeCommand(command, timeout = 30000) {
    return new Promise((resolve, reject) => {
        const timeoutId = setTimeout(() => {
            reject(new Error(`命令执行超时（${timeout}ms）`));
        }, timeout);

        exec(command, { timeout }, (error, stdout, stderr) => {
            clearTimeout(timeoutId);
            
            if (error) {
                reject(new Error(`命令执行失败: ${error.message}\nstderr: ${stderr}`));
            } else {
                resolve(stdout);
            }
        });
    });
}

// 获取系统日志
async function getSystemLogs() {
    const logFile = `/tmp/sys_log_check_${Date.now()}.log`;
    const sinceTime = `${CONFIG.logs.retentionHours} hours ago`;

    console.log(`正在获取系统日志（从 ${sinceTime} 到现在）...`);

    try {
        // 先尝试获取指定级别的日志
        let command = `journalctl --since "${sinceTime}" -p 0..4 > "${logFile}" 2>&1`;
        
        try {
            await executeCommand(command, 30000);
        } catch (error) {
            console.log('警告：使用级别过滤失败，尝试无过滤方式...');
            command = `journalctl --since "${sinceTime}" > "${logFile}" 2>&1`;
            await executeCommand(command, 30000);
        }

        // 检查文件是否存在
        if (!fs.existsSync(logFile)) {
            throw new Error('日志文件未创建');
        }

        // 读取并限制日志大小
        let logContent = fs.readFileSync(logFile, 'utf8');
        const logLines = logContent.split('\n').length;
        
        if (logLines > CONFIG.logs.maxLines) {
            console.log(`警告：日志行数过多（${logLines} 行），超过限制 ${CONFIG.logs.maxLines} 行`);
            console.log('截取最后部分进行分析...');
            const truncated = logContent.split('\n').slice(-CONFIG.logs.maxLines).join('\n');
            fs.writeFileSync(logFile, truncated);
        }

        if (logContent.length > CONFIG.logs.maxSize) {
            console.log(`警告：日志内容过长（${logContent.length} 字符），截取最后部分...`);
            const truncated = logContent.slice(-CONFIG.logs.maxSize);
            fs.writeFileSync(logFile, truncated);
        }

        console.log(`日志获取成功，共 ${logLines} 行`);
        return logFile;
    } catch (error) {
        console.error(`错误：获取日志失败 - ${error.message}`);
        if (fs.existsSync(logFile)) {
            fs.unlinkSync(logFile);
        }
        throw error;
    }
}

// 发送HTTP请求
function sendRequest(options, data = null, timeout = 30000) {
    return new Promise((resolve, reject) => {
        const timeoutId = setTimeout(() => {
            reject(new Error(`请求超时（${timeout}ms）`));
        }, timeout);

        const req = https.request(options, (res) => {
            clearTimeout(timeoutId);
            
            let responseData = '';
            
            res.on('data', (chunk) => {
                responseData += chunk;
            });

            res.on('end', () => {
                if (res.statusCode >= 200 && res.statusCode < 300) {
                    try {
                        resolve(JSON.parse(responseData));
                    } catch (error) {
                        resolve(responseData);
                    }
                } else {
                    reject(new Error(`HTTP ${res.statusCode}: ${responseData}`));
                }
            });
        });

        req.on('error', (error) => {
            clearTimeout(timeoutId);
            reject(error);
        });

        req.on('timeout', () => {
            clearTimeout(timeoutId);
            req.destroy();
            reject(new Error('请求超时'));
        });

        if (data) {
            req.write(JSON.stringify(data));
        }

        req.end();
    });
}

// 发送到Gotify
async function sendToGotify(title, message, priority = 3) {
    if (!CONFIG.gotify.url || !CONFIG.gotify.token) {
        console.log('Gotify未配置，跳过发送');
        return;
    }

    console.log(`发送Gotify消息: ${title}`);

    try {
        const url = new URL(`${CONFIG.gotify.url}/message`);
        url.searchParams.append('title', title);
        url.searchParams.append('message', message);
        url.searchParams.append('priority', priority.toString());
        
        const payload = {
            title,
            message,
            priority,
            extras: {
                client: {
                    showNotification: true
                }
            }
        };

        await sendRequest(
            {
                hostname: url.hostname,
                path: url.pathname + url.search,
                method: 'POST',
                headers: {
                    'Authorization': `Bearer ${CONFIG.gotify.token}`,
                    'Content-Type': 'application/json'
                }
            },
            payload,
            CONFIG.gotify.timeout
        );

        console.log('Gotify发送成功');
    } catch (error) {
        console.warn(`警告：Gotify发送失败 - ${error.message}`);
    }
}

// 发送到ntfy
async function sendToNtfy(title, message) {
    if (!CONFIG.ntfy.url) {
        console.log('ntfy未配置，跳过发送');
        return;
    }

    console.log(`发送ntfy消息: ${title}`);

    try {
        const url = new URL(CONFIG.ntfy.url);
        
        // ntfy使用URL参数而不是header
        url.searchParams.append('title', title);
        url.searchParams.append('message', message);
        url.searchParams.append('priority', 'high');
        url.searchParams.append('tags', 'warning,warning-circle');

        await sendRequest(
            {
                hostname: url.hostname,
                path: url.pathname + url.search,
                method: 'POST'
            },
            null,
            CONFIG.ntfy.timeout
        );

        console.log('ntfy发送成功');
    } catch (error) {
        console.warn(`警告：ntfy发送失败 - ${error.message}`);
    }
}

// AI分析日志
async function analyzeWithAI(logFile) {
    console.log('正在推送到AI进行分析...');

    try {
        const logContent = fs.readFileSync(logFile, 'utf8');
        const logSize = logContent.length;

        if (logSize > CONFIG.logs.maxSize) {
            console.log(`警告：日志内容过长（${logSize} 字符），截取最后 ${CONFIG.logs.maxSize} 字符`);
            const truncated = logContent.slice(-CONFIG.logs.maxSize);
            logContent.replace(logContent, truncated);
        }

        const aiRequest = `请分析以下系统日志，找出所有异常和错误信息。返回格式：直接给出中文的分析摘要，用段落文字描述（不要表格，不要编号列表，不要原始日志）。如果系统运行正常，只说"系统运行正常，未发现异常"。如果发现异常，请用3-5句话概括：1. 主要异常类型 2. 严重程度 3. 建议措施。`;

        // Gemini API 使用 contents 格式
        const payload = {
            contents: [
                {
                    role: 'user',
                    parts: [
                        {
                            text: `${aiRequest}\n\n日志内容：\n${logContent}`
                        }
                    ]
                }
            ],
            generationConfig: {
                temperature: 0.3
            }
        };

        console.log('发送请求到Gemini API...');

        // Gemini API 需要在 URL 中添加 API Key
        const url = new URL(CONFIG.ai.url);
        url.searchParams.append('key', CONFIG.ai.apiKey);

        const response = await sendRequest(
            {
                hostname: url.hostname,
                path: url.pathname + url.search,
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json'
                }
            },
            payload,
            CONFIG.ai.timeout
        );

        console.log('AI分析完成');
        console.log(`分析结果已保存到 /tmp/ai_analysis_result_${Date.now()}.json`);
        
        return response;
    } catch (error) {
        console.error(`错误：AI分析失败 - ${error.message}`);
        throw error;
    }
}

// 解析AI返回的异常并生成汇总报告
function parseAIResults(aiResponse) {
    console.log('正在解析Gemini分析结果...');

    try {
        let content = '';

        // 尝试解析JSON
        if (typeof aiResponse === 'string') {
            try {
                const json = JSON.parse(aiResponse);
                // Gemini 返回格式：candidates[0].content.parts[0].text
                content = json.candidates?.[0]?.content?.parts?.[0]?.text || '';
            } catch (e) {
                console.log('警告：无法解析JSON，使用原始响应...');
                content = aiResponse;
            }
        } else if (aiResponse.candidates && aiResponse.candidates[0]) {
            // Gemini 返回格式
            content = aiResponse.candidates[0].content.parts[0].text;
        }

        // 清理内容：去除前缀和表格
        content = content.replace(/^根据系统日志分析，以下是发现的异常和错误信息列表：\s*/i, '');
        content = content.replace(/^|（.*）$/gm, ''); // 去除括号中的说明
        content = content.replace(/^\d+\.\s*/, ''); // 去除编号
        content = content.trim();

        const anomaliesFile = `/tmp/ai_anomalies_${Date.now()}.txt`;
        fs.writeFileSync(anomaliesFile, content);

        console.log('AI分析结果已保存');
        console.log(`结果文件: ${anomaliesFile}`);

        // 生成汇总报告
        let summaryReport = `【${CONFIG.hostName} 系统日志检查】\n\n${content}`;

        return { anomalies: [], anomaliesFile, summaryReport };
    } catch (error) {
        console.error(`错误：解析AI结果失败 - ${error.message}`);
        throw error;
    }
}

// 发送异常告警（只发送一条汇总报告）
async function sendAnomalyAlerts(summaryReport) {
    try {
        if (!summaryReport || summaryReport.trim() === '') {
            console.log('没有生成汇总报告');
            return;
        }

        console.log('发送汇总报告...');

        // 发送一条汇总报告
        await sendToGotify(`${CONFIG.hostName} 系统日志检查`, summaryReport, 3);
        
        // 同时发送到ntfy
        await sendToNtfy(`${CONFIG.hostName} 系统日志检查`, summaryReport);

        console.log('汇总报告发送成功');
    } catch (error) {
        console.error(`错误：发送告警失败 - ${error.message}`);
    }
}

// 清理临时文件
function cleanup(logFile, anomaliesFile) {
    if (fs.existsSync(logFile)) {
        console.log(`清理日志文件: ${logFile}`);
        fs.unlinkSync(logFile);
    }

    if (fs.existsSync('/tmp/ai_analysis_result.json')) {
        console.log('清理AI分析结果文件');
        fs.unlinkSync('/tmp/ai_analysis_result.json');
    }

    if (anomaliesFile && fs.existsSync(anomaliesFile)) {
        console.log(`清理异常信息文件: ${anomaliesFile}`);
        fs.unlinkSync(anomaliesFile);
    }
}

// 显示使用说明
function showUsage() {
    console.log(`
系统日志检查脚本使用说明：
  node sys_log_check.js              - 运行日志检查
  node sys_log_check.js --help       - 显示此帮助信息
  node sys_log_check.js --test       - 测试配置（不实际发送消息）
`);
}

// 测试配置
function testConfig() {
    console.log('测试配置...');
    console.log(`主机名: ${CONFIG.hostName}`);
    console.log(`Gotify: ${CONFIG.gotify.url ? '已配置' : '未配置'}`);
    console.log(`ntfy: ${CONFIG.ntfy.url ? '已配置' : '未配置'}`);
    console.log(`AI API: ${CONFIG.ai.url}`);
    console.log(`AI API Key: ${CONFIG.ai.apiKey.substring(0, 10)}...`);
    console.log('配置测试完成');
}

// ============================================
// 主程序
// ============================================

async function main() {
    console.log('==========================================');
    console.log('系统日志检查开始');
    console.log(`时间: ${formatLogTime()}`);
    console.log(`主机名: ${CONFIG.hostName}`);
    console.log('==========================================');
    console.log('');

    let logFile = null;
    let anomaliesFile = null;

    try {
        // 1. 获取系统日志
        logFile = await getSystemLogs();

        if (!logFile) {
            throw new Error('无法获取日志');
        }

        console.log('');

        // 2. 推送到AI进行分析
        const aiResult = await analyzeWithAI(logFile);

        console.log('');

        // 3. 解析AI返回的异常信息
        const { anomalies, anomaliesFile: resultAnomaliesFile, summaryReport } = parseAIResults(aiResult);
        anomaliesFile = resultAnomaliesFile;

        console.log('');

        // 4. 发送异常告警（只发送一条汇总报告）
        await sendAnomalyAlerts(summaryReport);

        console.log('');

        // 5. 清理临时文件
        cleanup(logFile, anomaliesFile);

        console.log('');
        console.log('==========================================');
        console.log('系统日志检查完成');
        console.log('==========================================');
    } catch (error) {
        console.error('');
        console.error('==========================================');
        console.error('错误：脚本执行失败');
        console.error(`错误信息: ${error.message}`);
        console.error('==========================================');

        // 清理临时文件
        if (logFile) {
            cleanup(logFile, anomaliesFile);
        }

        process.exit(1);
    }
}

// 处理命令行参数
if (process.argv.includes('--help')) {
    showUsage();
    process.exit(0);
} else if (process.argv.includes('--test')) {
    testConfig();
    process.exit(0);
} else {
    main().catch(error => {
        console.error('未捕获的错误:', error);
        process.exit(1);
    });
}