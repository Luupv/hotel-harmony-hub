const { query } = require('../config/database');

async function ensureSettingsTable() {
  await query(`CREATE TABLE IF NOT EXISTS app_settings (
    setting_key VARCHAR(64) PRIMARY KEY,
    setting_value TEXT,
    updated_at DATETIME DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`);
}

async function getSetting(key) {
  await ensureSettingsTable();
  const rows = await query('SELECT setting_value FROM app_settings WHERE setting_key = ?', [key]);
  return rows[0]?.setting_value || '';
}

async function setSetting(key, value) {
  await ensureSettingsTable();
  await query(
    `INSERT INTO app_settings (setting_key, setting_value) VALUES (?, ?)
     ON DUPLICATE KEY UPDATE setting_value = VALUES(setting_value)`,
    [key, value ?? '']
  );
}

async function getWebhookSettings(req, res) {
  try {
    const url = await getSetting('sheet_webhook_url');
    const secret = await getSetting('sheet_webhook_secret');
    res.json({ url, secret });
  } catch (err) {
    console.error('getWebhookSettings error:', err);
    res.status(500).json({ error: 'Không thể tải cấu hình webhook' });
  }
}

async function updateWebhookSettings(req, res) {
  try {
    const { url, secret } = req.body || {};
    if (url && !/^https:\/\/script\.google\.com\//i.test(url)) {
      return res.status(400).json({ error: 'URL phải là link Apps Script (bắt đầu bằng https://script.google.com/)' });
    }
    await setSetting('sheet_webhook_url', url || '');
    await setSetting('sheet_webhook_secret', secret || '');
    res.json({ success: true });
  } catch (err) {
    console.error('updateWebhookSettings error:', err);
    res.status(500).json({ error: 'Không thể lưu cấu hình webhook' });
  }
}

function txt(v) { return v === null || v === undefined ? '' : String(v); }

function fmtDate(v) {
  if (!v) return '';
  const s = String(v).slice(0, 10);
  const [y, m, d] = s.split('-');
  if (!y || !m || !d) return s;
  return `${d}/${m}/${y}`;
}

function fmtMoney(v) {
  const n = Number(v);
  if (!v || Number.isNaN(n) || n === 0) return '';
  return new Intl.NumberFormat('vi-VN').format(Math.round(n)) + ' đ';
}

function nightsBetween(ci, co) {
  if (!ci || !co) return '';
  const a = new Date(String(ci).slice(0, 10));
  const b = new Date(String(co).slice(0, 10));
  const diff = Math.round((b - a) / 86400000);
  return diff > 0 ? diff : '';
}

const STATUS_LABEL = {
  pending: 'Chờ nhận phòng',
  checked_in: 'Đang ở',
  checked_out: 'Đã trả phòng',
  cancelled: 'Đã hủy',
  external: 'OTA (đã chặn)',
};

function extractOtaSource(notes) {
  if (!notes) return '';
  const m = String(notes).match(/\[OTA\]\s*([^\n\r|]+)/i);
  return m ? m[1].trim() : '';
}

