'use strict';

const fs = require('fs');
const path = require('path');
const { pad2, parseFilenameDate } = require('./parseDate');
const { suggestTime, TIME_TYPE, EXIF_MATCH_DIFF_MS } = require('./timeSuggest');
const { writeExifDates } = require('./exif');
const { earliestFileAttrDate } = require('./scanner');

const LOG_DIR = path.join(__dirname, '..', 'log');
const LOG_FILE = path.join(LOG_DIR, 'rename.log');

/** 年份固定输出四位: 0002 年时 getFullYear() 只返回 2, 需补零成 0002(否则文件名变成 20101_...) */
function padYear(n) { return String(n).padStart(4, '0'); }

/** Date -> "20261213_122033" */
function fmtStamp(d) {
  return padYear(d.getFullYear()) + pad2(d.getMonth() + 1) + pad2(d.getDate()) +
    '_' + pad2(d.getHours()) + pad2(d.getMinutes()) + pad2(d.getSeconds());
}

/** 操作日志时间 -> "20261213 23:12:12" */
function fmtLogTime(d) {
  return padYear(d.getFullYear()) + pad2(d.getMonth() + 1) + pad2(d.getDate()) +
    ' ' + pad2(d.getHours()) + ':' + pad2(d.getMinutes()) + ':' + pad2(d.getSeconds());
}

/** ISO字符串/null -> Date|null (不能用 new Date(null): 会得到 1970-01-01) */
function toDateOrNull(v) {
  if (!v) return null;
  const d = new Date(v);
  return isNaN(d.getTime()) ? null : d;
}

/**
 * EXIF(DateTimeOriginal 优先, 其次 CreateDate) 与文件名日期是否都存在且相差 ≤ EXIF_MATCH_DIFF_MS
 * 该条件下采纳文件名日期时 EXIF 视为一致: 保持 EXIF 不变, 也不加 _timefix
 */
function exifMatchesFilename(item) {
  if (!item) return false;
  const fn = toDateOrNull(item.filenameDate);
  const ex = toDateOrNull(item.exifDateTimeOriginal) || toDateOrNull(item.exifCreateDate);
  if (!fn || !ex) return false;
  return Math.abs(ex.getTime() - fn.getTime()) <= EXIF_MATCH_DIFF_MS;
}

/**
 * 是否加 _timefix 后缀 (未使用 EXIF 的才加):
 * - 采纳 EXIF 日期 → 不加 (20261213_122033.jpg)
 * - 采纳 文件名日期 且 EXIF 存在并与文件名日期一致(相差≤2秒, EXIF保持不变) → 不加
 * - 采纳 文件名日期 但 EXIF 缺失或与文件名日期不一致(会改写EXIF) → 加 (20261213_122033_timefix.jpg)
 * - 采纳 文件属性日期 / 自定义日期 → 加 (20261213_122033_timefix.jpg)
 */
function needTimefix(item, type) {
  if (type === TIME_TYPE.EXIF_DTO || type === TIME_TYPE.EXIF_CD) return false;
  if (type === TIME_TYPE.FILENAME) return !exifMatchesFilename(item);
  return true;
}

/** 路径是否指向同一文件 (Windows 不区分大小写, 比较时统一小写) */
function samePath(a, b) {
  const ra = path.resolve(a);
  const rb = path.resolve(b);
  return process.platform === 'win32' ? ra.toLowerCase() === rb.toLowerCase() : ra === rb;
}

/**
 * 计算不覆盖已有文件的目标文件名
 * 冲突时自动加序号: 20261213_122033_1_timefix.jpg (序号在 _timefix 之前)
 */
function buildTargetName(dir, base, ext, withTimefix, currentPath) {
  const suffix = withTimefix ? '_timefix' : '';
  const candidates = [base + suffix + ext];
  for (let i = 1; i <= 999; i++) candidates.push(base + '_' + i + suffix + ext);
  for (const name of candidates) {
    const full = path.join(dir, name);
    if (samePath(full, currentPath)) return name; // 名称未变化, 无需重命名
    if (!fs.existsSync(full)) return name;
  }
  return null;
}

function appendLog(line) {
  if (!fs.existsSync(LOG_DIR)) fs.mkdirSync(LOG_DIR, { recursive: true });
  fs.appendFileSync(LOG_FILE, line + '\r\n', 'utf8');
}

