/**
 * Database abstraction layer - SELF-HOST ONLY.
 *
 * Không fallback sang Lovable Cloud.
 * Nếu chưa cấu hình self-host thì trả lỗi rõ ràng.
 */

const API_URL = import.meta.env.VITE_API_URL;

// Có đủ cấu hình để gọi backend self-host hay chưa.
export function isSelfHostConfigured(): boolean {
  if (API_URL) return true;
  const hostname = window.location.hostname;
  return hostname.startsWith('app.');
}

// Giữ lại để tương thích code cũ.
// Project này chỉ chạy self-host nên luôn true.
export function isSelfHosted(): boolean {
  return true;
}

// Get API base URL for self-hosted mode
export function getApiUrl(): string {
  if (API_URL) return API_URL;
  
  // Auto-derive API URL: app.thanhnhahouse.com → https://api.thanhnhahouse.com/api
  const hostname = window.location.hostname;
  if (hostname.startsWith('app.')) {
    const apiHost = hostname.replace(/^app\./, 'api.');
    const protocol = window.location.protocol;
    return `${protocol}//${apiHost}/api`;
  }

  throw new Error(
    'Chưa cấu hình self-host backend. Hãy set VITE_API_URL (vd: https://api.domain.com/api) hoặc chạy frontend trên domain app.* để tự map sang api.*.'
  );
}

// Token management
const TOKEN_KEY = 'auth_token';
const USER_KEY = 'auth_user';

export const getToken = (): string | null => localStorage.getItem(TOKEN_KEY);
export const setToken = (token: string): void => localStorage.setItem(TOKEN_KEY, token);
export const removeToken = (): void => {
  localStorage.removeItem(TOKEN_KEY);
  localStorage.removeItem(USER_KEY);
};
export const getStoredUser = (): any | null => {
  const user = localStorage.getItem(USER_KEY);
  return user ? JSON.parse(user) : null;
};
export const setStoredUser = (user: any): void => {
  localStorage.setItem(USER_KEY, JSON.stringify(user));
};

import { readCache, writeCache, patchBookingStatus, patchBookingCreate, patchAddRoom } from './offline/cache';
import { fetchSheetSnapshot, mapEndpointFromSnapshot } from './offline/sheetFallback';
import { enqueueMutation } from './offline/queue';
import { toast } from 'sonner';

async function trySheetFallback<T>(endpoint: string): Promise<{ data: T; cachedAt: number } | null> {
  try {
    const snap = await fetchSheetSnapshot();
    if (!snap) return null;
    const mapped = mapEndpointFromSnapshot(endpoint, snap);
    if (mapped === undefined) return null;
    const ts = snap.syncedAt ? new Date(snap.syncedAt).getTime() : Date.now();
    return { data: mapped as T, cachedAt: ts };
  } catch {
    return null;
  }
}

// Regex nhận diện các endpoint hỗ trợ offline.
const CHECKIN_RE = /^\/bookings\/([^/]+)\/check-in$/;
const CHECKOUT_RE = /^\/bookings\/([^/]+)\/check-out$/;
const CREATE_BOOKING_RE = /^\/bookings$/;
const ADD_ROOM_RE = /^\/bookings\/([^/]+)\/rooms$/;
const ADD_MOTORBIKE_RE = /^\/bookings\/([^/]+)\/motorbikes$/;
const ADD_SURCHARGE_RE = /^\/bookings\/([^/]+)\/surcharges$/;

type OfflineKind =
  | { kind: 'check-in'; bookingId: string }
  | { kind: 'check-out'; bookingId: string }
  | { kind: 'create-booking'; bookingId: string }
  | { kind: 'add-room'; bookingId: string }
  | { kind: 'add-motorbike'; bookingId: string }
  | { kind: 'add-surcharge'; bookingId: string };