async function buildRows() {
  const header = [
    'Ngày nhận', 'Ngày trả', 'Số đêm', 'Phòng', 'Loại phòng',
    'Khách', 'SĐT', 'Nguồn', 'Trạng thái',
    'Giá phòng', 'Cọc', 'Tổng tiền', 'Ghi chú', 'Loại', 'Mã booking',
  ];
  const main = await query(
    `SELECT b.id, b.room_id, r.room_number, rt.name AS room_type, b.guest_name, b.guest_phone,
             b.check_in_date, b.check_out_date, b.check_in_time, b.check_out_time,
             b.status, b.room_price, b.deposit,
            b.total_amount, b.notes, 'main' AS booking_type
     FROM bookings b
     LEFT JOIN rooms r ON b.room_id = r.id
     LEFT JOIN room_types rt ON r.room_type_id = rt.id
     WHERE b.check_out_date >= (CURDATE() - INTERVAL 3 DAY) AND b.status != 'cancelled'
     ORDER BY b.check_in_date ASC`
  );
  const additional = await query(
    `SELECT b.id, br.room_id, r.room_number, rt.name AS room_type, b.guest_name, b.guest_phone,
             b.check_in_date, b.check_out_date, b.check_in_time, b.check_out_time,
             b.status, b.room_price, b.deposit,
            b.total_amount, b.notes, 'additional' AS booking_type
     FROM booking_rooms br
     INNER JOIN bookings b ON br.booking_id = b.id
     LEFT JOIN rooms r ON br.room_id = r.id
     LEFT JOIN room_types rt ON r.room_type_id = rt.id
     WHERE b.check_out_date >= (CURDATE() - INTERVAL 3 DAY) AND b.status != 'cancelled'
     ORDER BY b.check_in_date ASC`
  );
  let external = [];
  try {
    external = await query(
      `SELECT ext.id, r.room_number, rt.name AS room_type, ext.summary AS guest_name,
              ext.check_in_date, ext.check_out_date, ext.source_name AS notes,
              ext.source_name
       FROM external_bookings ext
       LEFT JOIN rooms r ON ext.room_id = r.id
       LEFT JOIN room_types rt ON r.room_type_id = rt.id
       WHERE ext.check_out_date >= (CURDATE() - INTERVAL 3 DAY)
       ORDER BY ext.check_in_date ASC`
    );
  } catch (_) { /* table may not exist yet */ }

  const allRows = [];
  for (const b of [...main, ...additional]) {
    const source = extractOtaSource(b.notes) || 'Trực tiếp';
    const typeLabel = b.booking_type === 'additional' ? 'Phòng phụ' : 'Phòng chính';
    allRows.push({
      _sort: String(b.check_in_date).slice(0, 10),
      row: [
        fmtDate(b.check_in_date), fmtDate(b.check_out_date), nightsBetween(b.check_in_date, b.check_out_date),
        txt(b.room_number), txt(b.room_type), txt(b.guest_name), txt(b.guest_phone),
        source, STATUS_LABEL[b.status] || txt(b.status),
        fmtMoney(b.room_price), fmtMoney(b.deposit), fmtMoney(b.total_amount),
        txt(b.notes), typeLabel, txt(b.id),
      ],
    });
  }
  for (const e of external) {
    allRows.push({
      _sort: String(e.check_in_date).slice(0, 10),
      row: [
        fmtDate(e.check_in_date), fmtDate(e.check_out_date), nightsBetween(e.check_in_date, e.check_out_date),
        txt(e.room_number), txt(e.room_type), txt(e.guest_name) || 'Khách OTA', '',
        txt(e.source_name) || 'OTA', STATUS_LABEL.external,
        '', '', '', txt(e.notes), 'OTA đồng bộ', txt(e.id),
      ],
    });
  }
  allRows.sort((a, b) => a._sort.localeCompare(b._sort));
  return { table: [header, ...allRows.map(r => r.row)], main, additional, external };
}

async function buildMotorbikeRentals() {
  const header = ['Ngày thuê', 'Ngày trả', 'Số ngày', 'Xe', 'Biển số', 'Khách', 'SĐT', 'Giá/ngày', 'Tổng tiền', 'Booking'];
  let rentals = [];
  try {
    rentals = await query(
      `SELECT bm.id, bm.start_date, bm.end_date, bm.total_amount, bm.price_per_day,
              m.name AS motorbike_name, m.license_plate,
              b.guest_name, b.guest_phone, b.id AS booking_id, b.status AS booking_status
       FROM booking_motorbikes bm
       LEFT JOIN motorbikes m ON bm.motorbike_id = m.id
       LEFT JOIN bookings b ON bm.booking_id = b.id
       WHERE bm.end_date >= (CURDATE() - INTERVAL 3 DAY)
         AND (b.status IS NULL OR b.status != 'cancelled')
       ORDER BY bm.start_date ASC`
    );
  } catch (_) { /* schema may differ */ }
  const rows = rentals.map(r => {
    const d1 = new Date(String(r.start_date).slice(0, 10));
    const d2 = new Date(String(r.end_date).slice(0, 10));
    const days = Math.max(1, Math.round((d2 - d1) / 86400000));
    return [
      fmtDate(r.start_date), fmtDate(r.end_date), days,
      txt(r.motorbike_name), txt(r.license_plate),
      txt(r.guest_name), txt(r.guest_phone),
      fmtMoney(r.price_per_day), fmtMoney(r.total_amount), txt(r.booking_id),
    ];
  });
  return { table: [header, ...rows], rentals };
}

