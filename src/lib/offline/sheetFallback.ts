/**
 * Fallback đọc dữ liệu từ Google Sheet (Apps Script doGet) khi backend offline.
 * Apps Script trả về snapshot JSON đã được backend đẩy sang trong lần sync gần nhất.
 */

const URL_KEY = 'sheet_webhook_url';
const SECRET_KEY = 'sheet_webhook_secret';
const SNAPSHOT_KEY = 'sheet_snapshot_cache';
const SNAPSHOT_TS_KEY = 'sheet_snapshot_cache_ts';
const TTL_MS = 5 * 60 * 1000;

export interface SheetSnapshot {
  rooms?: any[];
  motorbikes?: any[];
  bookings?: any[];
  externals?: any[];
  rentals?: any[];
  syncedAt?: string;
}

export function setSheetWebhookUrl(url: string, secret?: string) {
  if (url) localStorage.setItem(URL_KEY, url);
  else localStorage.removeItem(URL_KEY);
  if (typeof secret === 'string') {
    if (secret) localStorage.setItem(SECRET_KEY, secret);
    else localStorage.removeItem(SECRET_KEY);
  }
}

export function getSheetWebhookUrl(): string | null {
  return localStorage.getItem(URL_KEY);
}

function getSheetWebhookSecret(): string {
  return localStorage.getItem(SECRET_KEY) || '';
}

let inflight: Promise<SheetSnapshot | null> | null = null;

export async function fetchSheetSnapshot(force = false): Promise<SheetSnapshot | null> {
  const url = getSheetWebhookUrl();
  if (!url) return null;

  if (!force) {
    const ts = Number(localStorage.getItem(SNAPSHOT_TS_KEY) || 0);
    const raw = localStorage.getItem(SNAPSHOT_KEY);
    if (raw && Date.now() - ts < TTL_MS) {
      try { return JSON.parse(raw) as SheetSnapshot; } catch {}
    }
  }
  if (inflight) return inflight;

  inflight = (async () => {
    try {
      const ctrl = new AbortController();
      const t = setTimeout(() => ctrl.abort(), 10000);
      // Append shared secret so Apps Script doGet can gate access.
      const secret = getSheetWebhookSecret();
      const fullUrl = secret
        ? `${url}${url.includes('?') ? '&' : '?'}secret=${encodeURIComponent(secret)}`
        : url;
      const res = await fetch(fullUrl, { method: 'GET', signal: ctrl.signal, redirect: 'follow' });
      clearTimeout(t);
      if (!res.ok) return null;
      const text = await res.text();
      if (!text || text.trim() === '{}' || text.trim() === 'unauthorized') return null;
      const data = JSON.parse(text) as SheetSnapshot;
      localStorage.setItem(SNAPSHOT_KEY, text);
      localStorage.setItem(SNAPSHOT_TS_KEY, String(Date.now()));
      return data;
    } catch {
      // Nếu fetch fail, thử đọc bản cũ trong localStorage
      const raw = localStorage.getItem(SNAPSHOT_KEY);
      if (raw) { try { return JSON.parse(raw) as SheetSnapshot; } catch {} }
      return null;
    } finally {
      inflight = null;
    }
  })();
  return inflight;
}

/**
 * Map một GET endpoint sang dữ liệu tương ứng từ snapshot.
 * Chỉ hỗ trợ các endpoint đọc quan trọng để hoạt động khi mất backend.
 */
export function mapEndpointFromSnapshot(endpoint: string, snap: SheetSnapshot): unknown | undefined {
  // Bookings list (bỏ qua query filter chi tiết — trả toàn bộ)
  if (endpoint === '/bookings' || endpoint.startsWith('/bookings?')) {
    return (snap.bookings || []).filter(b => b.booking_type !== 'additional');
  }
  if (endpoint === '/rooms') return snap.rooms || [];
  if (endpoint === '/motorbikes') return snap.motorbikes || [];
  if (endpoint === '/ical/external-bookings' || endpoint.startsWith('/ical/external-bookings?')) {
    return snap.externals || [];
  }
  // Dashboard today: đếm nhanh từ snapshot
  if (endpoint === '/dashboard/today') {
    const today = new Date().toISOString().slice(0, 10);
    const bookings = snap.bookings || [];
    return {
      today,
      checkIns: bookings.filter(b => b.check_in_date === today),
      checkOuts: bookings.filter(b => b.check_out_date === today),
      staying: bookings.filter(b =>
        b.check_in_date <= today && b.check_out_date > today && b.status === 'checked_in'
      ),
      _offlineSource: 'sheet',
    };
  }
  return undefined;
}
