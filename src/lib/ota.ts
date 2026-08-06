// Trích tên nền tảng OTA từ trường notes (định dạng "[OTA] Booking.com ...")
export function getOtaSource(notes?: string | null): string | null {
  if (!notes) return null;
  // Chỉ lấy tên nền tảng, dừng ở dấu '-', ',' hoặc xuống dòng
  const m = notes.match(/\[OTA\]\s*([^\n\r\-,|]+)/i);
  if (!m) return null;
  return m[1].trim().replace(/\s+/g, ' ');
}

// Màu badge theo nền tảng
export function getOtaColor(source: string): string {
  const s = source.toLowerCase();
  if (s.includes('booking')) return 'bg-blue-600 text-white hover:bg-blue-700';
  if (s.includes('airbnb')) return 'bg-rose-500 text-white hover:bg-rose-600';
  if (s.includes('agoda')) return 'bg-red-600 text-white hover:bg-red-700';
  if (s.includes('expedia')) return 'bg-yellow-500 text-black hover:bg-yellow-600';
  if (s.includes('ctrip') || s.includes('trip.com')) return 'bg-indigo-600 text-white hover:bg-indigo-700';
  if (s.includes('traveloka')) return 'bg-sky-500 text-white hover:bg-sky-600';

  return 'bg-purple-600 text-white hover:bg-purple-700';
}
