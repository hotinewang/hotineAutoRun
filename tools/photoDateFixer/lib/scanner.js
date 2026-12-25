'use strict';

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { parseFilenameDate } = require('./parseDate');
const { suggestTime } = require('./timeSuggest');
const { readExifDates, MIN_VALID_YEAR } = require('./exif');

const IMAGE_EXTS = new Set([
  '.jpg', '.jpeg', '.png', '.heic', '.heif', '.webp',
  '.tif', '.tiff', '.bmp', '.gif', '.dng', '.avif'
]);

/**
 * 文件id: 路径的sha1前12位
 * Windows 文件系统不区分大小写, 统一转小写避免同一文件不同大小写写法得到不同id;
 * 其他平台(大小写敏感)保留原样, 避免仅大小写不同的两个文件(A.jpg / a.jpg)id冲突
 */
function fileId(absPath) {
  const p = String(absPath);
  const key = process.platform === 'win32' ? p.toLowerCase() : p;
  return crypto.createHash('sha1').update(key).digest('hex').slice(0, 12);
}

/** 文件属性时间有效性: 系统时间异常(如 1970/未来)视为无效 */
function validFileTime(d) {
  if (!(d instanceof Date) || isNaN(d.getTime()) || d.getTime() <= 0) return null;
  if (d.getFullYear() < MIN_VALID_YEAR) return null;
  if (d.getTime() > Date.now() + 366 * 24 * 3600 * 1000) return null;
  return d;
}

/** 文件属性解析日期: 创建/修改等时间中最早的有效值 */
function earliestFileAttrDate(stat) {
  const list = [stat.birthtime, stat.ctime, stat.mtime].map(validFileTime).filter(Boolean);
  if (!list.length) return null;
  return list.reduce((a, b) => (a.getTime() <= b.getTime() ? a : b));
}

function walk(dir, recursive, out) {
  let entries;
  try {
    entries = fs.readdirSync(dir, { withFileTypes: true });
  } catch (err) {
    return;
  }
  for (const ent of entries) {
    if (ent.name.startsWith('.')) continue; // 跳过隐藏文件/目录
    const full = path.join(dir, ent.name);
    if (ent.isDirectory()) {
      if (recursive) walk(full, recursive, out);
      continue;
    }
    if (!ent.isFile()) continue;
    if (!IMAGE_EXTS.has(path.extname(ent.name).toLowerCase())) continue;
    out.push(full);
  }
}

async function buildItem(abs) {
  let stat;
  try { stat = fs.statSync(abs); } catch (err) { return null; }
  const { dto, cd } = await readExifDates(abs);
  const filenameDate = parseFilenameDate(path.basename(abs));
  const fileAttrDate = earliestFileAttrDate(stat);
  const sug = suggestTime(dto, cd, filenameDate, fileAttrDate);
  return {
    id: fileId(abs),
    path: abs,
    name: path.basename(abs),
    ext: path.extname(abs).toLowerCase(),
    size: stat.size,
    exifDateTimeOriginal: dto ? dto.toISOString() : null,
    exifCreateDate: cd ? cd.toISOString() : null,
    filenameDate: filenameDate ? filenameDate.toISOString() : null,
    fileAttrDate: fileAttrDate ? fileAttrDate.toISOString() : null,
    userDate: null,
    suggestedType: sug.type,
    suggestedDate: sug.date ? sug.date.toISOString() : null,
    reason: sug.reason
  };
}

/**
 * 扫描文件夹并建立索引 (并发读取EXIF, 默认8路)
 * @returns {Promise<Array<object>>} items
 */
async function scanFolder(rootDir, recursive) {
  const files = [];
  walk(path.resolve(rootDir), recursive, files);
  files.sort((a, b) => a.localeCompare(b, 'zh-CN', { numeric: true }));

  const items = new Array(files.length);
  const CONCURRENCY = 8;
  let cursor = 0;
  async function worker() {
    while (cursor < files.length) {
      const i = cursor++;
      items[i] = await buildItem(files[i]);
    }
  }
  const n = Math.min(CONCURRENCY, Math.max(files.length, 1));
  await Promise.all(Array.from({ length: n }, worker));
  return items.filter(Boolean);
}

module.exports = { scanFolder, earliestFileAttrDate, validFileTime, IMAGE_EXTS };
