/**
 * Hotel Harmony Hub - Google Apps Script webhook receiver
 *
 * Cài đặt:
 * 1. Mở Google Sheet -> Extensions -> Apps Script -> dán toàn bộ file này.
 * 2. Sửa SECRET bên dưới cho khớp với "Webhook secret" trong app (trang Đồng bộ iCal).
 * 3. Deploy -> New deployment -> Type: Web app
 *      - Execute as: Me
 *      - Who has access: Anyone
 * 4. Copy Web app URL dán vào ô "Webhook URL" trong app rồi bấm "Đồng bộ ngay".
 *
 * Payload nhận được:
 *   { secret, rows, calendar:{header,rows,colors,days}, motorbikes,
 *     roomTabs:[{roomNumber,roomType,table}], housekeeping, snapshot, syncedAt }
 */

var SECRET = 'DOI_THANH_SECRET_CUA_BAN';

var SHEET_BOOKINGS = 'Bookings';
var SHEET_CALENDAR = 'Lịch';
var SHEET_MOTORBIKES = 'Xe máy';
var SHEET_HOUSEKEEPING = 'Buồng phòng';
var SHEET_SNAPSHOT = 'Snapshot';

var STATUS_COLORS = {
  CI: '#c8e6c9', // đang ở
  PE: '#fff9c4', // chờ nhận phòng
  CO: '#e0e0e0', // đã trả phòng
  EX: '#bbdefb', // booking OTA
};

var HK_COLORS = {
  'Cần dọn': '#ffcdd2',
  'Đang dọn': '#fff9c4',
  'Đã dọn': '#c8e6c9',
};

function doPost(e) {
  var lock = LockService.getScriptLock();
  try {
    lock.waitLock(30000);
  } catch (err) {
    return json({ ok: false, error: 'busy' });
  }

  try {
    if (!e || !e.postData || !e.postData.contents) {
      return json({ ok: false, error: 'empty body' });
    }
    var payload = JSON.parse(e.postData.contents);

    if (SECRET && payload.secret !== SECRET) {
      return json({ ok: false, error: 'unauthorized' });
    }

    var ss = SpreadsheetApp.getActiveSpreadsheet();
    var result = {};

    if (payload.rows) result.bookings = writeTable(ss, SHEET_BOOKINGS, payload.rows);
    if (payload.motorbikes) result.motorbikes = writeTable(ss, SHEET_MOTORBIKES, payload.motorbikes);
    if (payload.housekeeping) result.housekeeping = writeHousekeeping(ss, payload.housekeeping);
    if (payload.calendar) result.calendar = writeCalendar(ss, payload.calendar);
    if (payload.roomTabs) result.roomTabs = writeRoomTabs(ss, payload.roomTabs);
    if (payload.snapshot) result.snapshot = writeSnapshot(ss, payload.snapshot);

    stampSyncedAt(ss, payload.syncedAt);
    return json({ ok: true, result: result });
  } catch (err) {
    return json({ ok: false, error: String(err && err.message ? err.message : err) });
  } finally {
    lock.releaseLock();
  }
}

function doGet() {
  return json({ ok: true, service: 'hotel-harmony-hub sheet sync' });
}

/* ------------------------- helpers ------------------------- */

function json(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}

function getSheet(ss, name) {
  var sh = ss.getSheetByName(name);
  if (!sh) sh = ss.insertSheet(name);
  return sh;
}

function normalize(table) {
  var width = 1;
  for (var i = 0; i < table.length; i++) {
    if (table[i] && table[i].length > width) width = table[i].length;
  }
  return table.map(function (row) {
    var r = (row || []).slice();
    while (r.length < width) r.push('');
    return r.map(function (c) {
      return c === null || c === undefined ? '' : c;
    });
  });
}

/** Ghi đè toàn bộ 1 sheet bằng mảng 2 chiều, kèm định dạng header. */
function writeTable(ss, name, table) {
  var sh = getSheet(ss, name);
  sh.clear();
  if (!table || !table.length) return 0;
  var data = normalize(table);
  sh.getRange(1, 1, data.length, data[0].length).setValues(data);
  formatHeader(sh, data[0].length);
  sh.setFrozenRows(1);
  autoResize(sh, data[0].length);
  return data.length - 1;
}

function formatHeader(sh, width) {
  sh.getRange(1, 1, 1, width)
    .setFontWeight('bold')
    .setBackground('#37474f')
    .setFontColor('#ffffff')
    .setVerticalAlignment('middle');
}

function autoResize(sh, width) {
  try {
    sh.autoResizeColumns(1, Math.min(width, 26));
  } catch (err) {
    // bỏ qua nếu sheet quá lớn
  }
}

/* ------------------------- Buồng phòng ------------------------- */

