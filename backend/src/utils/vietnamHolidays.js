// Tự động phát hiện ngày lễ Việt Nam:
// - Lễ dương lịch (Tết DL, 30/4, 1/5, Quốc Khánh): lấy từ API Nager.Date (public, miễn phí)
// - Lễ âm lịch (Tết Nguyên Đán, Giỗ Tổ Hùng Vương): tính bằng thuật toán Hồ Ngọc Đức
// - Có cache in-memory 24h + fallback danh sách tĩnh nếu API lỗi.

const https = require('https');

// ============ Fallback tĩnh khi API lỗi ============
const FALLBACK_HOLIDAYS = [
  { name: 'Tết Dương lịch', start: '2025-01-01', end: '2025-01-01' },
  { name: 'Tết Nguyên Đán', start: '2025-01-25', end: '2025-02-02' },
  { name: 'Giỗ Tổ Hùng Vương', start: '2025-04-07', end: '2025-04-07' },
  { name: 'Giải phóng miền Nam & Quốc tế Lao động', start: '2025-04-30', end: '2025-05-01' },
  { name: 'Quốc Khánh', start: '2025-09-01', end: '2025-09-02' },
  { name: 'Tết Dương lịch', start: '2026-01-01', end: '2026-01-01' },
  { name: 'Tết Nguyên Đán', start: '2026-02-14', end: '2026-02-22' },
  { name: 'Giỗ Tổ Hùng Vương', start: '2026-04-26', end: '2026-04-26' },
  { name: 'Giải phóng miền Nam & Quốc tế Lao động', start: '2026-04-30', end: '2026-05-01' },
  { name: 'Quốc Khánh', start: '2026-09-02', end: '2026-09-03' },
  { name: 'Tết Dương lịch', start: '2027-01-01', end: '2027-01-01' },
  { name: 'Tết Nguyên Đán', start: '2027-02-04', end: '2027-02-12' },
  { name: 'Giỗ Tổ Hùng Vương', start: '2027-04-16', end: '2027-04-16' },
  { name: 'Giải phóng miền Nam & Quốc tế Lao động', start: '2027-04-30', end: '2027-05-01' },
  { name: 'Quốc Khánh', start: '2027-09-02', end: '2027-09-03' },
];

