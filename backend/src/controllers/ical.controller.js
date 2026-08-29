const crypto = require('crypto');
const { v4: uuidv4 } = require('uuid');
const { query } = require('../config/database');
const { triggerCalendarBackup } = require('./googleSheets.controller');
const { getHolidayLockRanges, addDays } = require('../utils/vietnamHolidays');

// ============ Export token (HMAC of roomId with JWT_SECRET) ============
// Prevents unauthenticated PII leak: only holders of a valid token can pull the feed.
function getExportSecret() {
  return process.env.JWT_SECRET || process.env.ICAL_EXPORT_SECRET || 'dev-only-insecure-secret-change-me';
}
function computeExportToken(roomId) {
  return crypto.createHmac('sha256', getExportSecret()).update(`ical:${roomId}`).digest('hex').slice(0, 32);
}
function verifyExportToken(roomId, token) {
  if (!token || typeof token !== 'string') return false;
  const expected = computeExportToken(roomId);
  try {
    const a = Buffer.from(expected, 'hex');
    const b = Buffer.from(token, 'hex');
    return a.length === b.length && crypto.timingSafeEqual(a, b);
  } catch { return false; }
}

async function getExportToken(req, res) {
  const { roomId } = req.params;
  const rooms = await query('SELECT id FROM rooms WHERE id = ?', [roomId]);
  if (!rooms.length) return res.status(404).json({ error: 'Không tìm thấy phòng' });
  res.json({ token: computeExportToken(roomId) });
}

// Số ngày khóa trước & sau mỗi ngày lễ khi xuất iCal cho OTA
const HOLIDAY_LOCK_BUFFER_DAYS = 5;

// ============ Timezone & Date Helpers ============

// Get current date in Vietnam timezone (UTC+7) as YYYY-MM-DD
function getVietnamToday() {
  const now = new Date();
  const vnTime = new Date(now.getTime() + 7 * 60 * 60 * 1000);
  return `${vnTime.getUTCFullYear()}-${String(vnTime.getUTCMonth() + 1).padStart(2, '0')}-${String(vnTime.getUTCDate()).padStart(2, '0')}`;
}

function formatDateToIcal(dateStr) {
  // Convert YYYY-MM-DD to YYYYMMDD
  return dateStr.replace(/-/g, '');
}

