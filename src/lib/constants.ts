// Check-in/Check-out times
export const DEFAULT_CHECK_IN_TIME = '14:00';
export const DEFAULT_CHECK_OUT_TIME = '12:00';

// Currency formatting
export const formatCurrency = (amount: number | string | undefined | null): string => {
  // Handle null/undefined early
  if (amount === null || amount === undefined) {
    return '0 ₫';
  }
  
  // Convert to number, handling various string formats
  let num: number;
  if (typeof amount === 'string') {
    // Remove any existing formatting (dots, commas, spaces, currency symbols)
    const cleanedStr = amount.replace(/[^\d.-]/g, '');
    num = parseFloat(cleanedStr);
  } else {
    num = Number(amount);
  }
  
  // Check for valid number
  if (isNaN(num) || !isFinite(num)) {
    return '0 ₫';
  }
  
  // Round to nearest integer for VND (no decimals needed)
  num = Math.round(num);
  
  return new Intl.NumberFormat('vi-VN', {
    style: 'currency',
    currency: 'VND',
    maximumFractionDigits: 0,
    minimumFractionDigits: 0
  }).format(num);
};

// Date formatting - handles various date string formats correctly for local timezone
export const formatDate = (date: Date | string): string => {
  let d: Date;
  if (typeof date === 'string') {
    // Parse YYYY-MM-DD as local date, not UTC
    if (/^\d{4}-\d{2}-\d{2}$/.test(date)) {
      const [year, month, day] = date.split('-').map(Number);
      d = new Date(year, month - 1, day);
    } else if (/^\d{4}-\d{2}-\d{2}T/.test(date)) {
      // ISO datetime string - extract just the date part and parse as local
      const datePart = date.split('T')[0];
      const [year, month, day] = datePart.split('-').map(Number);
      d = new Date(year, month - 1, day);
    } else {
      d = new Date(date);
    }
  } else {
    d = date;
  }
  return new Intl.DateTimeFormat('vi-VN', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
  }).format(d);
};

export const formatDateTime = (date: Date | string): string => {
  let d: Date;
  if (typeof date === 'string') {
    // Parse YYYY-MM-DD as local date, not UTC
    if (/^\d{4}-\d{2}-\d{2}$/.test(date)) {
      const [year, month, day] = date.split('-').map(Number);
      d = new Date(year, month - 1, day);
    } else {
      d = new Date(date);
    }
  } else {
    d = date;
  }
  return new Intl.DateTimeFormat('vi-VN', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  }).format(d);
};

// Status translations
export const bookingStatusLabels: Record<string, string> = {
  pending: 'Chờ nhận phòng',
  checked_in: 'Đang ở',
  checked_out: 'Đã trả phòng',
  cancelled: 'Đã hủy',
};

export const roomStatusLabels: Record<string, string> = {
  available: 'Sẵn sàng',
  maintenance: 'Bảo trì',
};

export const motorbikeStatusLabels: Record<string, string> = {
  available: 'Sẵn sàng',
  maintenance: 'Bảo trì',
};

export const roleLabels: Record<string, string> = {
  admin: 'Quản trị viên',
  staff: 'Nhân viên',
  viewer: 'Chỉ xem toàn bộ',
  collaborator: 'Cộng tác viên',
  housekeeping: 'Buồng phòng',
  roomtype_viewer: 'Chỉ xem hạng phòng',
};
