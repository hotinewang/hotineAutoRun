'use strict';

/**
 * EXIF 读写模块 (基于 exiftool-vendored, 自动内置 exiftool 二进制)
 * - 读取: exiftool.read, 支持 JPEG/HEIC/PNG/TIFF/DNG 等全部 exiftool 支持的格式
 * - 写入: exiftool.write, 同时写入 DateTimeOriginal / CreateDate / ModifyDate
 */

const { ExifTool } = require('exiftool-vendored');

/** 低于该年份的EXIF时间视为无效(如 0000:00:00), EXIF标准1995年后才出现 */
const MIN_VALID_YEAR = 1995;

const exiftool = new ExifTool();

function pad2(n) { return String(n).padStart(2, '0'); }
/** EXIF 年份必须是四位: 0002 年时 getFullYear() 只返回 2, 需补零成 0002 */
function padYear(n) { return String(n).padStart(4, '0'); }

/** Date -> exiftool写入格式 "2026:12:13 12:20:33" */
function fmtExifDate(d) {
  return padYear(d.getFullYear()) + ':' + pad2(d.getMonth() + 1) + ':' + pad2(d.getDate()) +
    ' ' + pad2(d.getHours()) + ':' + pad2(d.getMinutes()) + ':' + pad2(d.getSeconds());
}

function fromYMDHMS(y, mo, d, h, mi, s) {
  y = +y; mo = +mo; d = +d; h = +h; mi = +mi; s = +s;
  if (mo < 1 || mo > 12 || d < 1 || d > 31 || h > 23 || mi > 59 || s > 59) return null;
  const dt = new Date(y, mo - 1, d, h, mi, s);
  if (dt.getFullYear() !== y || dt.getMonth() !== mo - 1 || dt.getDate() !== d) return null;
  return dt;
}

/**
 * EXIF时间规范化: exiftool-vendored 可能返回 ExifDateTime/ExifDate 对象、Date 或原始字符串
 * 无效值(如 0000:00:00)返回 null
 */
function normalizeExifDate(v) {
  if (!v) return null;
  // 注意: Date / ExifDateTime 分支不设 MIN_VALID_YEAR 下限 —— exiftool 读回的极小年份
  // (如用户自定义 0002-01-01 写入后回读) 需要原样读回; 只有字符串兜底解析才用下限过滤
  if (v instanceof Date) return isNaN(v.getTime()) ? null : v;
  if (typeof v.toDate === 'function') {
    const d = v.toDate();
    return (d instanceof Date && !isNaN(d.getTime())) ? d : null;
  }
  if (typeof v === 'string') {
    let m = v.match(/^(\d{4})[:-](\d{2})[:-](\d{2})[ T](\d{2}):(\d{2}):(\d{2})/);
    if (!m) m = v.match(/^(\d{4})[:-](\d{2})[:-](\d{2})$/);
    if (m) {
      const dt = fromYMDHMS(m[1], m[2], m[3], m[4] || 0, m[5] || 0, m[6] || 0);
      if (!dt || dt.getFullYear() < MIN_VALID_YEAR) return null;
      return dt;
    }
    const d = new Date(v);
    if (!isNaN(d.getTime()) && d.getFullYear() >= MIN_VALID_YEAR) return d;
    return null;
  }
  return null;
}

/**
 * 读取EXIF时间
 * @returns {Promise<{dto: Date|null, cd: Date|null}>} DateTimeOriginal / CreateDate
 */
async function readExifDates(filePath) {
  try {
    const tags = await exiftool.read(filePath);
    if (!tags) return { dto: null, cd: null };
    return {
      dto: normalizeExifDate(tags.DateTimeOriginal),
      cd: normalizeExifDate(tags.CreateDate)
    };
  } catch (err) {
    return { dto: null, cd: null };
  }
}

/**
 * 写入EXIF时间: DateTimeOriginal / CreateDate / ModifyDate 三个字段
 * @returns {Promise<{writer:string}>}
 */
async function writeExifDates(filePath, date) {
  const t = fmtExifDate(date);
  await exiftool.write(filePath, {
    DateTimeOriginal: t,
    CreateDate: t,
    ModifyDate: t
  }, ['-overwrite_original']);
  return { writer: 'exiftool' };
}

/** exiftool运行状态(供 /api/status 与前端展示) */
async function getWriterStatus() {
  try {
    const v = await exiftool.version();
    return { found: true, version: String(v).trim() };
  } catch (err) {
    return { found: false, error: err.message };
  }
}

/** 关闭exiftool常驻进程 */
async function shutdown() {
  try { await exiftool.end(); } catch (err) { /* ignore */ }
}

module.exports = {
  readExifDates,
  writeExifDates,
  getWriterStatus,
  shutdown,
  normalizeExifDate,
  fmtExifDate,
  MIN_VALID_YEAR
};
