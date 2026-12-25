'use strict';
const $ = (id) => document.getElementById(id);
let items = [];
let sortKey = 'name';
let sortDir = 1; // 1=鍗囧簭, -1=闄嶅簭
const SORT_KEYS = { name: 'thName', exif: 'thExif', filenameDate: 'thFilenameDate', fileAttrDate: 'thFileAttr', custom: 'thCustom' };
function sortValue(it) {
  switch (sortKey) {
    case 'name': return it.name;
    case 'exif': return it.exifDateTimeOriginal || it.exifCreateDate;
    case 'filenameDate': return it.filenameDate;
    case 'fileAttrDate': return it.fileAttrDate;
    case 'custom': return it.userDate;
    default: return null;
  }
}
function cmpItems(a, b) {
  const va = sortValue(a), vb = sortValue(b);
  if (va == null && vb == null) return 0;
  if (va == null) return 1; // 缂哄け鏃堕棿鎭掓帓鍦ㄦ湯灏?
  if (vb == null) return -1;
  const c = sortKey === 'name'
    ? String(va).localeCompare(String(vb), undefined, { numeric: true })
    : new Date(va).getTime() - new Date(vb).getTime();
  return c * sortDir;
}
function updateSortIndicators() {
  for (const [key, id] of Object.entries(SORT_KEYS)) {
    const el = $(id);
    if (!el.getAttribute('data-label')) el.setAttribute('data-label', el.textContent);
    el.textContent = el.getAttribute('data-label') + (sortKey === key ? (sortDir === 1 ? ' 鈻? : ' 鈻?) : '');
  }
}
function selectByType(kind) {
  const match = (t) => kind === 'filename' ? t === 'filename'
    : kind === 'exif' ? (t === 'exif_datetime_original' || t === 'exif_create_date')
      : t === 'custom';
  let n = 0;
  items.forEach(it => { it.checked = match(it.adoptedType); if (it.checked) n++; });
  render();
  const label = kind === 'filename' ? '鏂囦欢鍚嶆棩鏈? : kind === 'exif' ? 'EXIF鏃堕棿' : '鑷畾涔夋椂闂?;
  showMsg('宸插嬀閫?' + n + ' 涓互' + label + '淇敼鐨勬枃浠? + (n === 0 ? '锛堝綋鍓嶆病鏈夎绫诲瀷鏂囦欢锛? : ''));
}

