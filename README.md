# hotineAutoRun
个人的脚本集合

## Trip Plan 途程规划 v20260509
这是一个基于高德地图的网页应用，可以创建旅程、添加地图标记、分享给好友。
部署：需要修改网页html文件中的高德地图API KEY。服务端可以用pm2拉起服务端代码。
使用：
- 地图右上方的日程+-按钮，可以切换日程代码（默认是0，显示全部）
- 在地图上点击可以放置地点标记或者编辑地点标记。
- 如果在地点名称中输入emoji，则第一个emoji会作为这个地点的图标

## snap_note 云端剪贴板 v20260509 
基于nodejs的云端剪贴板程序，使用例如：http://localhost:2334/mynotebookname 即可访问自己的剪贴板。
剪贴板名支持6位以上的字母/数字/下划线。
只要知道剪贴板名称就可以访问指定的剪贴板，因此勿放重要数据。
目前该版本不支持屏蔽频繁提交或恶意遍历名称等功能

## docker_controller Docker网页控制应用 v20261225
一个简化版的docker镜像管理程序（基于nodejs），可以方便的查看全部docker镜像的内存和cpu占用，以及方便的控制启停或重启。 
A simplified Docker image management program that allows you to easily view the memory and CPU usage of all Docker images, as well as start, stop and restart images with one-click operations.
- CPU 与内存百分比均按 NAS 整机计算（0~100%）。
- 环境变量：
  - `NTFY_ENABLED`：是否通过 ntfy 向 ESP32 推送容器占用信息（MEM / CPU 各一页），默认开启；设为 `false` / `0` / `no` / `off` 时关闭推送。
  - `NTFY_TOKEN`：ntfy 访问令牌，未设置时使用代码中的内置值。
- 部署：`npm install` 后 `pm2 start docker_ctrl_server.js` 即可，面板默认监听 3876 端口。

## ttfound 基金持仓收益日报 v20260428
基于天天基金网的nodejs脚本，可以每日跑批当前持仓基金的累计收益和年化收益。可直接在青龙面板使用，也可以单独运行。通过ntfy发送通知

## net_traffic_monitor VPS网络流量监控程序 V20260325
用于监控VPS的每日网络流量使用情况，超过阈值时，通过ntfy发送警报通知。
每日日终发送统计信息。

## zerotire_connect_check ZeroTier网络连通性监控脚本 (Node.js) V20260313
测试多个（2个以上）Zerotier组网设备间的连通性，如果不连通，则等待5分复测 → 仍失败则重启zerotire容器 → ntfy 通知 → 1分钟后最终检测 → ntfy 通知

## obs2hugo Obsidian转Hugo格式脚本/插件 v20260428
把Obsidian的md文件中带有blog（默认，可修改）标签的文件，转换成Hugo博客适配的md文件格式。
- obs2hugo-standalone :独立的Nodejs脚本文件，需要修改代码中的相关路径配置信息。
- obs2hugo-plugin ：Obsidian插件，可直接在Obsidian中以插件形式运行。可在插件设置中修改导出路径。