async function buildRoomTabs(main, additional, external) {
  const rooms = await query(
    `SELECT r.id, r.room_number, rt.name AS room_type
     FROM rooms r LEFT JOIN room_types rt ON r.room_type_id = rt.id
     ORDER BY r.room_number ASC`
  );
  const header = ['Ngày nhận', 'Ngày trả', 'Số đêm', 'Khách', 'SĐT', 'Nguồn', 'Trạng thái', 'Tổng tiền', 'Ghi chú'];
  const grouped = new Map();
  const push = (room, ci, co, guest, phone, source, status, total, notes) => {
    if (!room) return;
    if (!grouped.has(room)) grouped.set(room, []);
    grouped.get(room).push({
      _sort: String(ci).slice(0, 10),
      row: [
        fmtDate(ci), fmtDate(co), nightsBetween(ci, co),
        txt(guest), txt(phone), source, status,
        fmtMoney(total), txt(notes),
      ],
    });
  };
  for (const b of main) {
    push(b.room_number, b.check_in_date, b.check_out_date, b.guest_name, b.guest_phone,
      extractOtaSource(b.notes) || 'Trực tiếp', STATUS_LABEL[b.status] || b.status, b.total_amount, b.notes);
  }
  for (const b of additional) {
    push(b.room_number, b.check_in_date, b.check_out_date, b.guest_name, b.guest_phone,
      extractOtaSource(b.notes) || 'Trực tiếp', (STATUS_LABEL[b.status] || b.status) + ' (phụ)', b.total_amount, b.notes);
  }
  for (const e of external) {
    push(e.room_number, e.check_in_date, e.check_out_date, e.guest_name || 'Khách OTA', '',
      e.source_name || 'OTA', STATUS_LABEL.external, '', e.notes);
  }
  const tabs = [];
  for (const r of rooms) {
    const items = (grouped.get(r.room_number) || []).sort((a, b) => a._sort.localeCompare(b._sort));
    tabs.push({
      roomNumber: r.room_number,
      roomType: r.room_type || '',
      table: [header, ...items.map(x => x.row)],
    });
  }
  return tabs;
}