/** 根据采纳类型从索引条目取对应日期 */
function pickAdoptedDate(item, type, userDate) {
  switch (type) {
    case TIME_TYPE.FILENAME: return item.filenameDate ? new Date(item.filenameDate) : null;
    case TIME_TYPE.EXIF_DTO: return item.exifDateTimeOriginal ? new Date(item.exifDateTimeOriginal) : null;
    case TIME_TYPE.EXIF_CD: return item.exifCreateDate ? new Date(item.exifCreateDate) : null;
    case TIME_TYPE.FILE_ATTR: return item.fileAttrDate ? new Date(item.fileAttrDate) : null;
    case TIME_TYPE.CUSTOM: return userDate ? new Date(userDate) : null;
    default: return null;
  }
}

/**
 * 处理选中的文件: 按采纳时间重命名 + 修复EXIF + 写操作日志
 * @param {Array<{id:string,type:string,userDate?:string}>} selected
 * @param {Map<string,object>} lastIndex 最近一次扫描的索引
 */
async function processItems(selected, lastIndex) {
  const results = [];
  for (const sel of selected) {
    const item = lastIndex.get(sel.id);
    const r = {
      id: sel.id,
      ok: false,
      name: (item && item.name) || sel.name || sel.id,
      newName: null,
      exifWriter: null,
      exifSkipped: false,
      error: null
    };
    try {
      if (!item) throw new Error('索引中不存在该文件, 请重新扫描');
      if (!sel.type || sel.type === TIME_TYPE.NONE) throw new Error('该文件没有可采纳的时间');
      const date = pickAdoptedDate(item, sel.type, sel.userDate);
      if (!date || isNaN(date.getTime())) throw new Error('采纳时间为空或无效(类型: ' + sel.type + ')');

      const dir = path.dirname(item.path);
      const ext = path.extname(item.name); // 保留原扩展名
      const base = fmtStamp(date);
      // EXIF存在且与文件名日期一致(相差≤2秒): 采纳文件名日期, 但EXIF保持不变(不写EXIF, 不加_timefix)
      const keepExif = sel.type === TIME_TYPE.FILENAME && exifMatchesFilename(item);
      const newName = buildTargetName(dir, base, ext, needTimefix(item, sel.type), item.path);
      if (!newName) throw new Error('无法生成不冲突的目标文件名');

      const newPath = path.join(dir, newName);
      if (!samePath(newPath, item.path)) {
        // buildTargetName 已规避同名, 这里再兜底一次: fs.renameSync 会直接覆盖已存在的目标文件
        if (fs.existsSync(newPath)) throw new Error('目标文件已存在, 放弃重命名: ' + newName);
        fs.renameSync(item.path, newPath);
        r.renamed = true;
      }
      r.newName = newName;
      r.path = newPath;

      // 修复EXIF时间 (exiftool, 支持 JPEG/HEIC/PNG/TIFF 等); EXIF与文件名日期一致时保持EXIF不变
      let exifWritten = false;
      if (keepExif) {
        r.exifSkipped = true;
      } else {
        try {
          const { writer } = await writeExifDates(newPath, date);
          r.exifWriter = writer;
          exifWritten = true;
        } catch (err) {
          r.error = '已重命名, 但EXIF修复失败: ' + err.message;
        }
      }

      // 写操作日志 (仅实际发生重命名时)
      if (r.renamed) {
        appendLog(fmtLogTime(new Date()) + ' ' + item.name + ' -> ' + newName);
      }

      // 更新内存索引 (无需重新扫描即可继续操作)
      const stat = fs.statSync(newPath);
      item.path = newPath;
      item.name = newName;
      item.size = stat.size;
      // 仅在真正写入EXIF成功时才更新索引中的EXIF值; 保持EXIF不变/写入失败时保留原值
      if (exifWritten) {
        item.exifDateTimeOriginal = date.toISOString();
        item.exifCreateDate = date.toISOString();
      }
      const fnDate = parseFilenameDate(newName);
      item.filenameDate = fnDate ? fnDate.toISOString() : null;
      const fa = earliestFileAttrDate(stat);
      item.fileAttrDate = fa ? fa.toISOString() : null;
      const sug = suggestTime(
        toDateOrNull(item.exifDateTimeOriginal),
        toDateOrNull(item.exifCreateDate),
        fnDate,
        fa
      );
      item.suggestedType = sug.type;
      item.suggestedDate = sug.date ? sug.date.toISOString() : null;
      item.reason = sug.reason;
      item.userDate = null;

      r.ok = true;
    } catch (err) {
      r.error = r.error || err.message;
    }
    results.push(r);
  }
  return { ok: true, results };
}

module.exports = { processItems, fmtStamp, fmtLogTime, needTimefix, buildTargetName, exifMatchesFilename, samePath };