function formatDateString(date) {
  if (!date) return null;
  if (typeof date === 'string') {
    if (/^\d{4}-\d{2}-\d{2}/.test(date)) return date.substring(0, 10);
    return date;
  }
  const d = new Date(date);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

/**
 * Gom toàn bộ khoảng khóa ngày lễ dùng cho iCal:
 * - Lễ Việt Nam tính tự động (utils/vietnamHolidays) + buffer ±N ngày
 * - Lễ do admin tự thêm trong bảng `holidays` + buffer ±N ngày
 * Đã lọc bỏ lễ đã qua và cắt ngày bắt đầu về hôm nay để không xuất block quá khứ.
 */
function holidayLockKey(name, start, end) {
  return crypto.createHash('sha1').update(`${name}|${end}`).digest('hex').slice(0, 16);
}

async function ensureHolidayLockTable() {
  await query(`CREATE TABLE IF NOT EXISTS holiday_lock_settings (
    lock_key VARCHAR(32) PRIMARY KEY,
    name VARCHAR(255) NULL,
    start_date DATE NULL,
    end_date DATE NULL,
    enabled TINYINT(1) NOT NULL DEFAULT 0,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`);
}

// Trả về tất cả mốc lễ kèm trạng thái bật/tắt (mặc định TẮT — không chặn)
async function buildHolidayLockCandidates(bufferDays = HOLIDAY_LOCK_BUFFER_DAYS) {
  const merged = await buildHolidayLocks(bufferDays);
  let settings = [];
  try {
    await ensureHolidayLockTable();
    settings = await query('SELECT lock_key, enabled FROM holiday_lock_settings');
  } catch (e) {
    settings = [];
  }
  const map = new Map(settings.map((s) => [s.lock_key, !!s.enabled]));
  return merged.map((r) => {
    const key = holidayLockKey(r.name, r.start, r.end);
    return { ...r, key, enabled: map.get(key) === true };
  });
}

async function buildEnabledHolidayLocks(bufferDays = HOLIDAY_LOCK_BUFFER_DAYS) {
  const all = await buildHolidayLockCandidates(bufferDays);
  return all.filter((r) => r.enabled);
}

async function buildHolidayLocks(bufferDays = HOLIDAY_LOCK_BUFFER_DAYS) {
  const today = getVietnamToday();
  let ranges = [];

  try {
    ranges = await getHolidayLockRanges(bufferDays);
  } catch (e) {
    console.error('[ical] Không lấy được danh sách lễ tự động:', e.message);
    ranges = [];
  }

  try {
    const customHolidays = await query(
      'SELECT name, start_date, end_date FROM holidays WHERE end_date >= CURDATE()'
    );
    for (const h of customHolidays) {
      const start = formatDateString(h.start_date);
      const end = formatDateString(h.end_date);
      if (!start || !end) continue;
      ranges.push({
        name: h.name || 'Ngày lễ',
        start: addDays(start, -bufferDays),
        end: addDays(end, bufferDays),
      });
    }
  } catch (e) {
    // Bảng holidays có thể chưa tồn tại — bỏ qua
  }

  // Lọc lễ đã qua, cắt start về hôm nay, gộp các khoảng chồng nhau
  const upcoming = ranges
    .filter((r) => r && r.start && r.end && r.end >= today)
    .map((r) => ({ ...r, start: r.start < today ? today : r.start }))
    .sort((a, b) => a.start.localeCompare(b.start));

  const merged = [];
  for (const r of upcoming) {
    const last = merged[merged.length - 1];
    if (last && r.start <= addDays(last.end, 1)) {
      if (r.end > last.end) last.end = r.end;
      if (!last.name.includes(r.name)) last.name += ' + ' + r.name;
    } else {
      merged.push({ ...r });
    }
  }
  return merged;
}

// PUT /api/ical/holiday-locks/:key — bật/tắt chặn một mốc lễ
async function setHolidayLock(req, res) {
  try {
    const { key } = req.params;
    const enabled = req.body?.enabled ? 1 : 0;
    const candidates = await buildHolidayLockCandidates();
    const target = candidates.find((c) => c.key === key);
    if (!target) return res.status(404).json({ error: 'Không tìm thấy mốc lễ' });

    await ensureHolidayLockTable();
    await query(
      `INSERT INTO holiday_lock_settings (lock_key, name, start_date, end_date, enabled)
       VALUES (?, ?, ?, ?, ?)
       ON DUPLICATE KEY UPDATE name = VALUES(name), start_date = VALUES(start_date), end_date = VALUES(end_date), enabled = VALUES(enabled)`,
      [key, target.name.slice(0, 255), target.start, target.end, enabled]
    );

    res.json({ ...target, enabled: !!enabled });
  } catch (error) {
    console.error('Set holiday lock error:', error);
    res.status(500).json({ error: 'Không cập nhật được khóa lễ' });
  }
}

// GET /api/ical/holiday-locks — xem trước các mốc lễ đang được khóa trên OTA
async function getHolidayLocks(req, res) {
  try {
    const locks = await buildHolidayLockCandidates();
    res.json({ bufferDays: HOLIDAY_LOCK_BUFFER_DAYS, locks });
  } catch (error) {
    console.error('Get holiday locks error:', error);
    res.status(500).json({ error: 'Không tải được danh sách khóa lễ' });
  }
}


// Agoda/Ctrip dùng parser nghiêm ngặt: chỉ chấp nhận ASCII, dòng <= 75 octet.
function toAscii(str) {
  return String(str == null ? '' : str)
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd').replace(/Đ/g, 'D')
    .replace(/[^\x20-\x7E]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function escapeIcalText(str) {
  return toAscii(str).replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,');
}

function foldIcalLine(line) {
  if (line.length <= 75) return line;
  const parts = [line.slice(0, 75)];
  let rest = line.slice(75);
  while (rest.length > 74) {
    parts.push(' ' + rest.slice(0, 74));
    rest = rest.slice(74);
  }
  if (rest.length) parts.push(' ' + rest);
  return parts.join('\r\n');
}

function generateIcalFeed(roomNumber, bookings, roomId) {
  const now = new Date().toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
  let ical = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//ThanhNha House//Hotel Management//VI',
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
    `X-WR-CALNAME:${escapeIcalText(`Phong ${roomNumber}`)}`,
    'X-WR-TIMEZONE:Asia/Ho_Chi_Minh',
  ];

  for (const b of bookings) {
    // Giờ linh hoạt: nhận sớm trước 14:00 → chặn thêm đêm trước;
    // trả trễ sau 12:00 → chặn thêm đêm sau (DTEND là exclusive).
    const hhmm = (v, fallback) => {
      if (!v) return fallback;
      const m = String(v).match(/(\d{2}):(\d{2})/);
      return m ? `${m[1]}:${m[2]}` : fallback;
    };
    let startDate = formatDateString(b.check_in_date);
    let endDate = formatDateString(b.check_out_date);
    if (hhmm(b.check_in_time, '14:00') < '14:00') startDate = addDays(startDate, -1);
    if (hhmm(b.check_out_time, '12:00') > '12:00') endDate = addDays(endDate, 1);

    const checkIn = formatDateToIcal(startDate);
    const checkOut = formatDateToIcal(endDate);
    // Không lộ tên khách ra feed công khai — dùng label chung. Giữ nguyên nhãn khóa lễ.
    const raw = typeof b.guest_name === 'string' ? b.guest_name : '';
    const isBlock = raw.startsWith('🔒') || raw.startsWith('🔧');
    const summary = escapeIcalText(isBlock ? raw : 'Booked') || 'Blocked';
    const uid = `${String(b.id).replace(/[^A-Za-z0-9-]/g, '')}${roomId ? `-${String(roomId).replace(/[^A-Za-z0-9-]/g, '')}` : ''}@thanhnhahouse.com`;
    ical.push(
      'BEGIN:VEVENT',
      `DTSTART;VALUE=DATE:${checkIn}`,
      `DTEND;VALUE=DATE:${checkOut}`,
      `DTSTAMP:${now}`,
      `UID:${uid}`,
      `SUMMARY:${summary}`,
      'STATUS:CONFIRMED',
      'TRANSP:OPAQUE',
      'END:VEVENT'
    );
  }

  ical.push('END:VCALENDAR');
  return ical.map(foldIcalLine).join('\r\n') + '\r\n';
}

// Convert iCal date/datetime string to YYYY-MM-DD in Vietnam timezone (UTC+7)
function icalDateToLocal(rawDate) {
  if (!rawDate) return null;
  // Pure date format: 20260306 → use as-is (already a calendar date, no timezone)
  if (/^\d{8}$/.test(rawDate)) {
    return `${rawDate.slice(0, 4)}-${rawDate.slice(4, 6)}-${rawDate.slice(6, 8)}`;
  }
  // DateTime with Z (UTC): 20260305T170000Z → convert to Vietnam time (UTC+7)
  const dtMatchZ = rawDate.match(/^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})Z$/);
  if (dtMatchZ) {
    const utc = new Date(Date.UTC(
      parseInt(dtMatchZ[1]), parseInt(dtMatchZ[2]) - 1, parseInt(dtMatchZ[3]),
      parseInt(dtMatchZ[4]), parseInt(dtMatchZ[5]), parseInt(dtMatchZ[6])
    ));
    // Convert to Vietnam timezone (UTC+7)
    const vnTime = new Date(utc.getTime() + 7 * 60 * 60 * 1000);
    return `${vnTime.getUTCFullYear()}-${String(vnTime.getUTCMonth() + 1).padStart(2, '0')}-${String(vnTime.getUTCDate()).padStart(2, '0')}`;
  }
  // DateTime without Z (local time, assume already Vietnam time): 20260306T140000
  const dtMatchLocal = rawDate.match(/^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})$/);
  if (dtMatchLocal) {
    return `${dtMatchLocal[1]}-${dtMatchLocal[2]}-${dtMatchLocal[3]}`;
  }
  // Fallback: try to extract 8 digits
  const fallback = rawDate.match(/(\d{8})/);
  if (fallback) {
    const d = fallback[1];
    return `${d.slice(0, 4)}-${d.slice(4, 6)}-${d.slice(6, 8)}`;
  }
  return null;
}

// Gỡ "line folding" theo RFC 5545: dòng nối tiếp bắt đầu bằng space/tab phải
// được nối vào dòng trước. Agoda/Ctrip hay xuất UID rất dài bị gập dòng —
// nếu không gỡ, UID bị cắt → mỗi lần sync tạo bản ghi mới / mất block.
function unfoldIcal(text) {
  return String(text || '')
    .replace(/\r\n/g, '\n')
    .replace(/\r/g, '\n')
    .replace(/\n[ \t]/g, '');
}

