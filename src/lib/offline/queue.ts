/**
 * Offline mutation queue — check-in / check-out.
 *
 * Ghi mutation vào IndexedDB khi backend chết / mất mạng, tự flush khi có mạng lại.
 * Xử lý xung đột theo luật "first wins": người nào sync lên trước thắng, người sau
 * nhận lỗi 400/409 sẽ bị bỏ qua kèm thông báo.
 */
import { toast } from 'sonner';
import { offlineDb, type QueuedMutation } from './db';
import { getApiUrl, getToken } from '../db';

type Listener = (count: number) => void;
const listeners = new Set<Listener>();

async function notify() {
  const count = await offlineDb.mutations.count();
  listeners.forEach((cb) => {
    try { cb(count); } catch {}
  });
}

export function subscribeQueue(cb: Listener): () => void {
  listeners.add(cb);
  offlineDb.mutations.count().then((n) => cb(n)).catch(() => {});
  return () => { listeners.delete(cb); };
}

export async function pendingCount(): Promise<number> {
  try { return await offlineDb.mutations.count(); } catch { return 0; }
}

export async function listPending(): Promise<QueuedMutation[]> {
  try {
    return await offlineDb.mutations.orderBy('createdAt').toArray();
  } catch {
    return [];
  }
}

export async function enqueueMutation(input: {
  endpoint: string;
  method: string;
  body?: unknown;
  kind: 'check-in' | 'check-out';
  bookingId: string;
}): Promise<void> {
  await offlineDb.mutations.add({
    endpoint: input.endpoint,
    method: input.method.toUpperCase(),
    body: input.body ? JSON.stringify(input.body) : undefined,
    tempId: `${input.kind}:${input.bookingId}`,
    createdAt: Date.now(),
    attempts: 0,
  });
  notify();
}

let flushing = false;
let flushTimer: number | null = null;

async function sendOne(m: QueuedMutation): Promise<{ result: 'ok' | 'conflict' | 'auth' | 'retry' | 'invalid'; message?: string }> {
  try {
    const token = getToken();
    const res = await fetch(`${getApiUrl()}${m.endpoint}`, {
      method: m.method,
      headers: {
        'Content-Type': 'application/json',
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      body: m.body,
    });
    if (res.ok) return { result: 'ok' };
    if (res.status === 401 || res.status === 403) return { result: 'auth' };
    // Bug #5 fix: chỉ 409 = conflict "ai đó xử lý trước". 400/404/422 là lỗi validate/không tồn tại,
    // phải hiển thị message thật cho user thay vì im lặng xóa mutation.
    if (res.status === 409) return { result: 'conflict' };
    if (res.status === 400 || res.status === 404 || res.status === 422) {
      let msg = `Lỗi ${res.status}`;
      try { const j = await res.json(); if (j?.error) msg = j.error; } catch {}
      return { result: 'invalid', message: msg };
    }
    return { result: 'retry' };
  } catch {
    return { result: 'retry' };
  }
}


export async function flushQueue(options: { silent?: boolean } = {}): Promise<void> {
  if (flushing) return;
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return;
  if (!getToken()) return;

  flushing = true;
  let synced = 0;
  let conflicts = 0;

  try {
    const items = await listPending();
    for (const m of items) {
      const { result, message } = await sendOne(m);
      const kind = m.tempId?.startsWith('check-out') ? 'Check-out' : 'Check-in';
      const bookingId = (m.tempId || '').split(':')[1] || '';
      if (result === 'ok') {
        await offlineDb.mutations.delete(m.id!);
        synced++;
        notify();
      } else if (result === 'conflict') {
        await offlineDb.mutations.delete(m.id!);
        conflicts++;
        notify();
        toast.warning(
          `${kind} bị bỏ qua`,
          { description: `Booking ${bookingId.slice(0, 8)}… đã được xử lý trước đó ở nơi khác.` }
        );
      } else if (result === 'invalid') {
        // Bug #5 fix: lỗi validate/không tồn tại — báo cho user biết rồi mới xóa.
        await offlineDb.mutations.delete(m.id!);
        notify();
        toast.error(`${kind} thất bại`, {
          description: `Booking ${bookingId.slice(0, 8)}…: ${message || 'Yêu cầu không hợp lệ'}`,
        });
      } else if (result === 'auth') {
        break; // token hỏng, dừng
      } else {
        // retry: tăng attempts, dừng flush
        await offlineDb.mutations.update(m.id!, { attempts: (m.attempts || 0) + 1 });
        break;
      }
    }

  } finally {
    flushing = false;
  }

  if (!options.silent && synced > 0) {
    toast.success(`Đã đồng bộ ${synced} thao tác`);
  }
}

export function startAutoFlush(): void {
  if (typeof window === 'undefined') return;

  const trigger = () => flushQueue({ silent: false }).catch(() => {});

  window.addEventListener('online', trigger);

  // Flush khi khởi động (sau khi có token)
  setTimeout(trigger, 1500);

  // Poll nhẹ mỗi 30s nếu queue > 0 và đang online
  if (flushTimer) window.clearInterval(flushTimer);
  flushTimer = window.setInterval(async () => {
    if (!navigator.onLine) return;
    const n = await pendingCount();
    if (n > 0) trigger();
  }, 30000) as unknown as number;
}