function matchOfflineMutation(endpoint: string, method: string, body: string | undefined): OfflineKind | null {
  if (method === 'POST') {
    let m = CHECKIN_RE.exec(endpoint);
    if (m) return { kind: 'check-in', bookingId: m[1] };
    m = CHECKOUT_RE.exec(endpoint);
    if (m) return { kind: 'check-out', bookingId: m[1] };
    m = CREATE_BOOKING_RE.exec(endpoint);
    if (m) {
      const parsed = safeParse(body || '');
      const id = parsed?.id;
      if (id) return { kind: 'create-booking', bookingId: id };
      return null; // create không có id client → không queue
    }
    m = ADD_ROOM_RE.exec(endpoint);
    if (m) return { kind: 'add-room', bookingId: m[1] };
    m = ADD_MOTORBIKE_RE.exec(endpoint);
    if (m) return { kind: 'add-motorbike', bookingId: m[1] };
    m = ADD_SURCHARGE_RE.exec(endpoint);
    if (m) return { kind: 'add-surcharge', bookingId: m[1] };
  }
  return null;
}

async function queueMutation<T>(
  endpoint: string,
  method: string,
  body: string | undefined,
  match: OfflineKind
): Promise<ApiResult<T>> {
  const parsedBody = body ? safeParse(body) : undefined;
  await enqueueMutation({
    endpoint,
    method,
    body: parsedBody,
    kind: match.kind as any,
    bookingId: match.bookingId,
  });

  // Optimistic cache update tùy loại mutation
  if (match.kind === 'check-in' || match.kind === 'check-out') {
    const status = match.kind === 'check-in' ? 'checked_in' : 'checked_out';
    await patchBookingStatus(match.bookingId, status);
    toast.info('Đã lưu tạm', {
      description: `${match.kind === 'check-in' ? 'Check-in' : 'Check-out'} sẽ tự đồng bộ khi có mạng.`,
    });
    return {
      data: { id: match.bookingId, status, _pendingSync: true } as unknown as T,
      error: null,
      fromCache: true,
    };
  }

  if (match.kind === 'create-booking' && parsedBody) {
    const optimistic = {
      id: match.bookingId,
      room_id: parsedBody.roomId || null,
      guest_name: parsedBody.guestName,
      guest_phone: parsedBody.guestPhone,
      check_in_date: parsedBody.checkInDate,
      check_out_date: parsedBody.checkOutDate,
      check_in_time: parsedBody.checkInTime || '14:00:00',
      check_out_time: parsedBody.checkOutTime || '12:00:00',
      room_price: parsedBody.roomPrice || 0,
      deposit: parsedBody.deposit || 0,
      total_amount: parsedBody.roomPrice || 0,
      status: 'pending',
      notes: parsedBody.notes || null,
    };
    await patchBookingCreate(optimistic);
    toast.info('Đã lưu tạm booking', {
      description: 'Booking sẽ tự đồng bộ lên server khi có mạng.',
    });
    return { data: optimistic as unknown as T, error: null, fromCache: true };
  }

  if (match.kind === 'add-room' && parsedBody) {
    await patchAddRoom(match.bookingId, {
      id: `pending-${Date.now()}`,
      booking_id: match.bookingId,
      room_id: parsedBody.roomId,
      room_price: parsedBody.roomPrice,
    });
    return { data: { _pendingSync: true } as unknown as T, error: null, fromCache: true };
  }

  // add-motorbike / add-surcharge: chỉ enqueue, không patch cache
  return { data: { _pendingSync: true } as unknown as T, error: null, fromCache: true };
}

function safeParse(s: string): any {
  try { return JSON.parse(s); } catch { return undefined; }
}

// Timeout cho fetch (ms) — coi như "backend chết" nếu vượt quá.
const FETCH_TIMEOUT_MS = 8000;

async function fetchWithTimeout(url: string, init: RequestInit, timeoutMs: number): Promise<Response> {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    return await fetch(url, { ...init, signal: ctrl.signal });
  } finally {
    clearTimeout(t);
  }
}

export interface ApiResult<T> {
  data: T | null;
  error: Error | null;
  fromCache?: boolean;
  cachedAt?: number;
}

