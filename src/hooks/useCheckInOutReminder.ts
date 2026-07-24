import { useEffect } from 'react';
import { toast } from 'sonner';

interface ReminderItem {
  id: string;
  guest_name: string;
  room_number?: string;
}

/**
 * Show a one-time toast per day summarizing today's check-ins and check-outs.
 * Uses localStorage to avoid re-notifying on every dashboard visit.
 */
export function useCheckInOutReminder(
  checkIns: ReminderItem[],
  checkOuts: ReminderItem[],
  ready: boolean,
) {
  useEffect(() => {
    if (!ready) return;
    const today = new Date().toISOString().slice(0, 10);
    const key = `reminder-shown-${today}`;
    if (localStorage.getItem(key)) return;

    const pendingIn = checkIns.length;
    const pendingOut = checkOuts.length;

    if (pendingIn === 0 && pendingOut === 0) {
      localStorage.setItem(key, '1');
      return;
    }

    const parts: string[] = [];
    if (pendingIn > 0) parts.push(`${pendingIn} khách nhận phòng`);
    if (pendingOut > 0) parts.push(`${pendingOut} khách trả phòng`);

    toast.info('Nhắc nhở hôm nay', {
      description: `Hôm nay có ${parts.join(' và ')}. Vui lòng kiểm tra danh sách bên dưới.`,
      duration: 8000,
    });
    localStorage.setItem(key, '1');
  }, [ready, checkIns, checkOuts]);
}

/**
 * Compute urgency for a check-in/out item based on current time.
 * Check-in default 14:00, check-out default 11:00 (Vietnam time).
 */
export function getReminderUrgency(type: 'in' | 'out'): 'normal' | 'urgent' {
  const now = new Date();
  const hour = now.getHours();
  const minute = now.getMinutes();
  const currentMinutes = hour * 60 + minute;
  const threshold = type === 'in' ? 14 * 60 : 11 * 60;
  return currentMinutes > threshold ? 'urgent' : 'normal';
}
