import { offlineDb } from './db';

const MAX_AGE_MS = 1000 * 60 * 60 * 24 * 7; // 7 ngày

export async function readCache<T = unknown>(endpoint: string): Promise<{ data: T; cachedAt: number } | null> {
  try {
    const row = await offlineDb.responses.get(endpoint);
    if (!row) return null;
    if (Date.now() - row.cachedAt > MAX_AGE_MS) return null;
    return { data: row.payload as T, cachedAt: row.cachedAt };
  } catch {
    return null;
  }
}

export async function writeCache(endpoint: string, payload: unknown): Promise<void> {
  try {
    await offlineDb.responses.put({ endpoint, payload, cachedAt: Date.now() });
  } catch {
    /* ignore quota errors */
  }
}

export async function clearCache(): Promise<void> {
  try {
    await offlineDb.responses.clear();
  } catch {
    /* ignore */
  }
}

export async function cacheStats() {
  const [count, mutationCount] = await Promise.all([
    offlineDb.responses.count(),
    offlineDb.mutations.count(),
  ]);
  return { count, mutationCount };
}

/**
 * Cập nhật optimistic status của 1 booking trong các cache liên quan
 * để UI phản ánh ngay sau khi enqueue check-in/check-out offline.
 */
export async function patchBookingStatus(
  bookingId: string,
  status: 'checked_in' | 'checked_out',
  extra: Record<string, any> = {}
): Promise<void> {
  const nowIso = new Date().toISOString();
  const patch = {
    status,
    ...(status === 'checked_in' ? { actual_check_in: nowIso, actualCheckIn: nowIso } : {}),
    ...(status === 'checked_out' ? { actual_check_out: nowIso, actualCheckOut: nowIso } : {}),
    ...extra,
    _pendingSync: true,
  };

  try {
    const rows = await offlineDb.responses.toArray();
    for (const row of rows) {
      let changed = false;
      const payload: any = row.payload;

      // Chi tiết booking: /bookings/:id
      if (row.endpoint === `/bookings/${bookingId}` && payload && typeof payload === 'object') {
        row.payload = { ...payload, ...patch };
        changed = true;
      }

      // Danh sách booking: /bookings*, /dashboard/today, /dashboard/stats
      if (Array.isArray(payload)) {
        const idx = payload.findIndex((b: any) => b?.id === bookingId);
        if (idx >= 0) {
          const next = [...payload];
          next[idx] = { ...next[idx], ...patch };
          row.payload = next;
          changed = true;
        }
      } else if (payload && typeof payload === 'object') {
        // Bọc { data: [...] } hoặc { checkIns/checkOuts: [...] }
        for (const key of Object.keys(payload)) {
          const arr = (payload as any)[key];
          if (Array.isArray(arr)) {
            const idx = arr.findIndex((b: any) => b?.id === bookingId);
            if (idx >= 0) {
              const next = [...arr];
              next[idx] = { ...next[idx], ...patch };
              (payload as any)[key] = next;
              changed = true;
            }
          }
        }
      }

      if (changed) {
        await offlineDb.responses.put(row);
      }
    }
  } catch {
    /* ignore */
  }
}

/**
 * Optimistically thêm 1 booking vừa tạo offline vào các cache liên quan
 * để list & detail hiển thị ngay dù chưa sync lên server.
 */
export async function patchBookingCreate(booking: Record<string, any>): Promise<void> {
  const bookingId = booking?.id;
  if (!bookingId) return;
  const withFlag = { ...booking, _pendingSync: true };
  try {
    // Set detail cache
    await offlineDb.responses.put({
      endpoint: `/bookings/${bookingId}`,
      payload: withFlag,
      cachedAt: Date.now(),
    });

    // Prepend vào các cache list /bookings*
    const rows = await offlineDb.responses.toArray();
    for (const row of rows) {
      if (!row.endpoint.startsWith('/bookings')) continue;
      if (row.endpoint === `/bookings/${bookingId}`) continue;
      const payload: any = row.payload;
      if (Array.isArray(payload)) {
        if (!payload.some((b: any) => b?.id === bookingId)) {
          row.payload = [withFlag, ...payload];
          await offlineDb.responses.put(row);
        }
      }
    }
  } catch {
    /* ignore */
  }
}

/**
 * Thêm 1 phòng phụ vào cache /bookings/:id/rooms (offline).
 */
export async function patchAddRoom(bookingId: string, entry: Record<string, any>): Promise<void> {
  try {
    const key = `/bookings/${bookingId}/rooms`;
    const row = await offlineDb.responses.get(key);
    const list = Array.isArray(row?.payload) ? (row!.payload as any[]) : [];
    await offlineDb.responses.put({
      endpoint: key,
      payload: [...list, { ...entry, _pendingSync: true }],
      cachedAt: Date.now(),
    });
  } catch {
    /* ignore */
  }
}