// Generic API request helper — offline-first cho GET.
async function apiRequest<T>(
  endpoint: string,
  options: RequestInit = {}
): Promise<ApiResult<T>> {
  const method = (options.method || 'GET').toUpperCase();
  const isGet = method === 'GET';
  const offlineMatch = matchOfflineMutation(endpoint, method, options.body as string | undefined);

  // Nếu đang offline mà là GET → thử cache local → thử Sheet fallback.
  if (isGet && typeof navigator !== 'undefined' && navigator.onLine === false) {
    const cached = await readCache<T>(endpoint);
    if (cached) return { data: cached.data, error: null, fromCache: true, cachedAt: cached.cachedAt };
    const sheet = await trySheetFallback<T>(endpoint);
    if (sheet) return { data: sheet.data, error: null, fromCache: true, cachedAt: sheet.cachedAt };
    return { data: null, error: new Error('Đang offline và chưa có dữ liệu lưu tạm'), fromCache: true };
  }

  // Chỉ check-in/check-out được phép lưu offline. Tạo booking hoặc thêm phòng
  // bắt buộc server xác nhận để không tạo trùng lịch.
  if (
    offlineMatch &&
    (offlineMatch.kind === 'check-in' || offlineMatch.kind === 'check-out') &&
    typeof navigator !== 'undefined' &&
    navigator.onLine === false
  ) {
    return queueMutation<T>(endpoint, method, options.body as string | undefined, offlineMatch);
  }

  try {
    const token = getToken();
    const headers: HeadersInit = {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...options.headers,
    };

    const response = await fetchWithTimeout(`${getApiUrl()}${endpoint}`, {
      ...options,
      headers,
    }, FETCH_TIMEOUT_MS);

    let data: any = null;
    try {
      data = await response.json();
    } catch {
      data = null;
    }

    if (!response.ok) {
      // Nếu token hết hạn/không hợp lệ → xoá session và redirect về /login
      if (response.status === 401 && !endpoint.startsWith('/auth/login')) {
        removeToken();
        if (typeof window !== 'undefined' && !window.location.pathname.startsWith('/login')) {
          window.location.href = '/login';
        }
      }
      const backendMsg = data && (data.error || data.message);
      const friendly = backendMsg || friendlyHttpMessage(response.status);
      return { data: null, error: new Error(friendly) };
    }

    // GET thành công → cập nhật cache offline (không await để không chặn UI).
    if (isGet && data !== null) {
      writeCache(endpoint, data).catch(() => {});
    }

    return { data, error: null };
  } catch (error) {
    // Fetch lỗi (mất mạng / timeout / backend chết) → fallback cache → Sheet.
    if (isGet) {
      const cached = await readCache<T>(endpoint);
      if (cached) return { data: cached.data, error: null, fromCache: true, cachedAt: cached.cachedAt };
      const sheet = await trySheetFallback<T>(endpoint);
      if (sheet) return { data: sheet.data, error: null, fromCache: true, cachedAt: sheet.cachedAt };
    }
    // Không cho tạo booking/phòng mới khi backend không xác nhận được xung đột.
    // Chỉ check-in/check-out mới an toàn để lưu hàng đợi offline.
    if (offlineMatch && (offlineMatch.kind === 'check-in' || offlineMatch.kind === 'check-out')) {
      return queueMutation<T>(endpoint, method, options.body as string | undefined, offlineMatch);
    }
    return { data: null, error: new Error(friendlyNetworkMessage(error)) };
  }
}

// Dịch HTTP status → thông báo tiếng Việt khi backend không trả `error` field.
function friendlyHttpMessage(status: number): string {
  if (status === 400) return 'Dữ liệu không hợp lệ, vui lòng kiểm tra lại.';
  if (status === 401) return 'Phiên đăng nhập đã hết hạn hoặc chưa đăng nhập.';
  if (status === 403) return 'Bạn không có quyền thực hiện thao tác này.';
  if (status === 404) return 'Không tìm thấy dữ liệu.';
  if (status === 409) return 'Dữ liệu đã tồn tại hoặc bị xung đột.';
  if (status === 413) return 'Dữ liệu gửi lên quá lớn.';
  if (status === 429) return 'Bạn thao tác quá nhanh, vui lòng chờ một lát rồi thử lại.';
  if (status >= 500 && status < 600) return 'Máy chủ đang gặp sự cố. Vui lòng thử lại sau.';
  return `Yêu cầu thất bại (mã ${status}).`;
}

