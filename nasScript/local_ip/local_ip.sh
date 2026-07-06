#!/bin/bash
# ===================说明====================
# 这个脚本用于输出主机的内网主网卡IP和其他网卡IP
# 并通过NTFY和Gotify把IP信息推送出去（需要修改配置区域）
# 可以手动执行，也可以加入到Linux系统的开机计划任务中。
#   - 在开机计划任务中，由于运行脚本时，系统还没获取到IP地址，因此脚本开始有一个sleep 30 （延迟30秒执行）
# ===========================================

# ================= 配置区域 =================
# 主机名设置（用于推送标题和内容显示）
HOST_NAME="MiniNAS"

# Gotify 推送配置（以下两个参数留空时，不发送对应消息）
GOTIFY_URL="https://gotify.hotine.wang"
GOTIFY_TOKEN="AnXQQF6N6Uf6sf-"

# ntfy 推送配置（以下参数留空时，不发送对应消息）
NTFY_URL="https://ntfy.sh/hotine"
# ============================================

# 【核心优化 1】等待 30 秒，确保 OMV 开机后网卡和网络完全就绪
sleep 30

# 【核心优化 2】自动获取系统命令的绝对路径，防止 OMV 计划任务找不到命令
IP_CMD=$(which ip || echo "/sbin/ip")
CURL_CMD=$(which curl || echo "/usr/bin/curl")

# 1. 自动获取当前拥有默认路由（负责上网）的主网卡名称
main_interface=$($IP_CMD route | grep default | awk '{print $5}' | head -n 1)

if [ -n "$main_interface" ]; then
    # 提取主网卡的内网 IP
    main_ip=$($IP_CMD -o -4 addr show dev "$main_interface" | awk '{print $4}' | cut -d/ -f1)
    
    MAIN_SECTION="【主核心网卡】\n网卡名称 : $main_interface\n内网 IP  : $main_ip"
else
    MAIN_SECTION="【提示】: 未找到默认主网卡，机器可能处于断网状态。"
    main_ip=""
fi

# 2. 遍历所有网卡，排除主网卡和本地回环(127.0.0.1)
OTHER_SECTION=""
other_found=""

while read -r line; do
    interface=$(echo "$line" | awk '{print $2}')
    ip=$(echo "$line" | awk '{print $4}' | cut -d/ -f1)
    
    # 过滤掉 127.0.0.1 和刚刚已经显示过的主 IP
    if [ "$ip" != "127.0.0.1" ] && [ "$ip" != "$main_ip" ]; then
        OTHER_SECTION="${OTHER_SECTION}网卡: ${interface} ----> IP: ${ip}\n"
        other_found="true"
    fi
done < <($IP_CMD -o -4 addr show)

if [ -z "$other_found" ]; then
    OTHER_SECTION="(未发现其他活跃的次要网卡)"
fi

# 3. 组装最终文本内容
REPORT_TEXT="====================
  ${HOST_NAME} 开机 IP 报告
====================
$MAIN_SECTION
--------------------
【其他网卡列表】
$OTHER_SECTION===================="

# ================= 推送逻辑 =================

# 1. 推送到 Gotify
if [ -n "$GOTIFY_URL" ] && [ -n "$GOTIFY_TOKEN" ]; then
    GOTIFY_MSG=$(echo -e "$REPORT_TEXT" | sed 's/$/  /')
    $CURL_CMD -s -X POST "${GOTIFY_URL}/message?token=${GOTIFY_TOKEN}" \
        -F "title=${HOST_NAME} 重启 IP 状态报告" \
        -F "message=${GOTIFY_MSG}" \
        -F "extras[client::display][contentType]=text/markdown" > /dev/null
fi

# 2. 推送到 ntfy
if [ -n "$NTFY_URL" ]; then
    $CURL_CMD -s \
        -H "Title: ${HOST_NAME} 重启 IP 状态报告" \
        -H "Tags: unamused,computer" \
        -d "$(echo -e "$REPORT_TEXT")" \
        -$NTFY_URL > /dev/null
fi