import { useEffect, useState, useMemo } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { dashboardApi, bookingsApi, roomsApi, icalApi } from '@/lib/db';
import { formatLocalDateString } from '@/lib/pricing';
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Calendar } from '@/components/ui/calendar';
import { DateRange } from 'react-day-picker';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from '@/components/ui/alert-dialog';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Badge } from '@/components/ui/badge';
import { Skeleton } from '@/components/ui/skeleton';
import {
  BedDouble,
  Bike,
  ClipboardList,
  LogIn,
  LogOut,
  ArrowRight,
  X,
  CalendarDays,
  Check,
  XCircle,
  Plus,
  AlertTriangle,
} from 'lucide-react';
import { formatCurrency, formatDate, bookingStatusLabels } from '@/lib/constants';
import { useToast } from '@/hooks/use-toast';
import { useCheckInOutReminder } from '@/hooks/useCheckInOutReminder';
import { cn } from '@/lib/utils';
import { OtaBadge } from '@/components/OtaBadge';
import { computeRoomSuggestions, type SuggestBooking, type SuggestRoom } from '@/lib/roomSuggestions';
import { bookingBlocksCalendarNight, isLateCheckOutOnDate, checkOutTimeOf, isEarlyCheckInOnDate, checkInTimeOf, addOneDay } from '@/lib/calendarAvailability';
import { Sparkles } from 'lucide-react';



interface DashboardStats {
  totalRooms: number;
  availableRooms: number;
  totalMotorbikes: number;
  availableMotorbikes: number;
  pendingBookings: number;
  activeBookings: number;
}

interface TodayBooking {
  id: string;
  guest_name: string;
  guest_phone: string;
  check_in_date: string;
  check_out_date: string;
  status: string;
  room_number?: string;
  total_amount: number;
  notes?: string | null;
}

interface Room {
  id: string;
  room_number: string;
  room_type_id: string | null;
  room_type_name?: string;
  status: string;
}

interface RoomBookingInfo {
  guestName: string;
  checkInDate: string;
  checkOutDate: string;
  status: string;
  bookingId: string;
  notes?: string | null;
  roomLocked?: number;
}



interface LateCheckOutInfo {
  guestName: string;
  date: string;
  time: string;
}

interface EarlyCheckInInfo {
  guestName: string;
  date: string;
  time: string;
}

interface RoomAvailability extends Room {
  isBooked: boolean;
  isPastBooking?: boolean;
  lateCheckOuts?: LateCheckOutInfo[];
  earlyCheckIns?: EarlyCheckInInfo[];
  bookings: RoomBookingInfo[]; // All bookings for this room in the selected period
}