// Phân biệt timeout / offline / lỗi mạng khác.
function friendlyNetworkMessage(err: unknown): string {
  const anyErr = err as { name?: string; message?: string } | null;
  if (anyErr?.name === 'AbortError') return 'Máy chủ phản hồi quá chậm. Vui lòng thử lại.';
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    return 'Đang mất kết nối mạng. Kiểm tra lại internet.';
  }
  if (anyErr?.message?.includes('Failed to fetch') || anyErr?.message?.includes('NetworkError')) {
    return 'Không kết nối được máy chủ. Vui lòng kiểm tra lại kết nối.';
  }
  return anyErr?.message || 'Đã có lỗi xảy ra, vui lòng thử lại.';
}


// ============ Auth API ============
export const authApi = {
  async signIn(username: string, password: string) {
    const result = await apiRequest<{ token: string; user: any }>('/auth/login', {
      method: 'POST',
      body: JSON.stringify({ username, password }),
    });
    if (result.data) {
      setToken(result.data.token);
      setStoredUser(result.data.user);
    }
    return result;
  },

  async signOut() {
    removeToken();
    return { error: null };
  },

  async getCurrentUser() {
    const token = getToken();
    if (!token) return { data: null, error: new Error('No token') };
    return apiRequest<any>('/auth/me');
  },

  async setupAdmin(username: string, password: string, fullName: string) {
    return apiRequest<{ message: string }>('/auth/setup-admin', {
      method: 'POST',
      body: JSON.stringify({ username, password, fullName }),
    });
  },

  async changePassword(currentPassword: string, newPassword: string) {
    return apiRequest<{ message: string }>('/auth/change-password', {
      method: 'POST',
      body: JSON.stringify({ currentPassword, newPassword }),
    });
  },
};

// ============ Rooms API ============
export const roomsApi = {
  getAll: () => apiRequest<any[]>('/rooms'),
  getById: (id: string) => apiRequest<any>(`/rooms/${id}`),
  getAvailable: (checkIn: string, checkOut: string, checkInTime = '14:00', checkOutTime = '12:00', mode: 'strict' | 'exact' = 'strict') => {
    const params = new URLSearchParams({ checkIn, checkOut, checkInTime, checkOutTime, mode });
    return apiRequest<any[]>(`/rooms/available?${params}`);
  },
  checkConflicts: (roomId: string, checkIn: string, checkOut: string, excludeBookingId?: string, checkInTime = '14:00', checkOutTime = '12:00') => {
    const params = new URLSearchParams({ roomId, checkIn, checkOut });
    params.append('checkInTime', checkInTime);
    params.append('checkOutTime', checkOutTime);
    if (excludeBookingId) params.append('excludeBookingId', excludeBookingId);
    return apiRequest<{ hasConflict: boolean; conflicts: Array<{ bookingId: string; guestName: string; checkInDate: string; checkOutDate: string; roomNumber: string }> }>(`/rooms/check-conflicts?${params}`);
  },
  create: (data: any) => apiRequest<any>('/rooms', { method: 'POST', body: JSON.stringify(data) }),
  update: (id: string, data: any) => apiRequest<any>(`/rooms/${id}`, { method: 'PUT', body: JSON.stringify(data) }),
  delete: (id: string) => apiRequest<void>(`/rooms/${id}`, { method: 'DELETE' }),
};

// ============ Room Types API ============
export const roomTypesApi = {
  getAll: () => apiRequest<any[]>('/room-types'),
  getAvailability: (date: string) =>
    apiRequest<{ date: string; roomTypes: any[] }>(`/room-types/availability?date=${encodeURIComponent(date)}`),
  getAvailabilityRange: (start: string, days = 30) =>
    apiRequest<{ start: string; end: string; dates: string[]; roomTypes: any[] }>(
      `/room-types/availability-range?start=${encodeURIComponent(start)}&days=${days}`
    ),
  create: (data: any) => apiRequest<any>('/room-types', { method: 'POST', body: JSON.stringify(data) }),
  update: (id: string, data: any) => apiRequest<any>(`/room-types/${id}`, { method: 'PUT', body: JSON.stringify(data) }),
  delete: (id: string) => apiRequest<void>(`/room-types/${id}`, { method: 'DELETE' }),
};