function ymdLocal(d) {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

const WEEKDAY_VI = ['CN', 'T2', 'T3', 'T4', 'T5', 'T6', 'T7'];

async function buildCalendar(days = 30) {
  const today = new Date(); today.setHours(0, 0, 0, 0);
  const dayList = [];
  for (let i = 0; i < days; i++) {
    const d = new Date(today); d.setDate(today.getDate() + i);
    dayList.push({ ymd: ymdLocal(d), label: `${WEEKDAY_VI[d.getDay()]} ${String(d.getDate()).padStart(2, '0')}/${String(d.getMonth() + 1).padStart(2, '0')}` });
  }
  const startYmd = dayList[0].ymd;
  const endYmd = dayList[dayList.length - 1].ymd;

  const rooms = await query(
    `SELECT r.id, r.room_number, rt.name AS room_type
     FROM rooms r LEFT JOIN room_types rt ON r.room_type_id = rt.id
     ORDER BY r.room_number ASC`
  );

  const bookingsMain = await query(
    `SELECT b.room_id, b.guest_name, b.check_in_date, b.check_out_date, b.status, b.notes
     FROM bookings b
     WHERE b.status IN ('pending','checked_in','checked_out')
       AND b.check_out_date > ? AND b.check_in_date <= ?`,
    [startYmd, endYmd]
  );
  const bookingsAdd = await query(
    `SELECT br.room_id, b.guest_name, b.check_in_date, b.check_out_date, b.status, b.notes
     FROM booking_rooms br INNER JOIN bookings b ON br.booking_id = b.id
     WHERE b.status IN ('pending','checked_in','checked_out')
       AND b.check_out_date > ? AND b.check_in_date <= ?`,
    [startYmd, endYmd]
  );
  let externals = [];
  try {
    externals = await query(
      `SELECT room_id, summary AS guest_name, check_in_date, check_out_date, source_name
       FROM external_bookings
       WHERE check_out_date > ? AND check_in_date <= ?`,
      [startYmd, endYmd]
    );
  } catch (_) {}

  // Map room_id → { day_ymd → {text, code} }
  const map = new Map();
  const ensure = (rid) => { if (!map.has(rid)) map.set(rid, {}); return map.get(rid); };
  const fill = (rid, ci, co, text, code) => {
    if (!rid) return;
    const cell = ensure(rid);
    const ciY = String(ci).slice(0, 10);
    const coY = String(co).slice(0, 10);
    for (const d of dayList) {
      if (d.ymd >= ciY && d.ymd < coY) {
        // Priority: checked_in > pending > external > checked_out
        const prev = cell[d.ymd];
        const priority = { CI: 4, PE: 3, EX: 2, CO: 1, '': 0 };
        if (!prev || priority[code] > priority[prev.code]) {
          cell[d.ymd] = { text, code };
        }
      }
    }
  };
  for (const b of bookingsMain.concat(bookingsAdd)) {
    const code = b.status === 'checked_in' ? 'CI' : b.status === 'pending' ? 'PE' : 'CO';
    const src = extractOtaSource(b.notes);
    const label = (b.guest_name || '—') + (src ? ` (${src})` : '');
    fill(b.room_id, b.check_in_date, b.check_out_date, label, code);
  }
  for (const e of externals) {
    const label = `OTA: ${e.source_name || 'Khác'}`;
    fill(e.room_id, e.check_in_date, e.check_out_date, label, 'EX');
  }

  const header = ['Phòng', ...dayList.map(d => d.label)];
  const rows = [];
  const colors = []; // parallel matrix (excluding header row), same width as row minus first col
  for (const r of rooms) {
    const label = `${r.room_number}${r.room_type ? ' • ' + r.room_type : ''}`;
    const cell = map.get(r.id) || {};
    const row = [label];
    const colorRow = [];
    for (const d of dayList) {
      const c = cell[d.ymd];
      row.push(c ? c.text : '');
      colorRow.push(c ? c.code : '');
    }
    rows.push(row);
    colors.push(colorRow);
  }
  return { header, rows, colors, days };
}

function sanitizePhoneLast4(v) {
  const s = String(v || '').replace(/\D/g, '');
  return s.slice(-4);
}

async function buildOfflineSnapshot(rowsData, motorbikeData) {
  // Compact JSON snapshot for offline read via Apps Script doGet().
  // Only includes what the frontend needs when backend is unreachable.
  const rooms = await query(
    `SELECT r.id, r.room_number, r.room_type_id, rt.name AS room_type, rt.base_price
     FROM rooms r LEFT JOIN room_types rt ON r.room_type_id = rt.id
     ORDER BY r.room_number ASC`
  );
  const motorbikes = await query(
    `SELECT id, name, license_plate, price_per_day, status FROM motorbikes ORDER BY name ASC`
  ).catch(() => []);

  const bookingsCompact = [...rowsData.main, ...rowsData.additional].map(b => ({
    id: b.id,
    room_id: b.room_id,
    room_number: b.room_number,
    room_type: b.room_type,
    guest_name: b.guest_name,
    guest_phone_last4: sanitizePhoneLast4(b.guest_phone),
    check_in_date: String(b.check_in_date).slice(0, 10),
    check_out_date: String(b.check_out_date).slice(0, 10),
    check_in_time: b.check_in_time || '14:00:00',
    check_out_time: b.check_out_time || '11:00:00',
    status: b.status,
    total_amount: b.total_amount,
    booking_type: b.booking_type,
    ota: extractOtaSource(b.notes) || null,
  }));
  const externalsCompact = rowsData.external.map(e => ({
    id: e.id,
    room_number: e.room_number,
    source_name: e.source_name,
    check_in_date: String(e.check_in_date).slice(0, 10),
    check_out_date: String(e.check_out_date).slice(0, 10),
  }));
  const rentalsCompact = motorbikeData.rentals.map(r => ({
    id: r.id,
    booking_id: r.booking_id,
    motorbike_name: r.motorbike_name,
    license_plate: r.license_plate,
    guest_name: r.guest_name,
    start_date: String(r.start_date).slice(0, 10),
    end_date: String(r.end_date).slice(0, 10),
    total_amount: r.total_amount,
  }));

  return {
    rooms,
    motorbikes,
    bookings: bookingsCompact,
    externals: externalsCompact,
    rentals: rentalsCompact,
    syncedAt: new Date().toISOString(),
  };
}

// Bảng "Buồng phòng": tình trạng dọn dẹp + ai nhận dọn (dùng để tra cứu khi mất điện/offline)
async function buildHousekeeping() {
  const header = ['Phòng', 'Tình trạng', 'Khách vừa trả', 'Ngày trả', 'Người dọn', 'Dọn lúc', 'Ngày nhận việc', 'Người nhận dọn'];
  try {
    const rooms = await query(
      `SELECT id AS room_id, room_number FROM rooms ORDER BY room_number ASC`
    );

    const tasks = await query(
      `SELECT t.room_id, t.status, t.cleaned_at, t.cleaned_by_name, b.guest_name, b.check_out_date
       FROM housekeeping_tasks t
       LEFT JOIN bookings b ON b.id = t.booking_id
       WHERE t.id = (
         SELECT h.id FROM housekeeping_tasks h WHERE h.room_id = t.room_id
         ORDER BY h.created_at DESC, h.id DESC LIMIT 1
       )`
    ).catch(() => []);

    const assigns = await query(
      `SELECT room_id, work_date, user_name FROM housekeeping_assignments
       WHERE work_date >= CURDATE() ORDER BY work_date ASC`
    ).catch(() => []);

    const taskByRoom = new Map(tasks.map((t) => [t.room_id, t]));
    const assignByRoom = new Map();
    for (const a of assigns) if (!assignByRoom.has(a.room_id)) assignByRoom.set(a.room_id, a);

    const labels = { dirty: 'Cần dọn', cleaning: 'Đang dọn', clean: 'Đã dọn' };
    const d = (v) => (v ? String(v instanceof Date ? v.toISOString() : v).slice(0, 10) : '');

    const rows = rooms.map((r) => {
      const t = taskByRoom.get(r.room_id) || {};
      const a = assignByRoom.get(r.room_id) || {};
      return [
        r.room_number,
        labels[t.status] || 'Đã dọn',
        t.guest_name || '',
        d(t.check_out_date),
        t.cleaned_by_name || '',
        t.cleaned_at ? new Date(t.cleaned_at).toLocaleString('vi-VN') : '',
        d(a.work_date),
        a.user_name || '',
      ];
    });

    return [header, ...rows];
  } catch (err) {
    console.error('Sheet housekeeping build error:', err.message);
    return [header];
  }
}

async function pushToWebhook() {
  const url = await getSetting('sheet_webhook_url');
  if (!url) throw new Error('Chưa cấu hình Webhook URL');
  const secret = await getSetting('sheet_webhook_secret');
  const rowsData = await buildRows();
  const calendar = await buildCalendar(60);
  const motorbikeData = await buildMotorbikeRentals();
  const roomTabs = await buildRoomTabs(rowsData.main, rowsData.additional, rowsData.external);
  const snapshot = await buildOfflineSnapshot(rowsData, motorbikeData);
  const housekeeping = await buildHousekeeping();

  const payload = {
    secret,
    rows: rowsData.table,
    calendar,
    motorbikes: motorbikeData.table,
    roomTabs,
    housekeeping,
    snapshot,
    syncedAt: new Date().toISOString(),
  };

  const response = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
    redirect: 'follow',
  });
  const text = await response.text();
  if (!response.ok) {
    throw new Error(`Webhook trả về ${response.status}: ${text.slice(0, 200)}`);
  }
  if (/unauthorized/i.test(text)) {
    throw new Error('Webhook từ chối: secret không khớp');
  }
  return {
    updatedRows: rowsData.table.length - 1,
    calendarRooms: calendar.rows.length,
    motorbikeRows: motorbikeData.table.length - 1,
    roomTabs: roomTabs.length,
    housekeepingRows: housekeeping.length - 1,
    response: text.slice(0, 200),
  };
}