// DURATION dạng P1D / PT24H0M0S → số ngày (làm tròn lên)
function durationToDays(raw) {
  const m = String(raw || '').match(/^P(?:(\d+)W)?(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?)?$/i);
  if (!m) return null;
  const weeks = parseInt(m[1] || '0', 10);
  const days = parseInt(m[2] || '0', 10);
  const hours = parseInt(m[3] || '0', 10);
  const total = weeks * 7 + days + (hours > 0 ? Math.ceil(hours / 24) : 0);
  return total > 0 ? total : 1;
}

function parseIcalEvents(icalText) {
  const events = [];
  const text = unfoldIcal(icalText);
  const blocks = text.split('BEGIN:VEVENT');

  for (let i = 1; i < blocks.length; i++) {
    const block = blocks[i].split('END:VEVENT')[0];
    const event = {};

    // Extract UID
    const uidMatch = block.match(/^UID[^:\n]*:(.+)$/m);
    if (uidMatch) event.uid = uidMatch[1].trim();

    // Extract SUMMARY
    const summaryMatch = block.match(/^SUMMARY[^:\n]*:(.*)$/m);
    if (summaryMatch) event.summary = summaryMatch[1].trim().replace(/\\,/g, ',').replace(/\\n/gi, ' ');

    // Extract DESCRIPTION
    const descMatch = block.match(/^DESCRIPTION[^:\n]*:(.*)$/m);
    if (descMatch) {
      const desc = descMatch[1].trim();
      event.description = desc;

      // Extract phone last 4 digits from Airbnb format
      const phoneMatch = desc.match(/Phone Number.*?(\d{4})/i);
      if (phoneMatch) event.phoneLast4 = phoneMatch[1];
    }

    // Extract DTSTART - support VALUE=DATE, datetime with Z, datetime with TZID
    const startLine = block.match(/^DTSTART[^\n]*/m);
    if (startLine) {
      const startVal = startLine[0].match(/:(\d{8}(?:T\d{6}Z?)?)/);
      if (startVal) event.checkIn = icalDateToLocal(startVal[1]);
    }

    // Extract DTEND
    const endLine = block.match(/^DTEND[^\n]*/m);
    if (endLine) {
      const endVal = endLine[0].match(/:(\d{8}(?:T\d{6}Z?)?)/);
      if (endVal) event.checkOut = icalDateToLocal(endVal[1]);
    }

    // Một số feed (Ctrip/Trip.com) dùng DURATION thay cho DTEND
    if (!event.checkOut && event.checkIn) {
      const durLine = block.match(/^DURATION[^\n]*:([^\n]+)/m);
      const days = durLine ? durationToDays(durLine[1].trim()) : null;
      event.checkOut = addDays(event.checkIn, days || 1);
    }

    // Bỏ event đã bị huỷ
    if (/^STATUS[^\n]*:CANCELLED/mi.test(block)) continue;

    // checkOut phải sau checkIn (feed lỗi thì tự bù 1 ngày)
    if (event.checkIn && event.checkOut && event.checkOut <= event.checkIn) {
      event.checkOut = addDays(event.checkIn, 1);
    }

    if (event.uid && event.checkIn && event.checkOut) {
      events.push(event);
    }
  }

  return events;
}


// ============ Export: Public iCal feed for a room ============

async function exportRoomCalendar(req, res) {
  try {
    const { roomId } = req.params;
    const token = (req.query && req.query.token) || '';
    if (!verifyExportToken(roomId, String(token))) {
      return res.status(401).send('Unauthorized: token required');
    }


    // Get room info
    const rooms = await query('SELECT room_number, status FROM rooms WHERE id = ?', [roomId]);
    if (rooms.length === 0) {
      return res.status(404).send('Room not found');
    }

    // Get active bookings for this room (only future/current - check_out >= today)
    // Gồm cả phòng chính (bookings.room_id) và phòng phụ (booking_rooms.room_id)
    const bookings = await query(
      `SELECT DISTINCT b.id, b.guest_name, b.check_in_date, b.check_out_date, b.check_in_time, b.check_out_time
       FROM bookings b
       WHERE b.room_id = ? AND b.status NOT IN ('cancelled', 'checked_out') AND b.check_out_date >= CURDATE()
       UNION
       SELECT DISTINCT b.id, b.guest_name, b.check_in_date, b.check_out_date, b.check_in_time, b.check_out_time
       FROM booking_rooms br
       INNER JOIN bookings b ON br.booking_id = b.id
       WHERE br.room_id = ? AND b.status NOT IN ('cancelled', 'checked_out') AND b.check_out_date >= CURDATE()
       ORDER BY check_in_date ASC`,
      [roomId, roomId]
    );

    // Also include external bookings (only future/current)
    const extBookings = await query(
      `SELECT id, booking_id, summary as guest_name, check_in_date, check_out_date
       FROM external_bookings WHERE room_id = ? AND check_out_date >= CURDATE() ORDER BY check_in_date ASC`,
      [roomId]
    );

    // Tránh xuất trùng 2 VEVENT cho cùng một khoảng ngày: nếu block OTA đã được
    // "chuyển thành booking" (attach) và booking đó đang xuất ở trên thì bỏ qua block gốc.
    const internalIds = new Set(bookings.map(b => String(b.id)));
    const dedupedExt = extBookings.filter(e => !e.booking_id || !internalIds.has(String(e.booking_id)));

    const allBookings = [...bookings, ...dedupedExt];



    // Nếu phòng đang ở trạng thái "maintenance", tự động khoá toàn bộ lịch (2 năm) cho các OTA
    if (rooms[0].status === 'maintenance') {
      const todayStr = getVietnamToday();
      allBookings.push({
        id: `maintenance-${roomId}`,
        guest_name: '🔧 Phòng bảo trì — không nhận khách',
        check_in_date: todayStr,
        check_out_date: addDays(todayStr, 730),
      });
    }

    // Thêm các khối khóa ngày lễ Việt Nam (± N ngày) để chặn OTA
    const holidayBlocks = (await buildEnabledHolidayLocks()).map((r, idx) => ({
      id: `holiday-${roomId}-${idx}-${r.start}`,
      guest_name: `🔒 Khóa lễ: ${r.name}`,
      check_in_date: r.start,
      // DTEND trong iCal là exclusive nên +1 ngày để bao trọn ngày cuối
      check_out_date: addDays(r.end, 1),
    }));


    const ical = generateIcalFeed(rooms[0].room_number, [...allBookings, ...holidayBlocks], roomId);

    res.set({
      // Agoda tải feed bằng crawler đơn giản: dùng inline + cho phép mọi origin
      'Content-Type': 'text/calendar; charset=utf-8',
      'Content-Disposition': `inline; filename="room-${String(rooms[0].room_number).replace(/[^A-Za-z0-9-]/g, '')}.ics"`,
      'Cache-Control': 'no-cache, no-store, must-revalidate',
      'Access-Control-Allow-Origin': '*',
      'Cross-Origin-Resource-Policy': 'cross-origin',
      'X-Robots-Tag': 'noindex',
    });
    res.removeHeader('Content-Security-Policy');
    res.send(ical);
  } catch (error) {
    console.error('Export iCal error:', error);
    res.status(500).send('Error generating calendar');
  }
}