// ============ Thuật toán âm → dương (Hồ Ngọc Đức) ============
// Nguồn: https://www.informatik.uni-leipzig.de/~duc/amlich/calrules.html
function jdFromDate(dd, mm, yy) {
  const a = Math.floor((14 - mm) / 12);
  const y = yy + 4800 - a;
  const m = mm + 12 * a - 3;
  let jd = dd + Math.floor((153 * m + 2) / 5) + 365 * y + Math.floor(y / 4) - Math.floor(y / 100) + Math.floor(y / 400) - 32045;
  if (jd < 2299161) jd = dd + Math.floor((153 * m + 2) / 5) + 365 * y + Math.floor(y / 4) - 32083;
  return jd;
}
function jdToDate(jd) {
  let a, b, c;
  if (jd > 2299160) {
    a = jd + 32044;
    b = Math.floor((4 * a + 3) / 146097);
    c = a - Math.floor((b * 146097) / 4);
  } else {
    b = 0;
    c = jd + 32082;
  }
  const d = Math.floor((4 * c + 3) / 1461);
  const e = c - Math.floor((1461 * d) / 4);
  const m = Math.floor((5 * e + 2) / 153);
  const day = e - Math.floor((153 * m + 2) / 5) + 1;
  const month = m + 3 - 12 * Math.floor(m / 10);
  const year = b * 100 + d - 4800 + Math.floor(m / 10);
  return [day, month, year];
}
function newMoon(k) {
  const T = k / 1236.85;
  const T2 = T * T;
  const T3 = T2 * T;
  const dr = Math.PI / 180;
  let Jd1 = 2415020.75933 + 29.53058868 * k + 0.0001178 * T2 - 0.000000155 * T3;
  Jd1 += 0.00033 * Math.sin((166.56 + 132.87 * T - 0.009173 * T2) * dr);
  const M = 359.2242 + 29.10535608 * k - 0.0000333 * T2 - 0.00000347 * T3;
  const Mpr = 306.0253 + 385.81691806 * k + 0.0107306 * T2 + 0.00001236 * T3;
  const F = 21.2964 + 390.67050646 * k - 0.0016528 * T2 - 0.00000239 * T3;
  let C1 = (0.1734 - 0.000393 * T) * Math.sin(M * dr) + 0.0021 * Math.sin(2 * dr * M);
  C1 -= 0.4068 * Math.sin(Mpr * dr) + 0.0161 * Math.sin(dr * 2 * Mpr);
  C1 -= 0.0004 * Math.sin(dr * 3 * Mpr);
  C1 += 0.0104 * Math.sin(dr * 2 * F) - 0.0051 * Math.sin(dr * (M + Mpr));
  C1 -= 0.0074 * Math.sin(dr * (M - Mpr)) + 0.0004 * Math.sin(dr * (2 * F + M));
  C1 -= 0.0004 * Math.sin(dr * (2 * F - M)) - 0.0006 * Math.sin(dr * (2 * F + Mpr));
  C1 += 0.001 * Math.sin(dr * (2 * F - Mpr)) + 0.0005 * Math.sin(dr * (2 * Mpr + M));
  let deltat;
  if (T < -11) deltat = 0.001 + 0.000839 * T + 0.0002261 * T2 - 0.00000845 * T3 - 0.000000081 * T * T3;
  else deltat = -0.000278 + 0.000265 * T + 0.000262 * T2;
  return Jd1 + C1 - deltat;
}
function sunLongitude(jdn) {
  const T = (jdn - 2451545.0) / 36525;
  const dr = Math.PI / 180;
  const M = 357.5291 + 35999.0503 * T - 0.0001559 * T * T - 0.00000048 * T * T * T;
  const L0 = 280.46645 + 36000.76983 * T + 0.0003032 * T * T;
  let DL = (1.9146 - 0.004817 * T - 0.000014 * T * T) * Math.sin(dr * M);
  DL += (0.019993 - 0.000101 * T) * Math.sin(dr * 2 * M) + 0.00029 * Math.sin(dr * 3 * M);
  let L = L0 + DL;
  L = L * dr;
  L = L - Math.PI * 2 * Math.floor(L / (Math.PI * 2));
  return L;
}
function getSunLongitude(dayNumber, timeZone) {
  return Math.floor((sunLongitude(dayNumber - 0.5 - timeZone / 24) / Math.PI) * 6);
}
function getNewMoonDay(k, timeZone) {
  return Math.floor(newMoon(k) + 0.5 + timeZone / 24);
}
function getLunarMonth11(yy, timeZone) {
  const off = jdFromDate(31, 12, yy) - 2415021;
  const k = Math.floor(off / 29.530588853);
  let nm = getNewMoonDay(k, timeZone);
  const sunLong = getSunLongitude(nm, timeZone);
  if (sunLong >= 9) nm = getNewMoonDay(k - 1, timeZone);
  return nm;
}
function getLeapMonthOffset(a11, timeZone) {
  const k = Math.floor((a11 - 2415021.076998695) / 29.530588853 + 0.5);
  let last = 0;
  let i = 1;
  let arc = getSunLongitude(getNewMoonDay(k + i, timeZone), timeZone);
  do {
    last = arc;
    i++;
    arc = getSunLongitude(getNewMoonDay(k + i, timeZone), timeZone);
  } while (arc !== last && i < 14);
  return i - 1;
}
// Convert âm → dương. timeZone = 7 (VN).
function lunarToSolar(lunarDay, lunarMonth, lunarYear, lunarLeap, timeZone) {
  let a11, b11, off, leapOff, leapMonth;
  if (lunarMonth < 11) {
    a11 = getLunarMonth11(lunarYear - 1, timeZone);
    b11 = getLunarMonth11(lunarYear, timeZone);
  } else {
    a11 = getLunarMonth11(lunarYear, timeZone);
    b11 = getLunarMonth11(lunarYear + 1, timeZone);
  }
  off = lunarMonth - 11;
  if (off < 0) off += 12;
  if (b11 - a11 > 365) {
    leapOff = getLeapMonthOffset(a11, timeZone);
    leapMonth = leapOff - 2;
    if (leapMonth < 0) leapMonth += 12;
    if (lunarLeap !== 0 && lunarMonth !== leapMonth) return [0, 0, 0];
    else if (lunarLeap !== 0 || off >= leapOff) off += 1;
  }
  const k = Math.floor(0.5 + (a11 - 2415021.076998695) / 29.530588853);
  const monthStart = getNewMoonDay(k + off, timeZone);
  return jdToDate(monthStart + lunarDay - 1);
}

