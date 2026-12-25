'use strict';

/** 时间类型常量 */
const TIME_TYPE = {
  FILENAME: 'filename',                 // 文件名解析日期
  EXIF_DTO: 'exif_datetime_original',   // EXIF DateTimeOriginal
  EXIF_CD: 'exif_create_date',          // EXIF CreateDate
  FILE_ATTR: 'file_attr',               // 文件属性日期(最早有效值)
  CUSTOM: 'custom',                     // 用户自定义录入
  NONE: 'none'                          // 无可用时间
};

/** EXIF与文件名日期视为一致的容差: 2秒 */
const EXIF_MATCH_DIFF_MS = 2 * 1000;

function isDate(v) { return v instanceof Date && !isNaN(v.getTime()); }

/**
 * 时间对比建议函数
 * @param {Date|null} exifDTO      EXIF DateTimeOriginal
 * @param {Date|null} exifCD       EXIF CreateDate
 * @param {Date|null} filenameDate 文件名解析日期
 * @param {Date|null} fileAttrDate 文件属性最早日期
 * @returns {{type:string, date:Date|null, reason:string}}
 *
 * 规则:
 * 1. exif(DTO优先,其次CreateDate)存在 且 文件名日期存在 且 相差<=2秒 → 采纳文件名日期
 * 2. exif存在 且 文件名无日期 → 采纳exif日期
 * 3. 其他情况按 exif > 文件名 > 文件属性 优先级取第一个存在的; 全部缺失 → none
 */
function suggestTime(exifDTO, exifCD, filenameDate, fileAttrDate) {
  let exif = null;
  if (isDate(exifDTO)) exif = { type: TIME_TYPE.EXIF_DTO, date: exifDTO };
  else if (isDate(exifCD)) exif = { type: TIME_TYPE.EXIF_CD, date: exifCD };

  if (exif && isDate(filenameDate) &&
      Math.abs(exif.date.getTime() - filenameDate.getTime()) <= EXIF_MATCH_DIFF_MS) {
    return { type: TIME_TYPE.FILENAME, date: filenameDate, reason: 'EXIF与文件名日期一致(相差≤2秒)' };
  }
  if (exif && !isDate(filenameDate)) {
    return { type: exif.type, date: exif.date, reason: 'EXIF存在且文件名无日期' };
  }
  const priority = [
    exif,
    isDate(filenameDate) ? { type: TIME_TYPE.FILENAME, date: filenameDate } : null,
    isDate(fileAttrDate) ? { type: TIME_TYPE.FILE_ATTR, date: fileAttrDate } : null
  ];
  for (const cand of priority) {
    if (cand && cand.date) return { type: cand.type, date: cand.date, reason: '按优先级 EXIF > 文件名 > 文件属性' };
  }
  return { type: TIME_TYPE.NONE, date: null, reason: '未找到任何可用时间' };
}

module.exports = { suggestTime, TIME_TYPE, EXIF_MATCH_DIFF_MS };