// ============ iCal Sources CRUD ============

async function getSources(req, res) {
  try {
    await ensureSyncStatusColumns();
    const { roomId } = req.query;
    let sql = `SELECT s.*, r.room_number FROM ical_sources s
               LEFT JOIN rooms r ON s.room_id = r.id`;
    const params = [];

    if (roomId) {
      sql += ' WHERE s.room_id = ?';
      params.push(roomId);
    }
    sql += ' ORDER BY r.room_number ASC, s.source_name ASC';

    const sources = await query(sql, params);
    res.json(sources);
  } catch (error) {
    console.error('Get iCal sources error:', error);
    res.status(500).json({ error: 'Lỗi lấy danh sách nguồn iCal' });
  }
}

async function createSource(req, res) {
  try {
    const { roomId, sourceName, icalUrl, forceCreateBooking } = req.body;
    const id = uuidv4();
    const force = forceCreateBooking ? 1 : 0;

    await query(
      'INSERT INTO ical_sources (id, room_id, source_name, ical_url, force_create_booking) VALUES (?, ?, ?, ?, ?)',
      [id, roomId, sourceName, icalUrl, force]
    );

    res.status(201).json({ id, room_id: roomId, source_name: sourceName, ical_url: icalUrl, force_create_booking: force });
  } catch (error) {
    console.error('Create iCal source error:', error);
    res.status(500).json({ error: 'Lỗi tạo nguồn iCal' });
  }
}

async function updateSource(req, res) {
  try {
    const { id } = req.params;
    const { sourceName, icalUrl, forceCreateBooking } = req.body;

    const existing = await query('SELECT id FROM ical_sources WHERE id = ?', [id]);
    if (existing.length === 0) return res.status(404).json({ error: 'Không tìm thấy nguồn iCal' });

    const fields = [];
    const params = [];
    if (typeof sourceName === 'string' && sourceName.trim()) { fields.push('source_name = ?'); params.push(sourceName.trim()); }
    if (typeof icalUrl === 'string' && icalUrl.trim()) { fields.push('ical_url = ?'); params.push(icalUrl.trim()); }
    if (typeof forceCreateBooking === 'boolean') { fields.push('force_create_booking = ?'); params.push(forceCreateBooking ? 1 : 0); }
    if (fields.length === 0) return res.status(400).json({ error: 'Không có trường nào để cập nhật' });

    // Khi đổi URL → xoá cờ lỗi cũ để trạng thái reset, người dùng sync lại sẽ thấy kết quả mới.
    if (typeof icalUrl === 'string' && icalUrl.trim()) {
      await ensureSyncStatusColumns();
      fields.push('last_error = NULL', 'last_error_at = NULL');
    }

    params.push(id);
    await query(`UPDATE ical_sources SET ${fields.join(', ')} WHERE id = ?`, params);

    const rows = await query(
      `SELECT s.*, r.room_number FROM ical_sources s LEFT JOIN rooms r ON s.room_id = r.id WHERE s.id = ?`,
      [id]
    );
    res.json(rows[0]);
  } catch (error) {
    console.error('Update iCal source error:', error);
    res.status(500).json({ error: 'Lỗi cập nhật nguồn iCal' });
  }
}

async function deleteSource(req, res) {
  try {
    const { id } = req.params;

    // Cancel linked bookings
    const extBookings = await query('SELECT booking_id FROM external_bookings WHERE ical_source_id = ? AND booking_id IS NOT NULL', [id]);
    for (const eb of extBookings) {
      await query("UPDATE bookings SET status = 'cancelled' WHERE id = ?", [eb.booking_id]);
    }

    await query('DELETE FROM external_bookings WHERE ical_source_id = ?', [id]);
    const result = await query('DELETE FROM ical_sources WHERE id = ?', [id]);

    if (result.affectedRows === 0) {
      return res.status(404).json({ error: 'Không tìm thấy nguồn iCal' });
    }

    res.json({ message: 'Xóa thành công' });
  } catch (error) {
    console.error('Delete iCal source error:', error);
    res.status(500).json({ error: 'Lỗi xóa nguồn iCal' });
  }
}

// ============ Core sync logic (shared by syncAll and syncOne) ============

// Đảm bảo cột lưu trạng thái lỗi tồn tại (idempotent, chạy 1 lần / process).
let _syncCols = null;
async function ensureSyncStatusColumns() {
  if (_syncCols) return _syncCols;
  _syncCols = (async () => {
    for (const stmt of [
      "ALTER TABLE ical_sources ADD COLUMN last_error TEXT NULL",
      "ALTER TABLE ical_sources ADD COLUMN last_error_at DATETIME NULL",
    ]) {
      try { await query(stmt); }
      catch (e) {
        // MySQL: ER_DUP_FIELDNAME khi cột đã tồn tại → bỏ qua.
        if (e && (e.code === 'ER_DUP_FIELDNAME' || /Duplicate column/i.test(e.message || ''))) continue;
        console.warn('[iCal migrate]', stmt, '→', e.message);
      }
    }
  })();
  return _syncCols;
}

// Bảng ghi nhớ các event OTA đã bị xóa tay — để lần sync sau KHÔNG tạo lại.
let _ignoreTable = null;
async function ensureIgnoredUidTable() {
  if (_ignoreTable) return _ignoreTable;
  _ignoreTable = (async () => {
    try {
      await query(`CREATE TABLE IF NOT EXISTS ical_ignored_uids (
        id CHAR(36) NOT NULL PRIMARY KEY,
        room_id CHAR(36) NOT NULL,
        ical_uid VARCHAR(500) NOT NULL,
        until_date DATE NULL,
        created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
        UNIQUE KEY uq_ignored_uid_room (ical_uid, room_id)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`);
    } catch (e) {
      console.warn('[iCal migrate] ical_ignored_uids →', e.message);
    }
  })();
  return _ignoreTable;
}