function fmt([d, m, y]) {
  return `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
}

function computeLunarHolidays(year) {
  const list = [];
  // Tết Nguyên Đán: nghỉ 29 tháng Chạp (12/năm trước) → mùng 5 tháng Giêng
  // Đơn giản hóa: mùng 1 - 1 ngày (giao thừa) → mùng 5
  const eve = lunarToSolar(30, 12, year - 1, 0, 7); // nếu tháng chạp thiếu (29), thuật toán vẫn tính ok
  const day1 = lunarToSolar(1, 1, year, 0, 7);
  const day5 = lunarToSolar(5, 1, year, 0, 7);
  // Fallback nếu ngày 30 tháng chạp không tồn tại (tháng thiếu)
  const start = eve[2] > 0 ? eve : lunarToSolar(29, 12, year - 1, 0, 7);
  if (day1[2] > 0 && day5[2] > 0) {
    list.push({ name: 'Tết Nguyên Đán', start: fmt(start), end: fmt(day5) });
  }
  // Giỗ Tổ Hùng Vương: 10/3 âm lịch
  const gioTo = lunarToSolar(10, 3, year, 0, 7);
  if (gioTo[2] > 0) list.push({ name: 'Giỗ Tổ Hùng Vương', start: fmt(gioTo), end: fmt(gioTo) });
  return list;
}

// ============ Cache + fetch ============
let cache = { at: 0, data: null };
const CACHE_MS = 24 * 60 * 60 * 1000;

function fetchJson(url) {
  return new Promise((resolve, reject) => {
    const req = https.get(url, { timeout: 5000 }, (res) => {
      let data = '';
      res.on('data', (c) => (data += c));
      res.on('end', () => {
        try { resolve(JSON.parse(data)); } catch (e) { reject(e); }
      });
    });
    req.on('error', reject);
    req.on('timeout', () => { req.destroy(new Error('timeout')); });
  });
}

async function fetchSolarHolidays(year) {
  const arr = await fetchJson(`https://date.nager.at/api/v3/PublicHolidays/${year}/VN`);
  if (!Array.isArray(arr)) throw new Error('bad response');
  // Gộp 30/4 + 1/5 nếu liền nhau, còn lại giữ nguyên
  return arr.map((h) => ({
    name: h.localName || h.name,
    start: h.date,
    end: h.date,
  }));
}

async function loadHolidays() {
  const now = Date.now();
  if (cache.data && now - cache.at < CACHE_MS) return cache.data;

  const currentYear = new Date().getFullYear();
  const years = Array.from({ length: 10 }, (_, i) => currentYear + i);
  const all = [];
  try {
    for (const y of years) {
      const solar = await fetchSolarHolidays(y);
      all.push(...solar);
      all.push(...computeLunarHolidays(y));
    }
    cache = { at: now, data: all };
    return all;
  } catch (err) {
    console.warn('[holidays] fetch failed, dùng fallback tĩnh:', err.message);
    // Vẫn cache lunar tự tính + fallback tĩnh
    const lunar = years.flatMap(computeLunarHolidays);
    const data = [...FALLBACK_HOLIDAYS, ...lunar];
    cache = { at: now, data };
    return data;
  }
}

function addDays(dateStr, days) {
  const [y, m, d] = dateStr.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  dt.setUTCDate(dt.getUTCDate() + days);
  return `${dt.getUTCFullYear()}-${String(dt.getUTCMonth() + 1).padStart(2, '0')}-${String(dt.getUTCDate()).padStart(2, '0')}`;
}

/**
 * Trả về danh sách khoảng khóa OTA (lễ ± bufferDays), đã gộp.
 * @param {number} bufferDays
 * @returns {Promise<Array<{name:string,start:string,end:string}>>}
 */
async function getHolidayLockRanges(bufferDays = 5) {
  const holidays = await loadHolidays();
  const expanded = holidays
    .map((h) => ({
      name: h.name,
      start: addDays(h.start, -bufferDays),
      end: addDays(h.end, bufferDays),
    }))
    .sort((a, b) => a.start.localeCompare(b.start));

  const merged = [];
  for (const range of expanded) {
    const last = merged[merged.length - 1];
    if (last && range.start <= addDays(last.end, 1)) {
      last.end = range.end > last.end ? range.end : last.end;
      if (!last.name.includes(range.name)) last.name += ' + ' + range.name;
    } else {
      merged.push({ ...range });
    }
  }
  return merged;
}

module.exports = { getHolidayLockRanges, addDays, loadHolidays };
