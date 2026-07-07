# 系统日志检查脚本 - Node.js版本

自动收集系统日志，通过AI分析异常信息，并通过Gotify和ntfy推送告警通知。

## 功能特性

- 自动获取系统日志（近24小时，级别0-4：emerg, alert, crit, err, warning）
- 使用BigModel AI API智能分析日志中的异常
- 自动识别并分类所有异常信息
- 通过Gotify和ntfy发送异常告警通知
- 支持配置多个推送渠道
- 自动清理临时文件

## 安全与稳定性特性

### 网络超时保护
- **AI分析超时**：60秒超时限制，防止API请求卡死
- **Gotify推送超时**：10秒超时限制
- **ntfy推送超时**：10秒超时限制
- 所有网络操作都有超时保护，确保脚本不会因网络问题而无限等待

### 内存溢出保护
- **日志行数限制**：最多处理5000行日志
- **日志大小限制**：最多处理100000字符的日志内容
- 超过限制时会自动截取最后部分，防止内存溢出

### 错误处理
- **详细的错误信息**：所有错误都有明确的提示信息，包括HTTP状态码和错误详情
- **自动清理**：使用try-catch确保临时文件被清理
- **优雅降级**：推送失败不会影响主流程，会继续执行后续步骤

### 断网保护
- 所有网络请求都有超时保护
- 失败时会记录警告信息，但不会中断整个流程

## 技术优势

### 相比Bash版本的优势：
1. **强大的异步处理**：使用Promise和async/await处理网络请求更优雅
2. **详细的错误处理**：可以捕获并显示详细的错误信息（包括HTTP状态码、错误详情）
3. **精确的超时控制**：每个请求都可以单独设置超时
4. **强大的JSON处理**：内置JSON解析，无需外部工具
5. **流式处理**：可以逐行读取大文件，避免内存问题
6. **易于调试**：console.log和错误堆栈信息更清晰

## 安装依赖

```bash
# 检查Node.js是否安装
node --version

# 如果没有安装，请先安装Node.js
# Debian/Ubuntu:
sudo apt update
sudo apt install nodejs npm

# CentOS/RHEL:
sudo yum install nodejs npm
```

## 配置说明

在脚本头部配置以下参数：

```javascript
const CONFIG = {
    // 主机名设置
    hostName: 'MiniNAS',

    // Gotify配置（留空则不发送）
    gotify: {
        url: 'https://gotify.hotine.wang',
        token: 'your_token',
        timeout: 10000 // 10秒
    },

    // ntfy配置（留空则不发送）
    ntfy: {
        url: 'https://ntfy.sh/hotine',
        timeout: 10000 // 10秒
    },

    // BigModel AI API配置
    ai: {
        url: 'https://open.bigmodel.cn/api/paas/v4/chat/completions',
        apiKey: 'your_api_key',
        model: 'glm-4',
        timeout: 60000 // 60秒
    },

    // 日志配置
    logs: {
        retentionHours: 24,
        maxLines: 5000,
        maxSize: 100000 // 字符
    }
};
```

## 使用方法

### 运行脚本

```bash
node sys_log_check.js
```

### 查看帮助

```bash
node sys_log_check.js --help
```

### 测试配置

```bash
node sys_log_check.js --test
```

## 工作流程

1. **获取日志**：使用`journalctl`获取近24小时的系统日志（级别0-4）
2. **AI分析**：将日志内容推送到BigModel AI API进行分析
3. **解析异常**：提取AI返回的异常信息并整理
4. **发送告警**：
   - 如果发现异常：发送标题告警 + 每条异常的详细告警
   - 如果没有异常：发送正常状态通知
5. **清理文件**：删除临时日志和分析文件

## 日志级别说明

- 0: emerg - 系统不可用
- 1: alert - 必须立即采取行动
- 2: crit - 严重情况
- 3: err - 错误情况
- 4: warning - 警告信息

## 推送渠道

### Gotify

需要配置`gotify.url`和`gotify.token`。

优先级设置：
- 2: 正常状态通知
- 4: 单条异常详情
- 5: 异常告警标题

### ntfy

需要配置`ntfy.url`。

推送标签：`warning,warning-circle`

## 输出文件

临时文件保存在`/tmp/`目录：
- `/tmp/sys_log_check_YYYYMMDD_HHMMSS.log` - 原始日志
- `/tmp/ai_analysis_result_YYYYMMDD_HHMMSS.json` - AI分析结果
- `/tmp/ai_anomalies_YYYYMMDD_HHMMSS.txt` - 异常信息列表

## 依赖要求

- Linux/Unix系统（需要`journalctl`）
- Node.js 12+
- `curl`命令（用于journalctl）

## 注意事项

1. 确保系统服务`systemd-journald`正在运行
2. 确保curl已安装：`sudo apt install curl` 或 `sudo yum install curl`
3. BigModel API需要有效的API密钥
4. 首次使用前请确保推送渠道配置正确
5. 脚本需要root权限才能访问系统日志

## 故障排查

### 无法获取日志

```bash
# 检查journald状态
sudo systemctl status systemd-journald

# 手动测试journalctl
journalctl --since "1 hour ago" -p 0..4
```

### AI分析失败

- 检查API密钥是否正确
- 检查网络连接
- 查看API配额是否充足
- 检查Node.js版本是否兼容（需要12+）
- 查看详细的错误信息

### 推送失败

- 确认Gotify/ntfy URL和Token配置正确
- 检查网络连接
- 查看推送服务是否正常运行
- 检查防火墙设置

### Node.js版本问题

```bash
# 检查Node.js版本
node --version

# 如果版本过低，请升级
# 使用nvm安装最新版本
nvm install --lts
```

## 常见问题

### Q: 脚本执行权限问题？

A: 使用`node`命令直接运行，不需要chmod +x

```bash
node sys_log_check.js
```

### Q: 如何在后台运行？

A: 使用nohup或pm2

```bash
# 使用nohup
nohup node sys_log_check.js > log.txt 2>&1 &

# 使用pm2
pm2 start sys_log_check.js --name "sys_log_check"
```

### Q: 如何设置定时任务？

A: 使用crontab

```bash
# 编辑crontab
crontab -e

# 添加每天凌晨2点运行
0 2 * * * cd /opt/syshealthcheck/sys_log_check && node sys_log_check.js