async function triggerWebhookSync(req, res) {
  try {
    const url = await getSetting('sheet_webhook_url');
    if (!url) return res.status(400).json({ error: 'Chưa cấu hình Webhook URL' });
    const result = await pushToWebhook();
    res.json({ success: true, ...result });
  } catch (err) {
    console.error('triggerWebhookSync error:', err);
    res.status(500).json({ error: err.message || 'Lỗi đồng bộ webhook' });
  }
}

async function isWebhookConfigured() {
  try {
    const url = await getSetting('sheet_webhook_url');
    return Boolean(url);
  } catch (_) { return false; }
}

function scheduleWebhookSync() {
  const run = async () => {
    try {
      if (!(await isWebhookConfigured())) return;
      const result = await pushToWebhook();
      console.log(`✅ Sheet webhook đã đồng bộ (${result.updatedRows} dòng)`);
    } catch (err) {
      console.error('❌ Sheet webhook sync lỗi:', err.message || err);
    }
  };
  setInterval(run, 10 * 60 * 1000);
  setTimeout(run, 30 * 1000);
}

function triggerWebhookBackup() {
  isWebhookConfigured().then((ok) => {
    if (!ok) return;
    pushToWebhook().catch((err) =>
      console.error('❌ Sheet webhook background sync lỗi:', err.message || err)
    );
  });
}

module.exports = {
  getWebhookSettings,
  updateWebhookSettings,
  triggerWebhookSync,
  scheduleWebhookSync,
  triggerWebhookBackup,
  ensureSettingsTable,
};