// ============ Bookings API ============
export const bookingsApi = {
  getAll: (params?: { status?: string; from_date?: string; to_date?: string }) => {
    const searchParams = new URLSearchParams();
    if (params?.status) searchParams.append('status', params.status);
    // Bug #4 fix: backend đọc startDate/endDate, không phải from_date/to_date.
    if (params?.from_date) searchParams.append('startDate', params.from_date);
    if (params?.to_date) searchParams.append('endDate', params.to_date);
    const query = searchParams.toString();
    return apiRequest<any[]>(`/bookings${query ? `?${query}` : ''}`);
  },
  getById: (id: string) => apiRequest<any>(`/bookings/${id}`),
  create: (data: any) => apiRequest<any>('/bookings', { method: 'POST', body: JSON.stringify(data) }),
  createCombo: (data: any) => apiRequest<any>('/bookings/combo', { method: 'POST', body: JSON.stringify(data) }),
  update: (id: string, data: any) => apiRequest<any>(`/bookings/${id}`, { method: 'PUT', body: JSON.stringify(data) }),
  delete: (id: string) => apiRequest<void>(`/bookings/${id}`, { method: 'DELETE' }),
  checkIn: (id: string) => apiRequest<any>(`/bookings/${id}/check-in`, { method: 'POST' }),
  checkOut: (id: string) => apiRequest<any>(`/bookings/${id}/check-out`, { method: 'POST' }),
  earlyCheckout: (id: string, data: {
    newCheckOutDate: string;
    mainRoomPrice: number;
    additionalRoomPrices?: { id: string; roomPrice: number }[];
    motorbikeTotals?: { id: string; totalAmount: number; endDate?: string }[];
  }) => apiRequest<any>(`/bookings/${id}/early-checkout`, { method: 'POST', body: JSON.stringify(data) }),
  addSurcharge: (id: string, data: any) => apiRequest<any>(`/bookings/${id}/surcharges`, { method: 'POST', body: JSON.stringify(data) }),
  removeSurcharge: (id: string, surchargeId: string) => apiRequest<void>(`/bookings/${id}/surcharges/${surchargeId}`, { method: 'DELETE' }),
  addMotorbike: (id: string, data: any) => apiRequest<any>(`/bookings/${id}/motorbikes`, { method: 'POST', body: JSON.stringify(data) }),
  updateMotorbike: (id: string, rentalId: string, data: any) =>
    apiRequest<any>(`/bookings/${id}/motorbikes/${rentalId}`, { method: 'PUT', body: JSON.stringify(data) }),
  removeMotorbike: (id: string, rentalId: string) => apiRequest<void>(`/bookings/${id}/motorbikes/${rentalId}`, { method: 'DELETE' }),
  // Multi-room
  getBookingRooms: (id: string) => apiRequest<any[]>(`/bookings/${id}/rooms`),
  addRoom: (id: string, data: any) => apiRequest<any>(`/bookings/${id}/rooms`, { method: 'POST', body: JSON.stringify(data) }),
  removeRoom: (id: string, roomId: string) => apiRequest<void>(`/bookings/${id}/rooms/${roomId}`, { method: 'DELETE' }),
  updateRoomPrice: (id: string, roomId: string, roomPrice: number) => 
    apiRequest<any>(`/bookings/${id}/rooms/${roomId}`, { method: 'PUT', body: JSON.stringify({ roomPrice }) }),
  updateBookingRoom: (id: string, roomId: string, data: any) =>
    apiRequest<any>(`/bookings/${id}/rooms/${roomId}`, { method: 'PUT', body: JSON.stringify(data) }),

  // Guest information
  updateGuestPhone: (id: string, guestPhone: string) =>
    apiRequest<any>(`/bookings/${id}/guest-phone`, { method: 'PUT', body: JSON.stringify({ guestPhone }) }),
};