async function ignoreIcalUid(roomId, icalUid, untilDate) {
  if (!roomId || !icalUid) return;
  await ensureIgnoredUidTable();
  try {
    await query(
      'INSERT IGNORE INTO ical_ignored_uids (id, room_id, ical_uid, until_date) VALUES (?, ?, ?, ?)',
      [uuidv4(), roomId, icalUid, untilDate || null]
    );
  } catch (e) {
    console.warn('[iCal] ignoreIcalUid:', e.message);
  }
}

async function getIgnoredUids(roomId) {
  await ensureIgnoredUidTable();
  try {
    // Dọn các bản ghi đã qua ngày để bảng không phình ra.
    await query('DELETE FROM ical_ignored_uids WHERE until_date IS NOT NULL AND until_date < CURDATE()');
    const rows = await query('SELECT ical_uid FROM ical_ignored_uids WHERE room_id = ?', [roomId]);
    return new Set(rows.map((r) => r.ical_uid));
  } catch (e) {
    console.warn('[iCal] getIgnoredUids:', e.message);
    return new Set();
  }
}

// Xóa hoàn toàn 1 booking cùng mọi dữ liệu liên quan (dùng cho cả booking OTA).
async function purgeBookingCascade(bookingId) {
  if (!bookingId) return;
  const children = [
    'DELETE FROM booking_rooms WHERE booking_id = ?',
    'DELETE FROM motorbike_rentals WHERE booking_id = ?',
    'DELETE FROM booking_surcharges WHERE booking_id = ?',
    'DELETE FROM surcharges WHERE booking_id = ?',
    'DELETE FROM housekeeping_tasks WHERE booking_id = ?',
  ];
  for (const sql of children) {
    try { await query(sql, [bookingId]); }
    catch (e) {
      // Bảng không tồn tại trong bản cài này → bỏ qua, không chặn việc xóa.
      if (e && (e.code === 'ER_NO_SUCH_TABLE' || e.code === 'ER_BAD_FIELD_ERROR')) continue;
      console.warn('[purgeBooking]', sql, '→', e.message);
    }
  }
  try { await query('UPDATE external_bookings SET booking_id = NULL WHERE booking_id = ?', [bookingId]); }
  catch (e) { console.warn('[purgeBooking] unlink external →', e.message); }
  await query('DELETE FROM bookings WHERE id = ?', [bookingId]);
}

// DELETE /api/ical/external-bookings/:id — xóa hẳn block OTA (và booking liên kết),
// đồng thời ghi nhớ UID để sync sau không kéo về lại.
async function deleteExternalBooking(req, res) {
  try {
    const { id } = req.params;
    const rows = await query('SELECT * FROM external_bookings WHERE id = ?', [id]);
    if (rows.length === 0) return res.status(404).json({ error: 'Không tìm thấy booking OTA' });
    const ext = rows[0];

    await ignoreIcalUid(ext.room_id, ext.ical_uid, ext.check_out_date);
    if (ext.booking_id) await purgeBookingCascade(ext.booking_id);
    await query('DELETE FROM external_bookings WHERE id = ?', [id]);

    triggerCalendarBackup();
    res.json({ message: 'Đã xóa booking OTA' });
  } catch (error) {
    console.error('Delete external booking error:', error);
    res.status(500).json({ error: 'Lỗi xóa booking OTA' });
  }
}


async function recordSyncError(sourceId, err) {
  try {
    await ensureSyncStatusColumns();
    const msg = (err && (err.message || String(err))).slice(0, 500);
    await query(
      'UPDATE ical_sources SET last_error = ?, last_error_at = NOW() WHERE id = ?',
      [msg, sourceId]
    );
  } catch (e) {
    console.warn('[iCal] recordSyncError failed:', e.message);
  }
}

