'use strict';

const express = require('express');
const fs = require('fs');
const path = require('path');
const { scanFolder } = require('./lib/scanner');
const { processItems } = require('./lib/processor');
const { getWriterStatus, shutdown } = require('./lib/exif');

const PORT = process.env.PORT || 5877;

const app = express();
app.use(express.json({ limit: '2mb' }));
app.use(express.static(path.join(__dirname, 'public')));

// 最近一次扫描的索引: id -> item
let lastIndex = new Map();

// 扫描并建立索引
app.post('/api/scan', async (req, res) => {
  try {
    const body = req.body || {};
    const dir = String(body.dir || '').trim();
    const recursive = !!body.recursive;
    if (!dir) return res.status(400).json({ ok: false, error: '请输入文件夹路径' });
    const root = path.resolve(dir);
    if (!fs.existsSync(root)) return res.status(400).json({ ok: false, error: '路径不存在: ' + root });
    if (!fs.statSync(root).isDirectory()) return res.status(400).json({ ok: false, error: '路径不是文件夹: ' + root });

    const items = await scanFolder(root, recursive);
    lastIndex = new Map(items.map((it) => [it.id, it]));
    res.json({ ok: true, root, total: items.length, items });
  } catch (err) {
    res.status(500).json({ ok: false, error: err.message });
  }
});

// 处理已选择的文件: 重命名 + 修复EXIF + 写日志
app.post('/api/process', async (req, res) => {
  try {
    const items = req.body && req.body.items;
    if (!Array.isArray(items) || items.length === 0) {
      return res.status(400).json({ ok: false, error: '没有勾选任何文件' });
    }
    // 同一文件只处理一次 (重复 id 会重复写 EXIF / 重复处理同一索引项)
    const seen = new Set();
    const uniq = items.filter((it) => {
      const id = it && it.id;
      if (seen.has(id)) return false;
      seen.add(id);
      return true;
    });
    const result = await processItems(uniq, lastIndex);
    const refreshed = result.results
      .map((r) => lastIndex.get(r.id))
      .filter(Boolean);
    res.json({ ok: true, results: result.results, items: refreshed });
  } catch (err) {
    res.status(500).json({ ok: false, error: err.message });
  }
});

// 打开/预览图片
app.get('/api/image/:id', (req, res) => {
  const item = lastIndex.get(req.params.id);
  if (!item) return res.status(404).end('Not Found');
  if (!fs.existsSync(item.path)) return res.status(404).end('File Missing: ' + item.name);
  res.sendFile(item.path);
});

// 查看重命名日志
app.get('/api/log', (req, res) => {
  const logPath = path.join(__dirname, 'log', 'rename.log');
  const content = fs.existsSync(logPath) ? fs.readFileSync(logPath, 'utf8') : '';
  res.json({ ok: true, content });
});

// exiftool 运行状态
app.get('/api/status', async (req, res) => {
  try {
    const writer = await getWriterStatus();
    res.json({ ok: true, writer });
  } catch (err) {
    res.json({ ok: true, writer: { found: false, error: err.message } });
  }
});

// 直接运行时启动HTTP服务; 被require时不启动, 便于集成测试复用
if (require.main === module) {
  app.listen(PORT, () => {
    console.log('[PhotoDateFixer] 服务已启动: http://localhost:' + PORT);
  });
}

module.exports = app;

// 退出时关闭 exiftool 常驻进程
async function exitHandler() {
  await shutdown();
  process.exit(0);
}
process.on('SIGINT', exitHandler);
process.on('SIGTERM', exitHandler);