// ============ Motorbikes API ============
export const motorbikesApi = {
  getAll: () => apiRequest<any[]>('/motorbikes'),
  getAvailable: (startDate: string, endDate: string) =>
    apiRequest<any[]>(`/motorbikes/available?startDate=${startDate}&endDate=${endDate}`),
  checkConflicts: (motorbikeId: string, startDate: string, endDate: string, excludeBookingId?: string) => {
    const params = new URLSearchParams({ motorbikeId, startDate, endDate });
    if (excludeBookingId) params.append('excludeBookingId', excludeBookingId);
    return apiRequest<{ hasConflict: boolean; conflicts: Array<{ bookingId: string; guestName: string; startDate: string; endDate: string; motorbikeName: string }> }>(`/motorbikes/check-conflicts?${params}`);
  },
  create: (data: any) => apiRequest<any>('/motorbikes', { method: 'POST', body: JSON.stringify(data) }),
  update: (id: string, data: any) => apiRequest<any>(`/motorbikes/${id}`, { method: 'PUT', body: JSON.stringify(data) }),
  delete: (id: string) => apiRequest<void>(`/motorbikes/${id}`, { method: 'DELETE' }),
};

// ============ Users API (Admin) ============
export const usersApi = {
  getAll: () => apiRequest<any[]>('/users'),
  create: (data: any) => apiRequest<any>('/users', { method: 'POST', body: JSON.stringify(data) }),
  update: (id: string, data: any) => apiRequest<any>(`/users/${id}`, { method: 'PUT', body: JSON.stringify(data) }),
  resetPassword: (id: string, newPassword: string) => apiRequest<any>(`/users/${id}/reset-password`, { method: 'POST', body: JSON.stringify({ newPassword }) }),
  delete: (id: string) => apiRequest<void>(`/users/${id}`, { method: 'DELETE' }),
};

// ============ Dashboard API ============
export const dashboardApi = {
  getStats: () => apiRequest<any>('/dashboard/stats'),
  getToday: () => apiRequest<any>('/dashboard/today'),
  getCalendar: (month: string) => apiRequest<any>(`/dashboard/calendar?month=${month}`),
  getMotorbikeDemand: () => apiRequest<any>('/dashboard/motorbike-demand'),
};

// ============ Reports API ============
export interface RevenueReportParams {
  period?: 'week' | 'month' | 'year' | 'custom';
  month?: string; // 'YYYY-MM'
  startDate?: string; // 'YYYY-MM-DD'
  endDate?: string; // 'YYYY-MM-DD'
}

export const reportsApi = {
  getRevenue: (params: RevenueReportParams | 'week' | 'month' | 'year' = 'month') => {
    const p: RevenueReportParams = typeof params === 'string' ? { period: params } : params;
    const q = new URLSearchParams();
    if (p.period) q.set('period', p.period);
    if (p.month) q.set('month', p.month);
    if (p.startDate) q.set('startDate', p.startDate);
    if (p.endDate) q.set('endDate', p.endDate);
    return apiRequest<{
      period: string;
      startDate: string;
      endDate: string;
      summary: {
        totalRevenue: number;
        totalDeposit: number;
        totalRemaining: number;
        depositRoom: number;
        depositMoto: number;
        remainingRoom: number;
        remainingMoto: number;
        totalBookings: number;
        totalNewBookings: number;
        occupancyRate: number;
        avgRevenuePerBooking: number;
      };
      chartData: Array<{ date: string; rawDate: string; deposit: number; remaining: number; revenue: number }>;
      roomStats: Array<{ name: string; bookings: number; revenue: number }>;
      motorbikeStats: Array<{ name: string; rentals: number; revenue: number }>;
    }>(`/reports/revenue?${q.toString()}`);
  },
  getRevenueDetails: (params: RevenueReportParams = { period: 'month' }) => {
    const q = new URLSearchParams();
    if (params.period) q.set('period', params.period);
    if (params.month) q.set('month', params.month);
    if (params.startDate) q.set('startDate', params.startDate);
    if (params.endDate) q.set('endDate', params.endDate);
    return apiRequest<{
      startDate: string;
      endDate: string;
      totals: { total: number; deposit: number; remaining: number; room: number; motorbike: number };
      items: Array<{
        date: string;
        type: 'deposit' | 'remaining';
        category: 'bill' | 'room' | 'additional_room' | 'surcharge' | 'motorbike';
        bookingId: string;
        guestName: string;
        guestPhone: string;
        itemName: string;
        amount: number;
        checkInDate: string;
        checkOutDate: string;
        status: string;
        isDetail: boolean;
      }>;
    }>(`/reports/revenue-details?${q.toString()}`);
  },
};

