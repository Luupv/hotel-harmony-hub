// Shared Vietnam timezone (UTC+7) helpers.
// Centralized to avoid the copy-paste `new Date(now + 7h)` scattered across controllers.

const VN_OFFSET_MS = 7 * 60 * 60 * 1000;

// Current date in Vietnam timezone as YYYY-MM-DD.
function getVietnamToday() {
  const vn = new Date(Date.now() + VN_OFFSET_MS);
  return `${vn.getUTCFullYear()}-${pad(vn.getUTCMonth() + 1)}-${pad(vn.getUTCDate())}`;
}

// Format any Date | string into YYYY-MM-DD in local (server) timezone.
// The DB uses `dateStrings: true`, so strings already come as YYYY-MM-DD.
function formatDateString(date) {
  if (!date) return null;
  if (typeof date === 'string') {
    if (/^\d{4}-\d{2}-\d{2}/.test(date)) return date.substring(0, 10);
    return date;
  }
  const d = new Date(date);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

function pad(n) {
  return String(n).padStart(2, '0');
}

// Compare two YYYY-MM-DD strings. Returns negative if a < b, 0 if equal, positive if a > b.
// Safe because the format is lexicographically ordered.
function compareDateString(a, b) {
  return a === b ? 0 : (a < b ? -1 : 1);
}

module.exports = { getVietnamToday, formatDateString, compareDateString, VN_OFFSET_MS };
