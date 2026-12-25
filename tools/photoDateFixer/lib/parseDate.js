'use strict';

/**
 * 文件名日期解析函数
 * 在文件名任意位置匹配, 按优先级依次尝试, 命中后严格校验年月日时分秒, 不合法则继续下一个模式:
 *  1. YYYYMMDD[分隔符]HHMMSS : 20250102_123121 / 20250102-123121 / 20250102123121
 *     分隔符支持 _ - . 空格 T 或省略
 *  2. 13位毫秒时间戳 : mmexport1797585920656
 *  3. 10位秒级时间戳
 *  4. 12位 YYMMDDHHMMSS
 *  5. 8位 YYYYMMDD (仅日期, 时间按 00:00:00)
 * 时间戳限定 2000-01-01 ~ 2100-01-01, 防止把随机编号误判为时间
 * 同一模式内会遍历文件名中所有匹配位置: 靠前的非法数字片段不会挡住后面的合法日期
 * 解析不到返回 null
 */

const TS_MIN_SEC = 946684800;  // 2000-01-01 00:00:00 UTC
const TS_MAX_SEC = 4102444800; // 2100-01-01 00:00:00 UTC

function pad2(n) { return String(n).padStart(2, '0'); }

function buildDate(y, mo, d, h, mi, s) {
  y = +y; mo = +mo; d = +d; h = +h; mi = +mi; s = +s;
  if (y < 1 || y > 9999) return null;
  if (mo < 1 || mo > 12) return null;
  if (d < 1 || d > 31) return null;
  if (h < 0 || mi < 0 || s < 0 || h > 23 || mi > 59 || s > 59) return null;
  // 不能用 new Date(y, ...): 0-99 的年份会被当成 1900+y, 这里用 setFullYear 保留四位年份(如 0002)
  const dt = new Date(2000, 0, 1, 0, 0, 0, 0);
  dt.setFullYear(y, mo - 1, d);
  dt.setHours(h, mi, s, 0);
  if (dt.getFullYear() !== y || dt.getMonth() !== mo - 1 || dt.getDate() !== d ||
      dt.getHours() !== h || dt.getMinutes() !== mi || dt.getSeconds() !== s) return null;
  return dt;
}

function fromUnixSec(sec) {
  if (sec < TS_MIN_SEC || sec > TS_MAX_SEC) return null;
  return new Date(sec * 1000);
}

function parseFilenameDate(filename) {
  const name = String(filename || '');

  // 各模式用零宽前瞻配合 g 标志遍历所有匹配位置(每次匹配后只前进一个字符, 不会跳过重叠位置)

  // 1. YYYYMMDD[_-.T ]HHMMSS (分隔符可省略)
  for (const m of name.matchAll(/(?=(\d{8})[_\-\.T ]?(\d{6}))/g)) {
    const dt = buildDate(m[1].slice(0, 4), m[1].slice(4, 6), m[1].slice(6, 8),
      m[2].slice(0, 2), m[2].slice(2, 4), m[2].slice(4, 6));
    if (dt) return dt;
  }

  // 2. 13位毫秒时间戳 (如 mmexport1797585920656)
  for (const m of name.matchAll(/(?<!\d)(?=(\d{13})(?!\d))/g)) {
    const dt = fromUnixSec(Math.floor(+m[1] / 1000));
    if (dt) return dt;
  }

  // 3. 10位秒级时间戳
  for (const m of name.matchAll(/(?<!\d)(?=(\d{10})(?!\d))/g)) {
    const dt = fromUnixSec(+m[1]);
    if (dt) return dt;
  }

  // 4. 12位 YYMMDDHHMMSS
  for (const m of name.matchAll(/(?<!\d)(?=(\d{12})(?!\d))/g)) {
    const yy = +m[1].slice(0, 2);
    if (yy >= 10 && yy <= 89) {
      const dt = buildDate(2000 + yy, m[1].slice(2, 4), m[1].slice(4, 6),
        m[1].slice(6, 8), m[1].slice(8, 10), m[1].slice(10, 12));
      if (dt) return dt;
    }
  }

  // 5. 8位 YYYYMMDD
  for (const m of name.matchAll(/(?<!\d)(?=(\d{8})(?!\d))/g)) {
    const dt = buildDate(m[1].slice(0, 4), m[1].slice(4, 6), m[1].slice(6, 8), 0, 0, 0);
    if (dt) return dt;
  }

  return null;
}

module.exports = { parseFilenameDate, pad2, buildDate };