export default function Dashboard() {
  const [stats, setStats] = useState<DashboardStats | null>(null);
  const [checkInToday, setCheckInToday] = useState<TodayBooking[]>([]);
  const [checkOutToday, setCheckOutToday] = useState<TodayBooking[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [dateRange, setDateRange] = useState<DateRange | undefined>({
    from: new Date(),
    to: undefined,
  });
  const [roomAvailability, setRoomAvailability] = useState<RoomAvailability[]>([]);
  const [isLoadingRooms, setIsLoadingRooms] = useState(false);
  const [selectedRoom, setSelectedRoom] = useState<RoomAvailability | null>(null);
  const [suggestRooms, setSuggestRooms] = useState<SuggestRoom[]>([]);
  const [suggestBookings, setSuggestBookings] = useState<SuggestBooking[]>([]);
  const { toast } = useToast();
  const navigate = useNavigate();
  const [attachingExtId, setAttachingExtId] = useState<string | null>(null);

  const handleAttachExternal = async (syntheticId: string) => {
    const extId = syntheticId.startsWith('ext-') ? syntheticId.slice(4) : syntheticId;
    setAttachingExtId(syntheticId);
    try {
      const res: any = await icalApi.attachExternalBooking(extId);
      const bookingId = res?.bookingId || res?.data?.bookingId;
      if (!bookingId) throw new Error('missing bookingId');
      toast({ title: 'Đã tạo booking', description: 'Bạn có thể chỉnh sửa thông tin khách và giá.' });
      setSelectedRoom(null);
      navigate(`/bookings/${bookingId}`);
    } catch (e) {
      toast({ variant: 'destructive', title: 'Lỗi', description: 'Không thể chuyển block OTA thành booking' });
    } finally {
      setAttachingExtId(null);
    }
  };


  // Morning reminder toast (once per day) for today's check-ins/check-outs
  useCheckInOutReminder(checkInToday, checkOutToday, !isLoading);


  const fetchData = async () => {
    try {
      const [statsRes, todayRes] = await Promise.all([
        dashboardApi.getStats(),
        dashboardApi.getToday(),
      ]);
      
      if (statsRes.data) {
        setStats({
          totalRooms: statsRes.data.rooms?.total || 0,
          availableRooms: statsRes.data.rooms?.available || 0,
          totalMotorbikes: statsRes.data.motorbikes?.total || 0,
          availableMotorbikes: statsRes.data.motorbikes?.available || 0,
          pendingBookings: statsRes.data.pendingBookings || 0,
          activeBookings: statsRes.data.activeBookings || 0,
        });
      }
      
      if (todayRes.data) {
        setCheckInToday(todayRes.data.checkIns || []);
        setCheckOutToday(todayRes.data.checkOuts || []);
      }

    } catch (error) {
      console.error('Error fetching dashboard data:', error);
      toast({ variant: 'destructive', title: 'Lỗi', description: 'Không thể tải dữ liệu dashboard' });
    } finally {
      setIsLoading(false);
    }
  };

  const fetchRoomAvailability = async (dates: Date[]) => {
    setIsLoadingRooms(true);
    try {
      // Get unique months for the selected dates using local timezone
      const months = [...new Set(dates.map(d => {
        const year = d.getFullYear();
        const month = String(d.getMonth() + 1).padStart(2, '0');
        return `${year}-${month}`;
      }))];
      
      // Fetch rooms, calendar for all months, AND all external OTA bookings (fallback nguồn thứ 2)
      const [roomsRes, externalRes, ...calendarResponses] = await Promise.all([
        roomsApi.getAll(),
        icalApi.getExternalBookings().catch(() => ({ data: [] as any[] })),
        ...months.map(month => dashboardApi.getCalendar(month)),
      ]);

      const rooms = roomsRes.data || [];
      
      // Dedupe bookings by ID since we might fetch overlapping months
      const bookingsMap = new Map<string, any>();
      const allBookingRooms: Array<{ booking_id: string; room_id: string; room_number: string }> = [];
      const externalMap = new Map<string, any>();
      calendarResponses.forEach(res => {
        (res.data?.bookings || []).forEach((b: any) => {
          if (b.id && !bookingsMap.has(b.id)) {
            bookingsMap.set(b.id, b);
          }
        });
        // Collect booking_rooms (additional rooms)
        (res.data?.bookingRooms || []).forEach((br: any) => {
          allBookingRooms.push(br);
        });
        // Collect external OTA bookings
        (res.data?.externalBookings || []).forEach((eb: any) => {
          if (eb.id && !externalMap.has(eb.id)) externalMap.set(eb.id, eb);
        });
      });
      // Fallback / bổ sung từ endpoint iCal (đảm bảo có OTA block ngay cả khi
      // /dashboard/calendar chưa được cập nhật hoặc bỏ sót ngày ngoài tháng).
      ((externalRes as any)?.data || []).forEach((eb: any) => {
        if (eb.id && !externalMap.has(eb.id)) externalMap.set(eb.id, eb);
      });
      const allBookings = Array.from(bookingsMap.values());
      // Dedupe bookingRooms
      const brSet = new Set<string>();
      const uniqueBookingRooms = allBookingRooms.filter(br => {
        const key = `${br.booking_id}_${br.room_id}`;
        if (brSet.has(key)) return false;
        brSet.add(key);
        return true;
      });

      // For multi-date selection, find rooms available on ALL selected dates
      const dateStrings = dates.map(d => formatLocalDateString(d));
      
      // Helper to normalize date string to YYYY-MM-DD format
      const normalizeDate = (dateStr: string): string => {
        if (!dateStr) return '';
        return dateStr.substring(0, 10); // Take only YYYY-MM-DD part
      };
      
      // Build a map: room_id -> list of bookings that use this room (main or additional)
      const roomBookingsMap = new Map<string, Array<{ booking: any; isAdditional: boolean }>>();
      
      // Main room assignments
      allBookings.forEach((b: any) => {
        if (b.room_id) {
          if (!roomBookingsMap.has(b.room_id)) roomBookingsMap.set(b.room_id, []);
          roomBookingsMap.get(b.room_id)!.push({ booking: b, isAdditional: false });
        }
      });
      
      // Additional room assignments from booking_rooms
      uniqueBookingRooms.forEach((br) => {
        const booking = bookingsMap.get(br.booking_id);
        if (booking) {
          if (!roomBookingsMap.has(br.room_id)) roomBookingsMap.set(br.room_id, []);
          roomBookingsMap.get(br.room_id)!.push({ booking, isAdditional: true });
        }
      });

      // External OTA bookings — synthesize as pending bookings so UI marks room as booked
      // và hiển thị badge OTA. Bỏ qua external đã có booking nội bộ tương ứng (tránh nhân đôi).
      Array.from(externalMap.values()).forEach((eb: any) => {
        if (!eb.room_id) return;
        if (eb.booking_id && bookingsMap.has(eb.booking_id)) return;
        const source = eb.source_name || 'OTA';
        const synthetic = {
          id: `ext-${eb.id}`,
          room_id: eb.room_id,
          guest_name: eb.summary || `Bị chặn (${source})`,
          check_in_date: eb.check_in_date,
          check_out_date: eb.check_out_date,
          status: 'pending',
          notes: `[OTA] ${source}`,
          room_locked: 0,
          isExternal: true,
        };
        if (!roomBookingsMap.has(eb.room_id)) roomBookingsMap.set(eb.room_id, []);
        roomBookingsMap.get(eb.room_id)!.push({ booking: synthetic, isAdditional: false });
      });


      // Mỗi ngày được chọn đại diện cho một đêm tiêu chuẩn 14:00 → 11:00 hôm sau.
      // Phải xét cả giờ để booking nhận sớm/trả muộn chặn đúng đêm liền kề.
      const availability: RoomAvailability[] = rooms.map((room: any) => {
        const roomEntries = roomBookingsMap.get(room.id) || [];
        
        // Find ALL active bookings (pending/checked_in) on any of the selected dates
        const activeBookings = roomEntries.filter(({ booking: b }) => {
          if (!['pending', 'checked_in'].includes(b.status)) return false;
          return dateStrings.some(dateStr => bookingBlocksCalendarNight(b, dateStr));
        });

        // Find ALL past bookings (checked_out) on any of the selected dates for display
        const pastBookings = roomEntries.filter(({ booking: b }) => {
          if (b.status !== 'checked_out') return false;
          return dateStrings.some(dateStr => bookingBlocksCalendarNight(b, dateStr));
        });

        // Combine all bookings for this room
        const allRoomBookings: RoomBookingInfo[] = [
          ...activeBookings.map(({ booking: b }) => ({
            bookingId: b.id,
            guestName: b.guest_name,
            checkInDate: normalizeDate(b.check_in_date),
            checkOutDate: normalizeDate(b.check_out_date),
            status: b.status,
            notes: b.notes,
            roomLocked: Number(b.room_locked) || 0,
          })),
          ...pastBookings.map(({ booking: b }) => ({
            bookingId: b.id,
            guestName: b.guest_name,
            checkInDate: normalizeDate(b.check_in_date),
            checkOutDate: normalizeDate(b.check_out_date),
            status: b.status,
            notes: b.notes,
            roomLocked: Number(b.room_locked) || 0,
          })),
        ].sort((a, b) => a.checkInDate.localeCompare(b.checkInDate));



        // Khoảng ngày cần soi cảnh báo: các đêm đang chọn + ngày trả phòng (đêm cuối + 1)
        // Ví dụ chọn 4→5: đêm là ngày 4, nhưng khách nhận sớm 02:00 ngày 5 vẫn chiếm đêm 4.
        const warningDates = Array.from(
          new Set(dateStrings.flatMap((d) => [d, addOneDay(d)]))
        );

        // Trả phòng trễ (sau 11:00) → cảnh báo riêng
        const lateCheckOuts: LateCheckOutInfo[] = [];
        const earlyCheckIns: EarlyCheckInInfo[] = [];
        const seenLate = new Set<string>();
        const seenEarly = new Set<string>();
        [...activeBookings, ...pastBookings].forEach(({ booking: b }) => {
          warningDates.forEach((dateStr) => {
            if (isLateCheckOutOnDate(b, dateStr) && !seenLate.has(`${b.id}_${dateStr}`)) {
              seenLate.add(`${b.id}_${dateStr}`);
              lateCheckOuts.push({
                guestName: b.guest_name || 'Khách',
                date: dateStr,
                time: checkOutTimeOf(b),
              });
            }
            if (isEarlyCheckInOnDate(b, dateStr) && !seenEarly.has(`${b.id}_${dateStr}`)) {
              seenEarly.add(`${b.id}_${dateStr}`);
              earlyCheckIns.push({
                guestName: b.guest_name || 'Khách',
                date: dateStr,
                time: checkInTimeOf(b),
              });
            }
          });
        });


        return {
          id: room.id,
          room_number: room.room_number,
          room_type_id: room.room_type_id,
          room_type_name: room.room_type_name,
          status: room.status,
          isBooked: activeBookings.length > 0,
          isPastBooking: pastBookings.length > 0 && activeBookings.length === 0,
          lateCheckOuts,
          earlyCheckIns,
          bookings: allRoomBookings,
        };
      });
      setRoomAvailability(availability);

      // Build data for suggestion engine
      const sBookings: SuggestBooking[] = [];
      allBookings.forEach((b: any) => {
        if (!b.room_id) return;
        const additional = uniqueBookingRooms
          .filter((br) => br.booking_id === b.id)
          .map((br) => br.room_id);
        sBookings.push({
          id: b.id,
          room_id: b.room_id,
          check_in_date: normalizeDate(b.check_in_date),
          check_out_date: normalizeDate(b.check_out_date),
          check_in_time: b.check_in_time,
          check_out_time: b.check_out_time,
          status: b.status,
          additional_room_ids: additional,
        });
      });
      // Treat external OTA blocks as active bookings
      Array.from(externalMap.values()).forEach((eb: any) => {
        if (!eb.room_id) return;
        sBookings.push({
          id: `ext-${eb.id}`,
          room_id: eb.room_id,
          check_in_date: normalizeDate(eb.check_in_date),
          check_out_date: normalizeDate(eb.check_out_date),
          status: 'pending',
        });
      });
      setSuggestBookings(sBookings);
      setSuggestRooms(
        rooms
          .filter((r: any) => r.status === 'available') // loại phòng bảo trì/không hoạt động
          .map((r: any) => ({
            id: r.id,
            room_number: r.room_number,
            room_type: r.room_type_name ? { name: r.room_type_name, base_price: 0 } : null,
          }))
      );
    } catch (error) {
      console.error('Error fetching room availability:', error);
    } finally {
      setIsLoadingRooms(false);
    }
  };

  // Generate array of dates from range
  // When a range is selected (from-to), treat it as check-in/check-out:
  // - "from" is check-in date, "to" is check-out date
  // - Only the nights from "from" to "to - 1" are occupied
  // This matches hotel logic: checkout at 11 AM, check-in at 2 PM on same day is OK
  const selectedDatesFromRange = useMemo(() => {
    if (!dateRange?.from) return [];
    if (!dateRange.to) return [dateRange.from];
    
    const dates: Date[] = [];
    const current = new Date(dateRange.from);
    const end = new Date(dateRange.to);
    
    // Exclude the last day (checkout day) - room is free after 11 AM
    while (current < end) {
      dates.push(new Date(current));
      current.setDate(current.getDate() + 1);
    }
    // If from === to (same day selected), include that day
    if (dates.length === 0) {
      dates.push(new Date(dateRange.from));
    }
    return dates;
  }, [dateRange]);

  // Gợi ý phòng tối ưu cho khoảng ngày đang chọn
  // Nếu chỉ chọn 1 ngày (from) → coi như ở 1 đêm (from → from+1) để vẫn gợi ý được.
  const roomSuggestions = useMemo(() => {
    if (!dateRange?.from) return null;
    const from = dateRange.from;
    const to = dateRange.to && dateRange.to > dateRange.from
      ? dateRange.to
      : new Date(from.getFullYear(), from.getMonth(), from.getDate() + 1);
    const checkIn = formatLocalDateString(from);
    const checkOut = formatLocalDateString(to);
    if (checkIn >= checkOut) return null;
    if (suggestRooms.length === 0) return null;
    return computeRoomSuggestions(suggestRooms, suggestBookings, checkIn, checkOut, { maxCombos: 3 });
  }, [dateRange, suggestRooms, suggestBookings]);

  useEffect(() => {
    if (selectedDatesFromRange.length > 0) {
      fetchRoomAvailability(selectedDatesFromRange);
    }
  }, [selectedDatesFromRange]);

  const handleCheckIn = async (bookingId: string) => {
    try {
      const { error } = await bookingsApi.checkIn(bookingId);
      if (error) throw error;
      toast({ title: 'Thành công', description: 'Đã check-in khách hàng' });
      fetchData();
    } catch (error) {
      toast({ variant: 'destructive', title: 'Lỗi', description: 'Không thể check-in' });
    }
  };

  const handleCancelBooking = async (bookingId: string) => {
    try {
      const { error } = await bookingsApi.update(bookingId, { status: 'cancelled' });
      if (error) throw error;
      toast({ title: 'Thành công', description: 'Đã hủy booking' });
      fetchData();
    } catch (error) {
      toast({ variant: 'destructive', title: 'Lỗi', description: 'Không thể hủy booking' });
    }
  };

  const handleCheckOut = async (bookingId: string) => {
    try {
      const { error } = await bookingsApi.checkOut(bookingId);
      if (error) throw error;
      toast({ title: 'Thành công', description: 'Đã check-out khách hàng' });
      fetchData();
    } catch (error) {
      toast({ variant: 'destructive', title: 'Lỗi', description: 'Không thể check-out' });
    }
  };

  useEffect(() => {
    fetchData();
  }, []);

  if (isLoading) {
    return (
      <div className="space-y-4 md:space-y-6">
        <h1 className="text-2xl md:text-3xl font-bold">Tổng quan</h1>
        <div className="grid grid-cols-2 gap-2 md:gap-4 lg:grid-cols-4">
          {[1, 2, 3, 4].map((i) => (<Skeleton key={i} className="h-20 md:h-32" />))}
        </div>
      </div>
    );
  }

  const availableRoomsCount = roomAvailability.filter(r => !r.isBooked && !r.isPastBooking && r.status === 'available').length;
  const bookedRoomsCount = roomAvailability.filter(r => r.isBooked).length;
  const pastBookedRoomsCount = roomAvailability.filter(r => r.isPastBooking && !r.isBooked).length;
  const maintenanceRoomsCount = roomAvailability.filter(r => r.status === 'maintenance').length;
  const lateCheckOutRoomsCount = roomAvailability.filter(r => (r.lateCheckOuts?.length || 0) > 0).length;
  const earlyCheckInRoomsCount = roomAvailability.filter(r => (r.earlyCheckIns?.length || 0) > 0).length;

  return (
    <div className="space-y-4 md:space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
        <h1 className="text-2xl md:text-3xl font-bold">Tổng quan</h1>
        <div className="flex items-center gap-3">
          <p className="text-sm md:text-base text-muted-foreground hidden sm:block">
            {new Date().toLocaleDateString('vi-VN', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })}
          </p>
          <Button asChild>
            <Link to="/bookings/new">
              <Plus className="h-4 w-4 mr-2" />
              Booking nhanh
            </Link>
          </Button>
        </div>
      </div>

      {/* Stats Cards */}
      <div className="grid grid-cols-2 gap-2 md:gap-4 lg:grid-cols-4">
        <Card className="border-l-4 border-l-primary">
          <CardHeader className="flex flex-row items-center justify-between p-3 md:p-6 pb-1 md:pb-2">
            <CardTitle className="text-xs md:text-sm font-medium text-muted-foreground">Phòng trống</CardTitle>
            <BedDouble className="h-4 w-4 md:h-5 md:w-5 text-primary" />
          </CardHeader>
          <CardContent className="p-3 md:p-6 pt-0">
            <div className="text-xl md:text-3xl font-bold">{stats?.availableRooms}<span className="text-sm md:text-lg text-muted-foreground">/{stats?.totalRooms}</span></div>
          </CardContent>
        </Card>

        <Card className="border-l-4 border-l-secondary">
          <CardHeader className="flex flex-row items-center justify-between p-3 md:p-6 pb-1 md:pb-2">
            <CardTitle className="text-xs md:text-sm font-medium text-muted-foreground">Xe máy sẵn sàng</CardTitle>
            <Bike className="h-4 w-4 md:h-5 md:w-5 text-secondary" />
          </CardHeader>
          <CardContent className="p-3 md:p-6 pt-0">
            <div className="text-xl md:text-3xl font-bold">{stats?.availableMotorbikes}<span className="text-sm md:text-lg text-muted-foreground">/{stats?.totalMotorbikes}</span></div>
          </CardContent>
        </Card>

        <Card className="border-l-4 border-l-yellow-500">
          <CardHeader className="flex flex-row items-center justify-between p-3 md:p-6 pb-1 md:pb-2">
            <CardTitle className="text-xs md:text-sm font-medium text-muted-foreground">Chờ nhận phòng</CardTitle>
            <ClipboardList className="h-4 w-4 md:h-5 md:w-5 text-yellow-500" />
          </CardHeader>
          <CardContent className="p-3 md:p-6 pt-0">
            <div className="text-xl md:text-3xl font-bold">{stats?.pendingBookings}</div>
          </CardContent>
        </Card>

        <Card className="border-l-4 border-l-green-500">
          <CardHeader className="flex flex-row items-center justify-between p-3 md:p-6 pb-1 md:pb-2">
            <CardTitle className="text-xs md:text-sm font-medium text-muted-foreground">Đang ở</CardTitle>
            <BedDouble className="h-4 w-4 md:h-5 md:w-5 text-green-500" />
          </CardHeader>
          <CardContent className="p-3 md:p-6 pt-0">
            <div className="text-xl md:text-3xl font-bold">{stats?.activeBookings}</div>
          </CardContent>
        </Card>
      </div>

      {/* Motorbike Demand Section */}
      <MotorbikeDemandCard stats={stats} />

      {/* Calendar and Room Availability */}
      <div className="grid gap-4 md:gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader className="p-4 md:p-6">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <CalendarDays className="h-5 w-5 text-primary" />
                <CardTitle className="text-base md:text-lg">Lịch tổng quan</CardTitle>
              </div>
              {dateRange?.from && (
                <Button 
                  variant="ghost" 
                  size="sm" 
                  onClick={() => setDateRange({ from: new Date(), to: undefined })}
                  className="text-xs"
                >
                  <X className="h-4 w-4 mr-1" />
                  Đặt lại
                </Button>
              )}
            </div>
            {/* Selection status message */}
            {dateRange?.from && !dateRange?.to && (
              <div className="mt-2 p-2 bg-primary/10 rounded-md border border-primary/20">
                <p className="text-sm text-primary font-medium">
                  📅 Ngày bắt đầu: {dateRange.from.toLocaleDateString('vi-VN')}
                </p>
                <p className="text-xs text-muted-foreground mt-1">
                  👆 Chọn ngày kết thúc trên lịch
                </p>
              </div>
            )}
            {dateRange?.from && dateRange?.to && (
              <div className="mt-2 p-2 bg-green-500/10 rounded-md border border-green-500/20">
                <p className="text-sm text-green-700 dark:text-green-400 font-medium">
                  ✅ Khoảng thời gian: {dateRange.from.toLocaleDateString('vi-VN')} → {dateRange.to.toLocaleDateString('vi-VN')}
                </p>
                <p className="text-xs text-muted-foreground mt-1">
                  ({selectedDatesFromRange.length} ngày)
                </p>
              </div>
            )}
          </CardHeader>
          <CardContent className="p-2 md:p-6 pt-0 space-y-4">
            <div className="flex justify-center">
              <Calendar
                mode="range"
                selected={dateRange}
                onSelect={setDateRange}
                className="rounded-md border pointer-events-auto"
                numberOfMonths={1}
              />
            </div>

            {/* Gợi ý phòng tối ưu cho khoảng ngày đã chọn */}
            {roomSuggestions && (
              <div className="rounded-lg border bg-muted/30 p-3 space-y-2">
                <div className="flex items-center gap-2">
                  <Sparkles className="h-4 w-4 text-primary" />
                  <p className="font-semibold text-sm">Gợi ý phòng tối ưu</p>
                </div>
                <p className="text-[11px] text-muted-foreground">
                  Ưu tiên phòng lấp sát booking đã có để giảm ngày trống xen kẽ.
                </p>
                {roomSuggestions.rankedSingles.length > 0 ? (
                  (() => {
                    // Nhóm gợi ý theo loại phòng, giữ thứ tự ưu tiên (index nhỏ = tối ưu hơn)
                    const groups = new Map<string, typeof roomSuggestions.rankedSingles>();
                    roomSuggestions.rankedSingles.forEach((r) => {
                      const typeName = (r.room as any).room_types?.name || (r.room as any).room_type?.name || 'Khác';
                      if (!groups.has(typeName)) groups.set(typeName, [] as any);
                      groups.get(typeName)!.push(r);
                    });
                    const bestId = roomSuggestions.rankedSingles[0]?.room.id;
                    const ci = formatLocalDateString(dateRange!.from!);
                    const co = formatLocalDateString(
                      dateRange!.to && dateRange!.to > dateRange!.from!
                        ? dateRange!.to
                        : new Date(dateRange!.from!.getFullYear(), dateRange!.from!.getMonth(), dateRange!.from!.getDate() + 1)
                    );
                    return (
                      <div className="space-y-2">
                        {Array.from(groups.entries()).map(([typeName, list]) => (
                          <div key={typeName} className="space-y-1">
                            <p className="text-[11px] font-medium text-muted-foreground uppercase tracking-wide">
                              {typeName} ({list.length})
                            </p>
                            <div className="flex flex-wrap gap-2">
                              {list.slice(0, 8).map((r) => {
                                const isBest = r.room.id === bestId;
                                return (
                                  <Link
                                    key={r.room.id}
                                    to={`/bookings/new?room_id=${r.room.id}&check_in=${ci}&check_out=${co}`}
                                    title={isBest ? 'Tối ưu nhất — bấm để đặt' : 'Bấm để đặt phòng này'}
                                    className={cn(
                                      "px-2.5 py-1.5 rounded-lg border-2 text-xs hover:shadow-md transition",
                                      isBest
                                        ? "border-primary bg-primary/10 font-semibold"
                                        : "border-green-300 bg-green-50 dark:bg-green-950"
                                    )}
                                  >
                                    {isBest && '⭐ '}P.{r.room.room_number}
                                  </Link>
                                );
                              })}
                            </div>
                          </div>
                        ))}
                      </div>
                    );
                  })()
                ) : roomSuggestions.combos.length > 0 ? (
                  <div className="space-y-1.5">
                    <p className="text-[11px] text-muted-foreground">
                      Không có phòng trống nguyên kỳ. Gợi ý đổi phòng giữa kỳ:
                    </p>
                    {roomSuggestions.combos.map((c, idx) => (
                      <div
                        key={`${c.roomA.id}-${c.roomB.id}-${c.splitDate}`}
                        className={cn(
                          "p-2 rounded-md border text-xs flex items-center gap-1.5 flex-wrap",
                          idx === 0 ? "border-primary bg-primary/10" : "bg-background"
                        )}
                      >
                        {idx === 0 && <span>⭐</span>}
                        <Badge variant="secondary" className="text-[10px]">P.{c.roomA.room_number}</Badge>
                        <span className="text-muted-foreground">
                          → {formatDate(c.splitDate)}
                        </span>
                        <ArrowRight className="h-3 w-3" />
                        <Badge variant="secondary" className="text-[10px]">P.{c.roomB.room_number}</Badge>
                      </div>
                    ))}
                  </div>
                ) : (
                  <p className="text-xs text-muted-foreground">
                    Không tìm thấy phòng phù hợp.
                  </p>
                )}
              </div>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="p-4 md:p-6">
            <div className="flex items-center gap-2">
              <BedDouble className="h-5 w-5 text-primary" />
              <CardTitle className="text-base md:text-lg">
                Trạng thái phòng {dateRange?.from && dateRange?.to
                  ? `(${dateRange.from.toLocaleDateString('vi-VN')} - ${dateRange.to.toLocaleDateString('vi-VN')})`
                  : dateRange?.from
                  ? `- ${dateRange.from.toLocaleDateString('vi-VN')}`
                  : '- Hôm nay'}
              </CardTitle>
            </div>
            <div className="flex flex-wrap gap-2 md:gap-4 mt-2 text-xs md:text-sm">
              <div className="flex items-center gap-1"><div className="w-3 h-3 rounded-full bg-green-500"></div><span>Trống ({availableRoomsCount})</span></div>
              <div className="flex items-center gap-1"><div className="w-3 h-3 rounded-full bg-red-500"></div><span>Đã đặt ({bookedRoomsCount})</span></div>
              {pastBookedRoomsCount > 0 && <div className="flex items-center gap-1"><div className="w-3 h-3 rounded-full bg-blue-400"></div><span>Đã trả ({pastBookedRoomsCount})</span></div>}
              {lateCheckOutRoomsCount > 0 && <div className="flex items-center gap-1"><div className="w-3 h-3 rounded-full bg-amber-500"></div><span>Trả trễ ({lateCheckOutRoomsCount})</span></div>}
              {earlyCheckInRoomsCount > 0 && <div className="flex items-center gap-1"><div className="w-3 h-3 rounded-full bg-sky-500"></div><span>Nhận sớm ({earlyCheckInRoomsCount})</span></div>}
              {maintenanceRoomsCount > 0 && <div className="flex items-center gap-1"><div className="w-3 h-3 rounded-full bg-gray-400"></div><span>Bảo trì ({maintenanceRoomsCount})</span></div>}
            </div>
          </CardHeader>
          <CardContent className="p-4 md:p-6 pt-0">
            {isLoadingRooms ? (
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">{[1,2,3,4,5,6].map(i => <Skeleton key={i} className="h-16" />)}</div>
            ) : roomAvailability.length === 0 ? (
              <p className="text-muted-foreground text-center py-8">Chưa có phòng nào được thiết lập</p>
            ) : (
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                {roomAvailability.map((room) => {
                  const hasMultipleBookings = room.bookings.length > 1;
                  const hasLocked = room.bookings.some(b => Number(b.roomLocked) === 1);
                  const lateOuts = room.lateCheckOuts || [];
                  const hasLateCheckOut = lateOuts.length > 0 && room.status !== 'maintenance';
                  const earlyIns = room.earlyCheckIns || [];
                  const hasEarlyCheckIn = earlyIns.length > 0 && room.status !== 'maintenance';
                  const earlyTitle = earlyIns
                    .map(l => `Nhận sớm ${l.time} ngày ${l.date.split('-').reverse().join('/')} (${l.guestName})`)
                    .join(' • ');
                  const lateTitle = lateOuts
                    .map(l => `Trả trễ ${l.time} ngày ${l.date.split('-').reverse().join('/')} (${l.guestName})`)
                    .join(' • ');
                  
                  return (
                    <div 
                      key={room.id} 
                      className={cn("p-2 md:p-3 rounded-lg border-2 transition-colors cursor-pointer hover:shadow-md",
                        room.status === 'maintenance' ? "border-gray-300 bg-gray-100 dark:bg-gray-800" :
                        hasLateCheckOut ? "border-amber-400 bg-amber-50 dark:bg-amber-950" :
                        hasEarlyCheckIn ? "border-sky-400 bg-sky-50 dark:bg-sky-950" :
                        room.isBooked ? "border-red-300 bg-red-50 dark:bg-red-950" :
                        room.isPastBooking ? "border-blue-300 bg-blue-50 dark:bg-blue-950" :
                        "border-green-300 bg-green-50 dark:bg-green-950"
                      )}
                      onClick={() => room.bookings.length > 0 && setSelectedRoom(room)}
                    >
                      <div className="flex items-center justify-between mb-1">
                        <span className="font-bold text-sm md:text-base flex items-center gap-1">
                          P.{room.room_number}
                          {hasLocked && (
                            <span title="Phòng yêu cầu - không được đổi" className="text-amber-600">🔒</span>
                          )}
                        </span>
                        <div className="flex items-center gap-1">
                          {hasMultipleBookings && (
                            <Badge variant="secondary" className="text-[10px] px-1 py-0">
                              {room.bookings.length}
                            </Badge>
                          )}
                          {room.status === 'maintenance' ? <XCircle className="h-4 w-4 text-gray-500" /> :
                           hasLateCheckOut ? <AlertTriangle className="h-4 w-4 text-amber-600" /> :
                           hasEarlyCheckIn ? <AlertTriangle className="h-4 w-4 text-sky-600" /> :
                           room.isBooked ? <XCircle className="h-4 w-4 text-red-500" /> :
                           room.isPastBooking ? <Check className="h-4 w-4 text-blue-500" /> :
                           <Check className="h-4 w-4 text-green-500" />}
                        </div>
                      </div>

                      <p className="text-xs text-muted-foreground truncate">{room.room_type_name || 'Chưa phân loại'}</p>

                      {hasLateCheckOut && (
                        <div title={lateTitle} className="mt-1 text-[10px] font-medium text-amber-700 dark:text-amber-400 flex items-start gap-1">
                          <AlertTriangle className="h-3 w-3 mt-[1px] shrink-0" />
                          <span className="truncate">
                            Trả trễ {lateOuts[0].time} ngày {lateOuts[0].date.split('-').reverse().join('/')}
                            {lateOuts.length > 1 ? ` +${lateOuts.length - 1}` : ''}
                          </span>
                        </div>
                      )}
                      
                      {hasEarlyCheckIn && (
                        <div title={earlyTitle} className="mt-1 text-[10px] font-medium text-sky-700 dark:text-sky-400 flex items-start gap-1">
                          <AlertTriangle className="h-3 w-3 mt-[1px] shrink-0" />
                          <span className="truncate">
                            Nhận sớm {earlyIns[0].time} ngày {earlyIns[0].date.split('-').reverse().join('/')}
                            {earlyIns.length > 1 ? ` +${earlyIns.length - 1}` : ''}
                          </span>
                        </div>
                      )}

                      {/* Show bookings summary */}
                      {room.bookings.length > 0 && (
                        <div className="mt-1 space-y-0.5">
                          {room.bookings.slice(0, 2).map((booking) => (
                            <div
                              key={booking.bookingId}
                              className={cn(
                                "text-[10px] truncate flex items-center gap-1",
                                booking.status === 'checked_out'
                                  ? "text-blue-600 dark:text-blue-400"
                                  : "text-red-600 dark:text-red-400"
                              )}
                            >
                              <span className="truncate">
                                {booking.guestName}
                                {booking.status === 'checked_out' && ' (đã trả)'}
                              </span>
                              {Number(booking.roomLocked) === 1 && <span title="Phòng yêu cầu">🔒</span>}
                              <OtaBadge notes={booking.notes} />
                            </div>
                          ))}

                          {room.bookings.length > 2 && (
                            <p className="text-[10px] text-muted-foreground">
                              +{room.bookings.length - 2} khác...
                            </p>
                          )}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}

            {/* Room Bookings Dialog */}
            <Dialog open={!!selectedRoom} onOpenChange={(open) => !open && setSelectedRoom(null)}>
              <DialogContent className="max-w-md">
                <DialogHeader>
                  <DialogTitle>
                    Phòng {selectedRoom?.room_number} - {selectedRoom?.room_type_name || 'Chưa phân loại'}
                  </DialogTitle>
                </DialogHeader>
                <div className="space-y-3 max-h-[60vh] overflow-y-auto">
                  {selectedRoom?.bookings.length === 0 ? (
                    <p className="text-muted-foreground text-center py-4">Không có booking</p>
                  ) : (
                    selectedRoom?.bookings.map((booking) => {
                      const isExternal = booking.bookingId.startsWith('ext-');
                      const cls = cn(
                        "block p-3 rounded-lg border transition-colors",
                        isExternal
                          ? "border-purple-200 bg-purple-50 dark:bg-purple-950/50 cursor-default"
                          : "hover:shadow-md " + (
                            booking.status === 'checked_out'
                              ? "border-blue-200 bg-blue-50 dark:bg-blue-950/50 hover:border-blue-400"
                              : booking.status === 'checked_in'
                              ? "border-green-200 bg-green-50 dark:bg-green-950/50 hover:border-green-400"
                              : "border-yellow-200 bg-yellow-50 dark:bg-yellow-950/50 hover:border-yellow-400"
                          )
                      );
                      const inner = (
                        <>
                          <div className="flex items-center justify-between mb-1">
                            <div className="flex items-center gap-1.5 flex-wrap">
                              <span className="font-semibold">{booking.guestName}</span>
                              {Number(booking.roomLocked) === 1 && (
                                <span title="Phòng yêu cầu" className="text-amber-600">🔒</span>
                              )}
                              {(booking as any).linked_booking_id && (
                                <Badge variant="outline" className="text-[10px] px-1 py-0">Combo</Badge>
                              )}
                              <OtaBadge notes={booking.notes} />
                            </div>
                            <Badge
                              variant={
                                isExternal ? 'secondary' :
                                booking.status === 'checked_out' ? 'secondary' :
                                booking.status === 'checked_in' ? 'default' : 'outline'
                              }
                            >
                              {isExternal ? 'Bị chặn (OTA)' : (bookingStatusLabels[booking.status as keyof typeof bookingStatusLabels] || booking.status)}
                            </Badge>
                          </div>
                          <p className="text-sm text-muted-foreground">
                            {formatDate(booking.checkInDate)} → {formatDate(booking.checkOutDate)}
                          </p>
                        </>
                      );
                      return isExternal ? (
                        <div key={booking.bookingId} className={cls}>
                          {inner}
                          <div className="mt-2 flex justify-end">
                            <Button
                              size="sm"
                              variant="outline"
                              disabled={attachingExtId === booking.bookingId}
                              onClick={() => handleAttachExternal(booking.bookingId)}
                            >
                              {attachingExtId === booking.bookingId ? 'Đang tạo...' : 'Chỉnh sửa / Thêm thông tin khách'}
                            </Button>
                          </div>
                        </div>
                      ) : (
                        <Link
                          key={booking.bookingId}
                          to={`/bookings/${booking.bookingId}`}
                          className={cls}
                          onClick={() => setSelectedRoom(null)}
                        >
                          {inner}
                        </Link>
                      );
                    })

                  )}
                </div>
              </DialogContent>
            </Dialog>
          </CardContent>
        </Card>
      </div>



      {/* Today's Check-ins */}
      <Card>
        <CardHeader className="p-4 md:p-6">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <LogIn className="h-5 w-5 text-green-600" />
              <CardTitle className="text-base md:text-lg">Check-in hôm nay ({checkInToday.length})</CardTitle>
            </div>
            <Button variant="ghost" size="sm" asChild>
              <Link to="/bookings" className="text-xs md:text-sm">Xem tất cả<ArrowRight className="ml-1 h-4 w-4" /></Link>
            </Button>
          </div>
        </CardHeader>
        <CardContent className="p-4 md:p-6 pt-0">
          {checkInToday.length === 0 ? (
            <p className="text-muted-foreground text-center py-4">Không có check-in hôm nay</p>
          ) : (
            <div className="space-y-2">
              {checkInToday.map((booking) => (
                <div key={booking.id} className="flex items-center justify-between p-3 rounded-lg bg-muted/50">
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-1.5 flex-wrap"><p className="font-medium truncate">{booking.guest_name}</p><OtaBadge notes={booking.notes} /></div>

                    <p className="text-sm text-muted-foreground">Phòng {booking.room_number || '-'}</p>
                  </div>
                  <div className="flex items-center gap-2">
                    <Badge variant="outline">{bookingStatusLabels[booking.status as keyof typeof bookingStatusLabels] || booking.status}</Badge>
                    <Button size="sm" onClick={() => handleCheckIn(booking.id)}><LogIn className="h-4 w-4" /></Button>
                    <AlertDialog>
                      <AlertDialogTrigger asChild>
                        <Button size="sm" variant="outline" className="text-destructive hover:text-destructive"><X className="h-4 w-4" /></Button>
                      </AlertDialogTrigger>
                      <AlertDialogContent>
                        <AlertDialogHeader>
                          <AlertDialogTitle>Xác nhận hủy booking?</AlertDialogTitle>
                          <AlertDialogDescription>Bạn có chắc muốn hủy booking của {booking.guest_name}?</AlertDialogDescription>
                        </AlertDialogHeader>
                        <AlertDialogFooter>
                          <AlertDialogCancel>Không</AlertDialogCancel>
                          <AlertDialogAction onClick={() => handleCancelBooking(booking.id)} className="bg-destructive text-destructive-foreground hover:bg-destructive/90">Hủy booking</AlertDialogAction>
                        </AlertDialogFooter>
                      </AlertDialogContent>
                    </AlertDialog>
                  </div>
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>

      {/* Today's Check-outs */}
      <Card>
        <CardHeader className="p-4 md:p-6">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <LogOut className="h-5 w-5 text-orange-600" />
              <CardTitle className="text-base md:text-lg">Check-out hôm nay ({checkOutToday.length})</CardTitle>
            </div>
          </div>
        </CardHeader>
        <CardContent className="p-4 md:p-6 pt-0">
          {checkOutToday.length === 0 ? (
            <p className="text-muted-foreground text-center py-4">Không có check-out hôm nay</p>
          ) : (
            <div className="space-y-2">
              {checkOutToday.map((booking) => (
                <div key={booking.id} className="flex items-center justify-between p-3 rounded-lg bg-muted/50">
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-1.5 flex-wrap"><p className="font-medium truncate">{booking.guest_name}</p><OtaBadge notes={booking.notes} /></div>

                    <p className="text-sm text-muted-foreground">Phòng {booking.room_number || '-'} • {formatCurrency(booking.total_amount)}</p>
                  </div>
                  <div className="flex items-center gap-2">
                    <Button size="sm" variant="outline" asChild><Link to={`/bookings/${booking.id}`}>Chi tiết</Link></Button>
                    <Button size="sm" onClick={() => handleCheckOut(booking.id)}><LogOut className="h-4 w-4" /></Button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}

// Motorbike Demand Card Component
import { format } from 'date-fns';
import { Bike as BikeIcon } from 'lucide-react';

interface RentalInfo {
  motorbike_id: string;
  motorbike_name: string;
  license_plate: string | null;
  guest_name: string;
  booking_id: string;
  room_number?: string;
  start_date: string;
  end_date: string;
}

function MotorbikeDemandCard({ stats }: { stats: DashboardStats | null }) {
  const [rentals, setRentals] = useState<RentalInfo[]>([]);
  const [isLoading, setIsLoading] = useState(true);

  useEffect(() => {
    let cancelled = false;
    const fetchDemand = async () => {
      setIsLoading(true);
      try {
        // 1 request duy nhất thay cho N+1 (mỗi booking một /bookings/:id)
        const { data } = await dashboardApi.getMotorbikeDemand();
        if (cancelled) return;
        const rows: RentalInfo[] = (data || []).map((r: any) => ({
          motorbike_id: r.motorbike_id,
          motorbike_name: r.motorbike_name || 'Xe',
          license_plate: r.license_plate || null,
          guest_name: r.guest_name,
          booking_id: r.booking_id,
          room_number: r.room_number,
          start_date: (r.start_date || '').substring(0, 10),
          end_date: (r.end_date || '').substring(0, 10),
        }));
        setRentals(rows);
      } catch (error) {
        console.error('Error fetching motorbike demand:', error);
      } finally {
        if (!cancelled) setIsLoading(false);
      }
    };
    fetchDemand();
    return () => { cancelled = true; };
  }, []);


  const totalMotorbikes = stats?.totalMotorbikes || 0;

  return (
    <Card>
      <CardHeader>
        <div className="flex items-center gap-2">
          <BikeIcon className="h-5 w-5 text-primary" />
          <CardTitle className="text-base md:text-lg">Nhu cầu xe máy</CardTitle>
        </div>
        <CardDescription>Tổng xe: {totalMotorbikes} • Đang thuê: {rentals.length}</CardDescription>
      </CardHeader>
      <CardContent>
        {isLoading ? (
          <div className="space-y-2">{[1,2,3].map(i => <Skeleton key={i} className="h-12" />)}</div>
        ) : rentals.length === 0 ? (
          <p className="text-muted-foreground text-center py-4">Không có xe nào đang được thuê</p>
        ) : (
          <div className="space-y-2">
            {(() => {
              // Group by booking to show count
              const grouped = new Map<string, { rentals: typeof rentals; guest_name: string; room_number?: string; start_date: string; end_date: string }>();
              for (const r of rentals) {
                const key = `${r.booking_id}-${r.start_date}-${r.end_date}`;
                if (!grouped.has(key)) {
                  grouped.set(key, { rentals: [], guest_name: r.guest_name, room_number: r.room_number, start_date: r.start_date, end_date: r.end_date });
                }
                grouped.get(key)!.rentals.push(r);
              }
              return [...grouped.entries()].map(([key, group]) => (
                <div key={key} className="p-3 rounded-md bg-muted/50 text-sm space-y-1">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2 min-w-0 flex-1">
                      <BikeIcon className="h-4 w-4 text-primary shrink-0" />
                      <Badge variant="destructive" className="text-xs shrink-0">{group.rentals.length} xe</Badge>
                      <span className="font-medium truncate">{group.guest_name}</span>
                      {group.room_number && <span className="text-xs text-muted-foreground">• P.{group.room_number}</span>}
                    </div>
                    <span className="text-xs text-muted-foreground shrink-0">
                      {formatDate(group.start_date)} → {formatDate(group.end_date)}
                    </span>
                  </div>
                  <div className="flex flex-wrap gap-1.5 pl-6">
                    {group.rentals.map((r, i) => (
                      <span key={i} className="text-xs text-muted-foreground">
                        {r.motorbike_name}{r.license_plate ? ` (${r.license_plate})` : ''}{i < group.rentals.length - 1 ? ',' : ''}
                      </span>
                    ))}
                  </div>
                </div>
              ));
            })()}
          </div>
        )}
      </CardContent>
    </Card>
  );
}