// ============ Price Presets API ============
export const pricePresetsApi = {
  getAll: () => apiRequest<any[]>('/price-presets'),
  getByType: (type: 'room' | 'motorbike') => apiRequest<any[]>(`/price-presets?type=${type}`),
  create: (data: any) => apiRequest<any>('/price-presets', { method: 'POST', body: JSON.stringify(data) }),
  update: (id: string, data: any) => apiRequest<any>(`/price-presets/${id}`, { method: 'PUT', body: JSON.stringify(data) }),
  delete: (id: string) => apiRequest<void>(`/price-presets/${id}`, { method: 'DELETE' }),
};

// ============ Audit Logs API (Admin) ============
export const auditLogsApi = {
  list: (params: Record<string, string> = {}) => {
    const q = new URLSearchParams(params).toString();
    return apiRequest<{ items: any[]; total: number; limit: number; offset: number }>(
      `/audit-logs${q ? `?${q}` : ''}`
    );
  },
  getFilters: () => apiRequest<{ users: { user_id: string; user_name: string }[]; entities: string[] }>(
    '/audit-logs/filters'
  ),
};

// ============ Room Optimization API (Admin) ============
export const optimizationApi = {
  getSuggestions: () => apiRequest<{
    generated_at: string;
    horizon_days: number;
    groups: any[];
  }>('/optimization/suggestions'),
  applyMove: (booking_id: string, to_room_id: string) =>
    apiRequest<{ success: boolean }>('/optimization/apply', {
      method: 'POST',
      body: JSON.stringify({ booking_id, to_room_id }),
    }),
};

// ============ iCal Sync API ============
export const icalApi = {
  getExportUrl: (roomId: string, token: string) => `${getApiUrl()}/ical/export/${roomId}?token=${encodeURIComponent(token)}`,
  getExportToken: (roomId: string) => apiRequest<{ token: string }>(`/ical/export-token/${roomId}`),
  getSources: (roomId?: string) => {
    const q = roomId ? `?roomId=${roomId}` : '';
    return apiRequest<any[]>(`/ical/sources${q}`);
  },
  createSource: (data: { roomId: string; sourceName: string; icalUrl: string; forceCreateBooking?: boolean }) =>
    apiRequest<any>('/ical/sources', { method: 'POST', body: JSON.stringify(data) }),
  updateSource: (id: string, data: { sourceName?: string; icalUrl?: string; forceCreateBooking?: boolean }) =>
    apiRequest<any>(`/ical/sources/${id}`, { method: 'PUT', body: JSON.stringify(data) }),
  deleteSource: (id: string) => apiRequest<void>(`/ical/sources/${id}`, { method: 'DELETE' }),
  syncAll: () => apiRequest<any>('/ical/sync', { method: 'POST' }),
  syncOne: (id: string) => apiRequest<any>(`/ical/sync/${id}`, { method: 'POST' }),
  previewSource: (id: string) =>
    apiRequest<{
      sourceName: string;
      today: string;
      bytes: number;
      totalEvents: number;
      usableEvents: number;
      pastEvents: number;
      blockEvents: number;
      guestEvents: number;
      events: {
        uid: string | null;
        summary: string | null;
        checkIn: string;
        checkOut: string;
        type: 'block' | 'booking';
        skipped: boolean;
        skipReason: string | null;
      }[];
    }>(`/ical/preview/${id}`, { method: 'POST' }),
  getExternalBookings: (roomId?: string) => {
    const q = roomId ? `?roomId=${roomId}` : '';
    return apiRequest<any[]>(`/ical/external-bookings${q}`);
  },
  attachExternalBooking: (id: string) =>
    apiRequest<{ bookingId: string }>(`/ical/external-bookings/${id}/attach`, { method: 'POST' }),
  deleteExternalBooking: (id: string) =>
    apiRequest<{ message: string }>(`/ical/external-bookings/${id}`, { method: 'DELETE' }),
  getHolidayLocks: () =>
    apiRequest<{
      bufferDays: number;
      locks: { key: string; name: string; start: string; end: string; enabled: boolean }[];
    }>('/ical/holiday-locks'),
  setHolidayLock: (key: string, enabled: boolean) =>
    apiRequest<{ key: string; name: string; start: string; end: string; enabled: boolean }>(
      `/ical/holiday-locks/${key}`,
      { method: 'PUT', body: JSON.stringify({ enabled }) }
    ),


};

