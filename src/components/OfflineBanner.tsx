import { useEffect, useState } from 'react';
import { WifiOff, CloudOff, RefreshCw } from 'lucide-react';
import { useOnlineStatus } from '@/hooks/useOnlineStatus';
import { subscribeQueue, flushQueue } from '@/lib/offline/queue';

/**
 * Banner cảnh báo khi mất mạng hoặc backend không phản hồi.
 * Hiển thị fixed ở top-0 khi cần thiết, kèm nút "Đồng bộ ngay".
 */
export function OfflineBanner() {
  const online = useOnlineStatus();
  const [pending, setPending] = useState(0);
  const [syncing, setSyncing] = useState(false);

  useEffect(() => subscribeQueue(setPending), []);

  if (online && pending === 0) return null;

  const handleSync = async () => {
    setSyncing(true);
    try { await flushQueue(); } finally { setSyncing(false); }
  };

  return (
    <div
      className={`fixed top-0 inset-x-0 z-[60] px-3 py-2 text-sm text-center font-medium shadow-md ${
        online ? 'bg-amber-500 text-white' : 'bg-red-600 text-white'
      }`}
      role="status"
      aria-live="polite"
    >
      <div className="flex items-center justify-center gap-3 max-w-2xl mx-auto flex-wrap">
        {online ? <CloudOff className="h-4 w-4" /> : <WifiOff className="h-4 w-4" />}
        <span>
          {online
            ? `Đang có ${pending} thay đổi chờ đồng bộ`
            : pending > 0
              ? `Đang offline — ${pending} thao tác đang chờ. Xem dữ liệu đã lưu tạm.`
              : 'Đang offline — hiển thị dữ liệu đã lưu tạm. Chỉ hỗ trợ check-in / check-out.'}
        </span>
        {online && pending > 0 && (
          <button
            onClick={handleSync}
            disabled={syncing}
            className="inline-flex items-center gap-1 rounded bg-white/20 hover:bg-white/30 px-2 py-0.5 text-xs font-semibold disabled:opacity-60"
          >
            <RefreshCw className={`h-3 w-3 ${syncing ? 'animate-spin' : ''}`} />
            {syncing ? 'Đang đồng bộ…' : 'Đồng bộ ngay'}
          </button>
        )}
      </div>
    </div>
  );
}