function showMsg(text, isErr) {
  const el = $('msg');
  el.textContent = text || '';
  el.classList.toggle('err', !!isErr);
}
function pad(n) { return String(n).padStart(2, '0'); }
function fmtDateTime(iso) {
  if (!iso) return '-';
  const d = new Date(iso);
  if (isNaN(d)) return '-';
  return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()) +
    ' ' + pad(d.getHours()) + ':' + pad(d.getMinutes()) + ':' + pad(d.getSeconds());
}
function fmtSize(n) {
  if (n == null) return '';
  if (n < 1024) return n + ' B';
  if (n < 1048576) return (n / 1024).toFixed(1) + ' KB';
  return (n / 1048576).toFixed(2) + ' MB';
}
function isoToInput(iso) {
  if (!iso) return '';
  const d = new Date(iso);
  if (isNaN(d)) return '';
  return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()) +
    'T' + pad(d.getHours()) + ':' + pad(d.getMinutes()) + ':' + pad(d.getSeconds());
}
async function post(url, body) {
  const resp = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body || {})
  });
  return resp.json();
}
async function loadStatus() {
  try {
    const data = await fetch('/api/status').then(r => r.json());
    const w = data.writer || {};
    $('writerHint').textContent = w.found
      ? 'EXIF璇诲啓: exiftool ' + (w.version || '')
      : 'EXIF璇诲啓: exiftool涓嶅彲鐢?;
  } catch (e) { /* ignore */ }
}
async function scan(silent) {
  const dir = $('dirPath').value.trim();
  if (!dir) { showMsg('璇疯緭鍏ユ枃浠跺す鍦板潃', true); return; }
  $('scanBtn').disabled = true;
  if (!silent) showMsg('鎵弿涓€?);
  try {
    const data = await post('/api/scan', { dir: dir, recursive: $('recursive').checked });
    if (!data.ok) { showMsg('鎵弿澶辫触: ' + data.error, true); return; }
    items = data.items.map(it => Object.assign({}, it, { checked: false, adoptedType: it.suggestedType }));
    render();
    showMsg('鎵弿瀹屾垚: 鍏?' + data.total + ' 涓浘鐗囨枃浠禱n鏍圭洰褰? ' + data.root);
  } catch (e) {
    showMsg('鎵弿澶辫触: ' + e.message, true);
  } finally {
    $('scanBtn').disabled = false;
  }
}
function markLine(el, it, field) {
  el.classList.toggle('adopted', it.adoptedType === field);
}
function dateCell(it, field, iso, label) {
  const td = document.createElement('td');
  td.className = 'date';
  if (iso) {
    const s = document.createElement('span');
    s.className = 'line';
    s.textContent = fmtDateTime(iso);
    s.title = '鐐瑰嚮閲囩撼' + label + '鏃ユ湡';
    s.onclick = () => { it.adoptedType = field; render(); };
    markLine(s, it, field);
    td.appendChild(s);
  } else {
    const p = document.createElement('span');
    p.className = 'plain';
    p.textContent = '-';
    td.appendChild(p);
  }
  return td;
}
function exifCell(it) {
  // 鍙樉绀轰竴涓?EXIF 鏃堕棿锛氫紭鍏堝師鏃?DateTimeOriginal)锛屽師鏃剁己澶辨椂鍥為€€鏄剧ず鍒涘缓鏃堕棿(CreateDate)
  const field = it.exifDateTimeOriginal ? 'exif_datetime_original'
    : (it.exifCreateDate ? 'exif_create_date' : null);
  const iso = it.exifDateTimeOriginal || it.exifCreateDate;
  const td = document.createElement('td');
  td.className = 'date';
  if (field) {
    const s = document.createElement('span');
    s.className = 'line';
    s.textContent = fmtDateTime(iso);
    s.title = '鐐瑰嚮閲囩撼EXIF鏃ユ湡';
    s.onclick = () => { it.adoptedType = field; render(); };
    markLine(s, it, field);
    td.appendChild(s);
  } else {
    const p = document.createElement('span');
    p.className = 'plain';
    p.textContent = '-';
    td.appendChild(p);
  }
  return td;
}
function customCell(it) {
  const td = document.createElement('td');
  const inp = document.createElement('input');
  inp.type = 'datetime-local';
  inp.step = '1';

  // datetime-local 涓嶆敮鎸?maxlength锛涚敤 min/max 闄愬畾涓哄洓浣嶅勾浠借寖鍥淬€?
  inp.min = '0001-01-01T00:00:00';
  inp.max = '9999-12-31T23:59:59';
  inp.value = isoToInput(it.userDate);

  // 缁胯壊鐘舵€佺敱"鏄惁閲囩撼鑷畾涔夋椂闂?鍐冲畾锛岃€屼笉鏄敱鐒︾偣鍐冲畾銆?
  inp.classList.toggle('adopted', it.adoptedType === 'custom');

  inp.onchange = () => {
    const value = inp.value;

    if (!value) {
      it.userDate = null;
      if (it.adoptedType === 'custom') {
        it.adoptedType = it.suggestedType || 'none';
      }
      inp.classList.toggle('adopted', it.adoptedType === 'custom');
      return;
    }

    // datetime-local 鐨勬爣鍑?value 褰㈠ YYYY-MM-DDTHH:mm:ss銆?
    // 涓嶆帴鍙楄秴杩囧洓浣嶇殑骞翠唤锛岄伩鍏嶅紓甯稿勾浠借繘鍏ュ悗缁鐞嗐€?
    const match = value.match(/^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2}))?$/);
    if (!match) {
      showMsg('鑷畾涔夋棩鏈熸棤鏁堬細骞翠唤蹇呴』涓哄洓浣嶆暟瀛?, true);
      return;
    }

    const year = Number(match[1]);
    const d = new Date(value);
    if (year < 1 || year > 9999 || isNaN(d.getTime())) {
      showMsg('鑷畾涔夋椂闂存牸寮忔棤鏁?, true);
      return;
    }

    it.userDate = d.toISOString();
    it.adoptedType = 'custom';
    inp.classList.add('adopted');

    // 杩欓噷涓嶈兘璋冪敤 render()锛氬畠浼氭竻绌?tbody 骞堕攢姣佸綋鍓嶈緭鍏ユ锛?
    // 瀵艰嚧鍘熺敓鏃ユ湡鎺т欢澶辩劍銆佺紪杈戜腑鏂垨鍐呭琚竻绌恒€?
  };

  inp.onkeydown = (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      inp.blur();
    }
  };

  td.appendChild(inp);
  return td;
}
function render() {
  const tbody = $('tbody');
  tbody.innerHTML = '';
  $('tbl').style.display = items.length ? '' : 'none';
  $('empty').style.display = items.length ? 'none' : '';
  updateSortIndicators();
  const list = items.slice().sort(cmpItems);
  for (const it of list) {
    const tr = document.createElement('tr');
    const td0 = document.createElement('td');
    const chk = document.createElement('input');
    chk.type = 'checkbox';
    chk.checked = !!it.checked;
    chk.onchange = () => { it.checked = chk.checked; };
    td0.appendChild(chk);
    tr.appendChild(td0);
    const td1 = document.createElement('td');
    const a = document.createElement('a');
    a.href = '/api/image/' + it.id;
    a.target = '_blank';
    a.textContent = it.name;
    const sub = document.createElement('div');
    sub.className = 'small';
    sub.textContent = fmtSize(it.size);
    td1.appendChild(a);
    td1.appendChild(sub);
    tr.appendChild(td1);
    tr.appendChild(exifCell(it));
    tr.appendChild(dateCell(it, 'filename', it.filenameDate, '鏂囦欢鍚?));
    tr.appendChild(dateCell(it, 'file_attr', it.fileAttrDate, '鏂囦欢灞炴€?));
    const td5 = document.createElement('td');
    td5.appendChild(customCell(it));
    tr.appendChild(td5);
    tbody.appendChild(tr);
  }
}
async function processSelected() {