async function fetchIcalText(rawUrl) {
  // webcal:// là scheme của lịch — đổi sang https để fetch được
  const url = String(rawUrl || '').trim().replace(/^webcal:\/\//i, 'https://');
  if (!/^https?:\/\//i.test(url)) {
    throw new Error('Link iCal không hợp lệ (phải bắt đầu bằng http/https)');
  }

  let response;
  try {
    response = await fetch(url, {
      redirect: 'follow',
      headers: {
        // Một số OTA (Agoda, Ctrip) chặn user-agent lạ
        'User-Agent': 'Mozilla/5.0 (compatible; ThanhNhaHouse-iCal/1.0)',
        'Accept': 'text/calendar, text/plain, */*',
        'Accept-Encoding': 'gzip, deflate',
      },
      signal: AbortSignal.timeout(30000),
    });
  } catch (err) {
    if (err && (err.name === 'TimeoutError' || err.name === 'AbortError')) {
      throw new Error('Hết thời gian chờ khi tải lịch từ OTA (30s)');
    }
    throw new Error(`Không kết nối được tới OTA: ${err.message}`);
  }

  if (!response.ok) {
    const hint = response.status === 401 || response.status === 403
      ? ' — link có thể đã hết hạn, hãy lấy link iCal mới từ OTA'
      : response.status === 404 ? ' — link không tồn tại' : '';
    throw new Error(`HTTP ${response.status}${hint}`);
  }

  const text = await response.text();
  if (!/BEGIN:VCALENDAR/i.test(text)) {
    throw new Error('Nội dung tải về không phải lịch iCal (có thể link sai hoặc cần đăng nhập)');
  }
  return text;
}

async function syncSource(source) {
  const icalText = await fetchIcalText(source.ical_url);
  const events = parseIcalEvents(icalText);

  const today = getVietnamToday();

  // Generic summaries that are NOT real guest names
  const genericSummaries = ['reserved', 'not available', 'closed', 'blocked', 'airbnb', 'booking.com', 'agoda', 'ctrip', 'trip.com', 'expedia', 'traveloka', 'đã đặt', 'unavailable', 'busy', 'không trống'];

  // Keywords indicating a calendar BLOCK (Booking.com "CLOSED - Not available",
  // Airbnb "Not available", etc.). We still create an internal booking for these
  // so the block propagates to the other OTAs via our export feed —
  // just labelled with 🔒 to make it clear it's a lock, not a real guest.
  const blockKeywords = ['not available', 'unavailable', 'closed', 'blocked'];

  function isBlockEvent(summary) {
    const norm = (summary || '').toLowerCase().trim();
    if (!norm) return false;
    return blockKeywords.some((k) => norm.includes(k));
  }

  // Resolve guest name for the internal booking (chỉ dùng khi tạo booking thật)
  function resolveGuestName(summary) {
    if (!summary) return source.source_name;
    const norm = summary.toLowerCase().trim();
    if (genericSummaries.some((g) => norm.includes(g))) return source.source_name;
    return summary;
  }

  // Block events (CLOSED - Not available, Blocked, ...) CHỈ lưu vào external_bookings
  // để chặn OTA khác qua feed export — KHÔNG tạo record trong bảng `bookings`
  // (tránh làm nhiễu danh sách booking / báo cáo doanh thu). Nhân viên có thể bấm
  // "Chỉnh sửa / Thêm thông tin khách" (attachBookingToExternal) khi khách check-in
  // để chuyển block thành booking thật với đầy đủ tên/SĐT/giá.
  function shouldCreateBooking(summary) {
    return !isBlockEvent(summary);
  }

  // Xác định xem booking đã được nhân viên chỉnh tay chưa — nếu rồi thì tuyệt đối
  // KHÔNG cancel/ghi đè khi feed OTA thay đổi. Heuristic: có manual_edited=1, hoặc
  // giá/tổng tiền > 0, hoặc tên khách khác các nhãn mặc định OTA.
  async function isManuallyAttached(bookingId) {
    if (!bookingId) return false;
    const rows = await query(
      'SELECT guest_name, guest_phone, manual_edited, room_price, total_amount, deposit FROM bookings WHERE id = ?',
      [bookingId]
    );
    if (rows.length === 0) return false;
    const b = rows[0];
    if (Number(b.manual_edited) === 1) return true;
    if (Number(b.room_price) > 0 || Number(b.total_amount) > 0 || Number(b.deposit) > 0) return true;
    if (b.guest_phone && b.guest_phone !== 'OTA') return true;
    const name = (b.guest_name || '').toString();
    if (name && !name.startsWith('🔒') && name !== source.source_name && !['Booking.com','Airbnb','Agoda','Ctrip','Trip.com','Expedia','Traveloka'].includes(name)) return true;
    return false;
  }

  // Collect valid UIDs from the feed
  const feedUids = new Set();
  const ignoredUids = await getIgnoredUids(source.room_id);
  let imported = 0;

  for (const event of events) {
    if (event.checkOut < today) continue;
    // Event đã bị người dùng xóa tay → không kéo về lại.
    if (ignoredUids.has(event.uid)) continue;
    feedUids.add(event.uid);
    const canCreateBooking = shouldCreateBooking(event.summary);


    // Check if this external booking already exists
    const existing = await query(
      'SELECT id, booking_id, check_in_date, check_out_date, summary FROM external_bookings WHERE ical_uid = ? AND room_id = ?',
      [event.uid, source.room_id]
    );

    if (existing.length > 0) {
      const existingExt = existing[0];

      // Update dates/summary
      await query(
        `UPDATE external_bookings SET summary = ?, check_in_date = ?, check_out_date = ?, source_name = ?, ical_source_id = ?, updated_at = NOW() WHERE id = ?`,
        [event.summary || null, event.checkIn, event.checkOut, source.source_name, source.id, existingExt.id]
      );

      // Nếu event là BLOCK (CLOSED - Not available, ...):
      //  - Nếu chưa có booking liên kết → giữ nguyên (chỉ block qua external_bookings)
      //  - Nếu ĐÃ có booking do nhân viên attach/chỉnh sửa tay → GIỮ NGUYÊN booking đó
      //    (không cancel, không unlink) để bảo toàn thông tin khách đã nhập.
      //  - Nếu booking liên kết là loại auto-created cũ (chưa ai đụng) → cancel và unlink.
      if (!canCreateBooking) {
        if (existingExt.booking_id) {
          const manual = await isManuallyAttached(existingExt.booking_id);
          if (manual) {
            // Chỉ đồng bộ lại ngày, giữ toàn bộ thông tin khác.
            await query(
              `UPDATE bookings SET check_in_date = ?, check_out_date = ?, manual_edited = 1, updated_at = NOW()
               WHERE id = ? AND status != 'cancelled'`,
              [event.checkIn, event.checkOut, existingExt.booking_id]
            );
          } else {
            await query("UPDATE bookings SET status = 'cancelled' WHERE id = ?", [existingExt.booking_id]);
            await query('UPDATE external_bookings SET booking_id = NULL WHERE id = ?', [existingExt.id]);
          }
        }
      } else if (!existingExt.booking_id) {
        // Event có tên khách rõ ràng (Airbnb/Agoda) mà chưa có booking → tạo mới.
        const bookingId = uuidv4();
        await query(
          `INSERT INTO bookings (id, room_id, guest_name, guest_phone, check_in_date, check_out_date, check_in_time, check_out_time, status, room_price, deposit, total_amount, notes)
           VALUES (?, ?, ?, ?, ?, ?, '14:00', '12:00', 'pending', 0, 0, 0, ?)`,
          [bookingId, source.room_id, resolveGuestName(event.summary), event.phoneLast4 || 'OTA', event.checkIn, event.checkOut, `[OTA] ${source.source_name}`]
        );
        await query('UPDATE external_bookings SET booking_id = ? WHERE id = ?', [bookingId, existingExt.id]);
      } else {
        // Booking đã tồn tại — bảo vệ thông tin nhân viên đã sửa. Chỉ đồng bộ lại ngày.
        const linked = await query(
          "SELECT guest_name, guest_phone, manual_edited FROM bookings WHERE id = ? AND status != 'cancelled'",
          [existingExt.booking_id]
        );
        if (linked.length > 0) {
          const cur = linked[0];
          const defaultName = resolveGuestName(event.summary);
          const looksEdited =
            Number(cur.manual_edited) === 1 ||
            (cur.guest_name && cur.guest_name !== defaultName && cur.guest_name !== source.source_name) ||
            (cur.guest_phone && cur.guest_phone !== 'OTA' && cur.guest_phone !== (event.phoneLast4 || 'OTA'));

          if (looksEdited) {
            await query(
              `UPDATE bookings SET check_in_date = ?, check_out_date = ?, manual_edited = 1, updated_at = NOW()
               WHERE id = ? AND status != 'cancelled'`,
              [event.checkIn, event.checkOut, existingExt.booking_id]
            );
          } else {
            await query(
              `UPDATE bookings SET check_in_date = ?, check_out_date = ?, guest_name = ?, guest_phone = ?, updated_at = NOW()
               WHERE id = ? AND status != 'cancelled'`,
              [event.checkIn, event.checkOut, defaultName, event.phoneLast4 || 'OTA', existingExt.booking_id]
            );
          }
        }
      }
    } else {
      // Event mới hoàn toàn: luôn lưu external_booking để chặn phòng.
      const extId = uuidv4();
      let bookingId = null;

      // Chỉ tạo booking nội bộ cho event có khách thật (không phải CLOSED/block).
      if (canCreateBooking) {
        bookingId = uuidv4();
        await query(
          `INSERT INTO bookings (id, room_id, guest_name, guest_phone, check_in_date, check_out_date, check_in_time, check_out_time, status, room_price, deposit, total_amount, notes)
           VALUES (?, ?, ?, ?, ?, ?, '14:00', '12:00', 'pending', 0, 0, 0, ?)`,
          [bookingId, source.room_id, resolveGuestName(event.summary), event.phoneLast4 || 'OTA', event.checkIn, event.checkOut, `[OTA] ${source.source_name}`]
        );
      }

      await query(
        `INSERT INTO external_bookings (id, room_id, ical_source_id, ical_uid, summary, check_in_date, check_out_date, source_name, booking_id)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [extId, source.room_id, source.id, event.uid, event.summary || null, event.checkIn, event.checkOut, source.source_name, bookingId]
      );
    }
    imported++;
  }

  // Dọn dẹp external_bookings không còn trong feed. Nếu booking liên kết đã được
  // nhân viên chỉnh sửa tay → GIỮ LẠI booking (chỉ unlink và xoá external), tránh
  // mất dữ liệu khách khi OTA đột ngột remove event.
  const allExisting = await query('SELECT id, ical_uid, booking_id FROM external_bookings WHERE ical_source_id = ?', [source.id]);
  for (const eb of allExisting) {
    if (!feedUids.has(eb.ical_uid)) {
      if (eb.booking_id) {
        const manual = await isManuallyAttached(eb.booking_id);
        if (!manual) {
          await query("UPDATE bookings SET status = 'cancelled' WHERE id = ?", [eb.booking_id]);
        }
      }
      await query('DELETE FROM external_bookings WHERE id = ?', [eb.id]);
    }
  }

  // Update last synced + clear last error (nếu có).
  await ensureSyncStatusColumns();
  await query(
    'UPDATE ical_sources SET last_synced_at = NOW(), last_error = NULL, last_error_at = NULL WHERE id = ?',
    [source.id]
  );

  return { imported, totalEvents: events.length };
}

// ============ Sync: Fetch and import iCal feeds ============

async function cleanupLegacyBlockBookings() {
  // Xoá các booking "🔒 Block ..." được tạo tự động ở phiên bản cũ mà không ai chỉnh sửa.
  // Không đụng vào những cái nhân viên đã đính kèm thông tin thật (manual_edited=1
  // hoặc có giá/tổng tiền > 0). Chạy idempotent trước mỗi lần syncAll.
  try {
    const rows = await query(
      `SELECT id FROM bookings
       WHERE guest_name LIKE '🔒 Block %'
         AND (manual_edited IS NULL OR manual_edited = 0)
         AND (room_price IS NULL OR room_price = 0)
         AND (total_amount IS NULL OR total_amount = 0)
         AND (deposit IS NULL OR deposit = 0)
         AND status != 'cancelled'`
    );
    if (rows.length === 0) return 0;
    const ids = rows.map(r => r.id);
    // Unlink external_bookings trước để tránh mất block trên OTA khác
    await query(
      `UPDATE external_bookings SET booking_id = NULL WHERE booking_id IN (${ids.map(() => '?').join(',')})`,
      ids
    );
    await query(
      `UPDATE bookings SET status = 'cancelled', updated_at = NOW()
       WHERE id IN (${ids.map(() => '?').join(',')})`,
      ids
    );
    console.log(`[iCal cleanup] cancelled ${ids.length} legacy 🔒 Block bookings`);
    return ids.length;
  } catch (err) {
    console.warn('[iCal cleanup] failed:', err.message);
    return 0;
  }
}

// Đồng bộ 1 nguồn với tự thử lại khi lỗi (mạng OTA hay chập chờn).
async function syncSourceWithRetry(source, attempts = 3, delayMs = 20000) {
  let lastErr;
  for (let i = 1; i <= attempts; i++) {
    try {
      return await syncSource(source);
    } catch (err) {
      lastErr = err;
      console.warn(`[iCal] ${source.source_name}: lỗi lần ${i}/${attempts} — ${err.message}`);
      if (i < attempts) await new Promise((r) => setTimeout(r, delayMs * i));
    }
  }
  throw lastErr;
}

let backgroundSyncRunning = false;
let lastBackgroundSync = null;

// Chạy nền: không chặn request, lỗi thì tự thử lại
async function runSyncAllInBackground() {
  if (backgroundSyncRunning) return;
  backgroundSyncRunning = true;
  const startedAt = new Date();
  try {
    await ensureSyncStatusColumns();
    await cleanupLegacyBlockBookings();
    const sources = await query('SELECT * FROM ical_sources');
    let ok = 0;
    let failed = 0;
    for (const source of sources) {
      try {
        await syncSourceWithRetry(source);
        ok += 1;
      } catch (err) {
        failed += 1;
        await recordSyncError(source.id, err).catch(() => {});
      }
    }
    lastBackgroundSync = { startedAt, finishedAt: new Date(), total: sources.length, ok, failed };
    console.log(`[iCal] Đồng bộ nền xong: ${ok} thành công, ${failed} lỗi`);
    triggerCalendarBackup();
  } catch (error) {
    console.error('Sync iCal error:', error);
  } finally {
    backgroundSyncRunning = false;
  }
}

async function syncAll(req, res) {
  // Trả lời ngay để giao diện không phải chờ các nguồn OTA chậm
  runSyncAllInBackground();
  res.status(202).json({
    started: true,
    running: backgroundSyncRunning,
    message: 'Đang đồng bộ nền, nếu nguồn nào lỗi hệ thống sẽ tự thử lại',
    lastRun: lastBackgroundSync,
  });
}

// Sync a single source
async function syncOne(req, res) {
  try {
    await ensureSyncStatusColumns();
    const { id } = req.params;
    const sources = await query('SELECT * FROM ical_sources WHERE id = ?', [id]);
    if (sources.length === 0) {
      return res.status(404).json({ error: 'Không tìm thấy nguồn iCal' });
    }

    try {
      const result = await syncSource(sources[0]);
      res.json({ success: true, ...result });
      triggerCalendarBackup();
    } catch (err) {
      await recordSyncError(sources[0].id, err);
      throw err;
    }
  } catch (error) {
    console.error('Sync single iCal error:', error);
    res.status(500).json({ error: error.message || 'Lỗi đồng bộ iCal' });
  }
}



// Get external bookings
async function getExternalBookings(req, res) {
  try {
    const { roomId } = req.query;
    let sql = `SELECT eb.*, r.room_number FROM external_bookings eb
               LEFT JOIN rooms r ON eb.room_id = r.id`;
    const params = [];

    if (roomId) {
      sql += ' WHERE eb.room_id = ?';
      params.push(roomId);
    }
    sql += ' ORDER BY eb.check_in_date ASC';

    const bookings = await query(sql, params);
    res.json(bookings);
  } catch (error) {
    console.error('Get external bookings error:', error);
    res.status(500).json({ error: 'Lỗi lấy booking ngoài' });
  }
}

// Attach (or create) an internal booking to an external OTA block so staff can
// edit guest info, price, notes, etc. Returns { bookingId } to redirect UI.
async function attachBookingToExternal(req, res) {
  try {
    const { id } = req.params;
    const rows = await query(
      `SELECT eb.*, r.room_number FROM external_bookings eb
       LEFT JOIN rooms r ON eb.room_id = r.id WHERE eb.id = ?`,
      [id]
    );
    if (rows.length === 0) return res.status(404).json({ error: 'Không tìm thấy block OTA' });
    const ext = rows[0];

    if (ext.booking_id) {
      // Ensure the linked booking still exists (and isn't cancelled by past sync)
      const existing = await query('SELECT id, status FROM bookings WHERE id = ?', [ext.booking_id]);
      if (existing.length > 0) {
        if (existing[0].status === 'cancelled') {
          await query("UPDATE bookings SET status = 'pending', updated_at = NOW() WHERE id = ?", [ext.booking_id]);
        }
        return res.json({ bookingId: ext.booking_id });
      }
    }

    // Derive guest name from summary
    const summary = (ext.summary || '').trim();
    let guestName = summary || `Khách ${ext.source_name || 'OTA'}`;
    // Strip common OTA noise
    guestName = guestName.replace(/^(CLOSED|Not available|Reserved|Blocked)\s*-?\s*/i, '').trim();
    if (!guestName) guestName = `Khách ${ext.source_name || 'OTA'}`;

    const bookingId = uuidv4();
    await query(
      `INSERT INTO bookings (id, room_id, guest_name, guest_phone, check_in_date, check_out_date,
        check_in_time, check_out_time, status, room_price, deposit, total_amount, notes, room_locked)
       VALUES (?, ?, ?, ?, ?, ?, '14:00', '12:00', 'pending', 0, 0, 0, ?, 1)`,
      [bookingId, ext.room_id, guestName, 'OTA', ext.check_in_date, ext.check_out_date,
       `[OTA] ${ext.source_name || 'OTA'} - Block đã chuyển thành booking để chỉnh sửa`]
    );
    await query('UPDATE external_bookings SET booking_id = ? WHERE id = ?', [bookingId, ext.id]);

    res.json({ bookingId });
  } catch (error) {
    console.error('Attach booking to external error:', error);
    res.status(500).json({ error: 'Lỗi chuyển block OTA thành booking' });
  }
}

// ============ Diagnostics: kiểm tra 1 link iCal ============
// Trả về nguyên trạng những gì đọc được từ feed để biết vì sao booking không về app.
async function previewSource(req, res) {
  try {
    const { id } = req.params;
    let url = (req.body && req.body.icalUrl) || null;
    let sourceName = 'Kiểm tra link';
    if (id) {
      const rows = await query('SELECT * FROM ical_sources WHERE id = ?', [id]);
      if (rows.length === 0) return res.status(404).json({ error: 'Không tìm thấy nguồn iCal' });
      url = rows[0].ical_url;
      sourceName = rows[0].source_name;
    }
    if (!url) return res.status(400).json({ error: 'Thiếu link iCal' });

    const text = await fetchIcalText(url);
    const events = parseIcalEvents(text);
    const today = getVietnamToday();
    const blockKeywords = ['not available', 'unavailable', 'closed', 'blocked'];

    const items = events.map((e) => {
      const summary = e.summary || '';
      const isBlock = blockKeywords.some((k) => summary.toLowerCase().includes(k));
      const isPast = e.checkOut < today;
      return {
        uid: e.uid || null,
        summary: summary || null,
        checkIn: e.checkIn,
        checkOut: e.checkOut,
        type: isBlock ? 'block' : 'booking',
        skipped: isPast,
        skipReason: isPast ? 'Đã qua (check-out trước hôm nay)' : null,
      };
    }).sort((a, b) => String(a.checkIn).localeCompare(String(b.checkIn)));

    res.json({
      sourceName,
      today,
      bytes: text.length,
      totalEvents: events.length,
      usableEvents: items.filter((i) => !i.skipped).length,
      pastEvents: items.filter((i) => i.skipped).length,
      blockEvents: items.filter((i) => i.type === 'block' && !i.skipped).length,
      guestEvents: items.filter((i) => i.type === 'booking' && !i.skipped).length,
      events: items,
    });
  } catch (error) {
    res.status(400).json({ error: error.message || 'Không kiểm tra được link iCal' });
  }
}

module.exports = {
  exportRoomCalendar,
  getExportToken,
  getSources,
  createSource,
  updateSource,
  deleteSource,
  syncAll,
  syncOne,
  previewSource,
  syncSource,
  syncSourceWithRetry,
  recordSyncError,
  ensureSyncStatusColumns,
  getExternalBookings,
  getHolidayLocks,
  buildHolidayLocks,
  buildEnabledHolidayLocks,
  buildHolidayLockCandidates,
  setHolidayLock,
  attachBookingToExternal,
  deleteExternalBooking,
  purgeBookingCascade,
  ignoreIcalUid,
};