function writeHousekeeping(ss, table) {
  var sh = getSheet(ss, SHEET_HOUSEKEEPING);
  sh.clear();
  if (!table || !table.length) return 0;

  var data = normalize(table);
  var rowCount = data.length;
  var width = data[0].length;
  sh.getRange(1, 1, rowCount, width).setValues(data);
  formatHeader(sh, width);
  sh.setFrozenRows(1);

  // Tô màu cột "Tình trạng" (cột 2)
  if (rowCount > 1) {
    var colors = [];
    for (var i = 1; i < rowCount; i++) {
      var status = String(data[i][1] || '');
      colors.push([HK_COLORS[status] || '#ffffff']);
    }
    sh.getRange(2, 2, colors.length, 1).setBackgrounds(colors);
  }

  autoResize(sh, width);
  return rowCount - 1;
}

/* ------------------------- Lịch tổng quan ------------------------- */

function writeCalendar(ss, calendar) {
  var sh = getSheet(ss, SHEET_CALENDAR);
  sh.clear();
  var header = calendar.header || [];
  var rows = calendar.rows || [];
  if (!header.length) return 0;

  var data = normalize([header].concat(rows));
  sh.getRange(1, 1, data.length, data[0].length).setValues(data);
  formatHeader(sh, data[0].length);
  sh.setFrozenRows(1);
  sh.setFrozenColumns(1);

  var colors = calendar.colors || [];
  if (colors.length && rows.length) {
    var bg = colors.map(function (colorRow) {
      var out = [];
      for (var c = 0; c < data[0].length - 1; c++) {
        var code = colorRow[c];
        out.push(STATUS_COLORS[code] || '#ffffff');
      }
      return out;
    });
    sh.getRange(2, 2, bg.length, data[0].length - 1).setBackgrounds(bg);
  }

  // cột ngày hẹp lại cho dễ nhìn
  try {
    sh.setColumnWidths(2, data[0].length - 1, 34);
    sh.setColumnWidth(1, 160);
  } catch (err) {}

  writeCalendarLegend(sh, data[0].length);
  return rows.length;
}

function writeCalendarLegend(sh, width) {
  var legendRow = sh.getLastRow() + 2;
  var items = [
    ['CI = Đang ở', 'CI'],
    ['PE = Chờ nhận phòng', 'PE'],
    ['CO = Đã trả phòng', 'CO'],
    ['EX = Booking OTA', 'EX'],
  ];
  for (var i = 0; i < items.length; i++) {
    var cell = sh.getRange(legendRow + i, 1);
    cell.setValue(items[i][0]);
    cell.setBackground(STATUS_COLORS[items[i][1]]);
  }
}

/* ------------------------- Tab từng phòng ------------------------- */

function writeRoomTabs(ss, roomTabs) {
  var count = 0;
  var keep = {};
  for (var i = 0; i < roomTabs.length; i++) {
    var tab = roomTabs[i];
    var name = 'P' + tab.roomNumber;
    keep[name] = true;
    writeTable(ss, name, tab.table);
    count++;
  }

  // Xoá tab phòng cũ đã bị xoá trong app
  var sheets = ss.getSheets();
  for (var j = 0; j < sheets.length; j++) {
    var sname = sheets[j].getName();
    if (sname.charAt(0) === 'P' && /^P\S+$/.test(sname) && !keep[sname] && !isCoreSheet(sname)) {
      ss.deleteSheet(sheets[j]);
    }
  }
  return count;
}

function isCoreSheet(name) {
  return [SHEET_BOOKINGS, SHEET_CALENDAR, SHEET_MOTORBIKES, SHEET_HOUSEKEEPING, SHEET_SNAPSHOT].indexOf(name) >= 0;
}

/* ------------------------- Snapshot offline ------------------------- */

function writeSnapshot(ss, snapshot) {
  var sh = getSheet(ss, SHEET_SNAPSHOT);
  sh.clear();
  var text = JSON.stringify(snapshot);
  // Giới hạn 50k ký tự / ô -> chia nhiều dòng
  var chunkSize = 45000;
  var rows = [['snapshot_json']];
  for (var i = 0; i < text.length; i += chunkSize) {
    rows.push([text.substring(i, i + chunkSize)]);
  }
  sh.getRange(1, 1, rows.length, 1).setValues(rows);
  formatHeader(sh, 1);
  sh.hideSheet();
  return rows.length - 1;
}

/* ------------------------- Thời điểm đồng bộ ------------------------- */

function stampSyncedAt(ss, syncedAt) {
  var when = syncedAt ? new Date(syncedAt) : new Date();
  var label =
    'Cập nhật lúc: ' +
    Utilities.formatDate(when, 'Asia/Ho_Chi_Minh', 'dd/MM/yyyy HH:mm:ss');
  var names = [SHEET_BOOKINGS, SHEET_CALENDAR, SHEET_MOTORBIKES, SHEET_HOUSEKEEPING];
  for (var i = 0; i < names.length; i++) {
    var sh = ss.getSheetByName(names[i]);
    if (!sh) continue;
    var row = sh.getLastRow() + 2;
    sh.getRange(row, 1).setValue(label).setFontColor('#607d8b').setFontStyle('italic');
  }
}