// ============ Housekeeping API ============
export const housekeepingApi = {
  getAll: () => apiRequest<any[]>('/housekeeping'),
  getUpcoming: (date?: string) =>
    apiRequest<{ date: string; rooms: any[] }>(
      `/housekeeping/upcoming${date ? `?date=${date}` : ''}`
    ),

  claimAssignment: (data: { roomId: string; date: string; bookingId?: string | null }) =>
    apiRequest<{ message: string }>('/housekeeping/assignments', {
      method: 'POST',
      body: JSON.stringify(data),
    }),
  releaseAssignment: (data: { roomId: string; date: string }) =>
    apiRequest<{ message: string }>('/housekeeping/assignments', {
      method: 'DELETE',
      body: JSON.stringify(data),
    }),
  markClean: (roomId: string, note?: string) =>
    apiRequest<{ message: string }>(`/housekeeping/rooms/${roomId}/clean`, {
      method: 'POST',
      body: JSON.stringify({ note }),
    }),
  markDirty: (roomId: string, note?: string) =>
    apiRequest<{ message: string }>(`/housekeeping/rooms/${roomId}/dirty`, {
      method: 'POST',
      body: JSON.stringify({ note }),
    }),
  // Giá dịch vụ dọn phòng (admin)
  getRates: () =>
    apiRequest<{
      defaults: { single: number; double: number };
      rates: { roomTypeId: string; roomTypeName: string; kind: 'single' | 'double'; price: number }[];
    }>('/housekeeping/rates'),
  updateRate: (roomTypeId: string, data: { price: number; kind?: 'single' | 'double' }) =>
    apiRequest<{ message: string }>(`/housekeeping/rates/${roomTypeId}`, {
      method: 'PUT',
      body: JSON.stringify(data),
    }),
  getRateReport: (params?: { year?: string; month?: string }) => {
    const q = new URLSearchParams();
    if (params?.year) q.set('year', params.year);
    if (params?.month) q.set('month', params.month);
    const qs = q.toString();
    return apiRequest<{
      year: string;
      month: string;
      monthly: { month: string; count: number; total: number }[];
      monthTotal: number;
      monthCount: number;
      yearTotal: number;
      byStaff: { name: string; count: number; total: number }[];
      byType: { roomTypeName: string; kind: string; price: number; count: number; total: number }[];
    }>(`/housekeeping/report${qs ? `?${qs}` : ''}`);
  },
  getHistory: (params: { from: string; to: string; staff?: string }) => {
    const q = new URLSearchParams();
    q.set('from', params.from);
    q.set('to', params.to);
    if (params.staff) q.set('staff', params.staff);
    return apiRequest<{
      from: string;
      to: string;
      staff: string | null;
      items: {
        id: string;
        roomNumber: string;
        roomTypeName: string;
        kind: string;
        price: number;
        cleanedByName: string;
        cleanedAt: string;
        note: string | null;
      }[];
      count: number;
      total: number;
      byStaff: { name: string; count: number; total: number }[];
      byDate: { date: string; count: number; total: number }[];
    }>(`/housekeeping/history?${q.toString()}`);
  },
};


export const sheetWebhookApi = {
  getSettings: () => apiRequest<{ url: string; secret: string }>('/sheet-webhook/settings'),
  updateSettings: (data: { url: string; secret: string }) =>
    apiRequest<any>('/sheet-webhook/settings', { method: 'PUT', body: JSON.stringify(data) }),
  sync: () => apiRequest<any>('/sheet-webhook/sync', { method: 'POST' }),
};

