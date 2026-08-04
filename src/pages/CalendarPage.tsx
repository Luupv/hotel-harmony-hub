import { useEffect, useState } from 'react';
import { dashboardApi, roomsApi, roomTypesApi, bookingsApi } from '@/lib/db';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Skeleton } from '@/components/ui/skeleton';
import { toast } from 'sonner';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
} from '@/components/ui/dialog';
import { ChevronLeft, ChevronRight, BedDouble, CheckCircle2, XCircle, X, Lock } from 'lucide-react';
import { cn } from '@/lib/utils';
import { formatDate } from '@/lib/constants';
import { formatLocalDateString } from '@/lib/pricing';


interface RoomType {
  id: string;
  name: string;
  base_price: number;
}

interface Room {
  id: string;
  room_number: string;
  room_type_id: string | null;
  status: string;
}

interface BookingInfo {
  id: string;
  guest_name: string;
  room_id: string;
  room_number: string;
  status: string;
  check_in_date: string;
  check_in_time?: string | null;
  check_out_date: string;
  check_out_time?: string | null;
}

interface ExternalBookingInfo {
  id: string;
  room_id: string;
  check_in_date: string;
  check_out_date: string;
}

const timePart = (value: string | null | undefined, fallback: string) =>
  value ? String(value).slice(0, 5) : fallback;

const addOneDay = (dateStr: string) => {
  const [year, month, day] = dateStr.split('-').map(Number);
  return formatLocalDateString(new Date(year, month - 1, day + 1));
};

interface DayData {
  date: Date;
  bookedRooms: number;
  totalRooms: number;
  isCurrentMonth: boolean;
  isToday: boolean;
  bookings: BookingInfo[];
  // Room type availability
  roomTypeAvailability: {
    typeId: string;
    typeName: string;
    available: number;
    total: number;
    bookedRooms: string[]; // Room numbers that are booked
    availableRooms: string[]; // Room numbers that are available
  }[];
}

export default function CalendarPage() {
  const [currentDate, setCurrentDate] = useState(new Date());
  const [calendarDays, setCalendarDays] = useState<DayData[]>([]);
  const [totalRooms, setTotalRooms] = useState(0);
  const [isLoading, setIsLoading] = useState(true);
  const [selectedDates, setSelectedDates] = useState<Date[]>([]);
  const [isDialogOpen, setIsDialogOpen] = useState(false);
  const [allRooms, setAllRooms] = useState<Room[]>([]);
  const [isBlockOpen, setIsBlockOpen] = useState(false);
  const [blockRoomIds, setBlockRoomIds] = useState<string[]>([]);
  const [isBlocking, setIsBlocking] = useState(false);

  const vietnameseMonths = [
    'Tháng 1', 'Tháng 2', 'Tháng 3', 'Tháng 4', 'Tháng 5', 'Tháng 6',
    'Tháng 7', 'Tháng 8', 'Tháng 9', 'Tháng 10', 'Tháng 11', 'Tháng 12',
  ];

  const weekDays = ['CN', 'T2', 'T3', 'T4', 'T5', 'T6', 'T7'];

  const fetchCalendarData = async () => {
    setIsLoading(true);
    try {
      const year = currentDate.getFullYear();
      const month = currentDate.getMonth();

      // Get first and last day of calendar view
      const firstDayOfMonth = new Date(year, month, 1);
      const lastDayOfMonth = new Date(year, month + 1, 0);
      const startDate = new Date(firstDayOfMonth);
      startDate.setDate(startDate.getDate() - startDate.getDay());
      const endDate = new Date(lastDayOfMonth);
      endDate.setDate(endDate.getDate() + (6 - endDate.getDay()));

      // Fetch rooms, room types, and bookings
      const [roomsResult, roomTypesResult, calendarResult] = await Promise.all([
        roomsApi.getAll(),
        roomTypesApi.getAll(),
        dashboardApi.getCalendar(`${year}-${String(month + 1).padStart(2, '0')}`),
      ]);

      const rooms: Room[] = (roomsResult.data || []).filter((r: any) => r.status === 'available');
      const roomTypes: RoomType[] = roomTypesResult.data || [];
      const bookings: BookingInfo[] = calendarResult.data?.bookings || [];
      const bookingRooms: Array<{ booking_id: string; room_id: string; room_number: string }> = calendarResult.data?.bookingRooms || [];
      const externalBookings: ExternalBookingInfo[] = calendarResult.data?.externalBookings || [];

      // Build a map: room_id -> Set of booking IDs that occupy it
      const roomToBookingIds = new Map<string, Set<string>>();
      bookings.forEach(b => {
        if (b.room_id) {
          if (!roomToBookingIds.has(b.room_id)) roomToBookingIds.set(b.room_id, new Set());
          roomToBookingIds.get(b.room_id)!.add(b.id);
        }
      });
      // Additional rooms
      bookingRooms.forEach(br => {
        if (!roomToBookingIds.has(br.room_id)) roomToBookingIds.set(br.room_id, new Set());
        roomToBookingIds.get(br.room_id)!.add(br.booking_id);
      });

      // Build booking map for quick lookup
      const bookingMap = new Map<string, BookingInfo>();
      bookings.forEach(b => bookingMap.set(b.id, b));

      const roomCount = rooms.length;
      setTotalRooms(roomCount);
      setAllRooms(rooms);

      // Build calendar days
      const days: DayData[] = [];
      const today = new Date();
      today.setHours(0, 0, 0, 0);

      for (let d = new Date(startDate); d <= endDate; d.setDate(d.getDate() + 1)) {
        const currentDay = new Date(d);
        const dateStr = formatLocalDateString(currentDay);

        // Mỗi ô lịch đại diện cho một đêm tiêu chuẩn: 14:00 ngày D → 11:00 ngày D+1.
        // Vì vậy booking nhận 04:00 ngày D+1 vẫn chặn đêm D, và booking trả 21:00
        // ngày D+1 vẫn chặn đêm D+1.
        const nextDateStr = addOneDay(dateStr);
        const stayStart = `${dateStr} 14:00`;
        const stayEnd = `${nextDateStr} 11:00`;
        const dayBookingIds = new Set<string>();
        bookings.forEach((b) => {
          const bookingStart = `${b.check_in_date} ${timePart(b.check_in_time, '14:00')}`;
          const bookingEnd = `${b.check_out_date} ${timePart(b.check_out_time, '11:00')}`;
          if (bookingStart < stayEnd && bookingEnd > stayStart) {
            dayBookingIds.add(b.id);
          }
        });

        const dayBookings = bookings.filter(b => dayBookingIds.has(b.id));

        // Get ALL booked room IDs for this day (main + additional)
        const bookedRoomIds = new Set<string>();
        dayBookings.forEach(b => {
          if (b.room_id) bookedRoomIds.add(b.room_id);
        });
        // Add additional rooms from booking_rooms for active bookings
        bookingRooms.forEach(br => {
          if (dayBookingIds.has(br.booking_id)) {
            bookedRoomIds.add(br.room_id);
          }
        });

        // OTA/iCal blocks are date-based, so they occupy every standard night
        // whose date interval intersects the external block.
        externalBookings.forEach((external) => {
          if (external.check_in_date < nextDateStr && external.check_out_date > dateStr) {
            bookedRoomIds.add(external.room_id);
          }
        });

        // Chỉ đếm các phòng đang vận hành trong tổng số phòng của lịch.
        const activeRoomIds = new Set(rooms.map(room => room.id));
        const activeBookedRoomIds = new Set(
          [...bookedRoomIds].filter(roomId => activeRoomIds.has(roomId))
        );

        // Calculate availability by room type
        const roomTypeAvailability = roomTypes.map(rt => {
          const roomsOfType = rooms.filter(r => r.room_type_id === rt.id);
          const availableRoomsOfType = roomsOfType.filter(r => !activeBookedRoomIds.has(r.id));
          const bookedRoomsOfType = roomsOfType.filter(r => activeBookedRoomIds.has(r.id));
          
          return {
            typeId: rt.id,
            typeName: rt.name,
            available: availableRoomsOfType.length,
            total: roomsOfType.length,
            bookedRooms: bookedRoomsOfType.map(r => r.room_number),
            availableRooms: availableRoomsOfType.map(r => r.room_number),
          };
        }).filter(rt => rt.total > 0); // Only show room types that have rooms

        // Handle rooms without a room type
        const roomsWithoutType = rooms.filter(r => !r.room_type_id);
        if (roomsWithoutType.length > 0) {
          const availableWithoutType = roomsWithoutType.filter(r => !activeBookedRoomIds.has(r.id));
          const bookedWithoutType = roomsWithoutType.filter(r => activeBookedRoomIds.has(r.id));
          roomTypeAvailability.push({
            typeId: 'no-type',
            typeName: 'Chưa phân loại',
            available: availableWithoutType.length,
            total: roomsWithoutType.length,
            bookedRooms: bookedWithoutType.map(r => r.room_number),
            availableRooms: availableWithoutType.map(r => r.room_number),
          });
        }

        days.push({
          date: new Date(currentDay),
          bookedRooms: activeBookedRoomIds.size,
          totalRooms: roomCount,
          isCurrentMonth: currentDay.getMonth() === month,
          isToday: currentDay.getTime() === today.getTime(),
          bookings: dayBookings,
          roomTypeAvailability,
        });
      }

      setCalendarDays(days);
    } catch (error) {
      console.error('Error fetching calendar data:', error);
    } finally {
      setIsLoading(false);
    }
  };

  const handleDayClick = (day: DayData) => {
    const dateStr = formatLocalDateString(day.date);
    const isSelected = selectedDates.some(d => formatLocalDateString(d) === dateStr);
    
    if (isSelected) {
      // Remove from selection
      setSelectedDates(prev => prev.filter(d => formatLocalDateString(d) !== dateStr));
    } else {
      // Add to selection
      setSelectedDates(prev => [...prev, day.date]);
    }
  };

  const clearSelection = () => {
    setSelectedDates([]);
  };

  const viewSelectedDays = () => {
    if (selectedDates.length > 0) {
      setIsDialogOpen(true);
    }
  };

  const isDateSelected = (date: Date) => {
    const dateStr = formatLocalDateString(date);
    return selectedDates.some(d => formatLocalDateString(d) === dateStr);
  };

  const getSelectedDaysData = (): DayData[] => {
    return calendarDays.filter(day => isDateSelected(day.date)).sort((a, b) => a.date.getTime() - b.date.getTime());
  };

  // Get aggregated room availability across selected dates
  const getAggregatedAvailability = () => {
    const selectedDays = getSelectedDaysData();
    if (selectedDays.length === 0) return [];

    // Get all unique room types
    const allRoomTypes = new Map<string, { typeName: string; total: number }>();
    selectedDays.forEach(day => {
      day.roomTypeAvailability.forEach(rt => {
        if (!allRoomTypes.has(rt.typeId)) {
          allRoomTypes.set(rt.typeId, { typeName: rt.typeName, total: rt.total });
        }
      });
    });

    // For each room type, find rooms available across ALL selected dates
    return Array.from(allRoomTypes.entries()).map(([typeId, { typeName, total }]) => {
      // Get available rooms for this type on each day
      const availableRoomsByDay = selectedDays.map(day => {
        const rt = day.roomTypeAvailability.find(r => r.typeId === typeId);
        return new Set(rt?.availableRooms || []);
      });

      // Find rooms available on ALL days (intersection)
      let commonAvailable: Set<string>;
      if (availableRoomsByDay.length === 1) {
        commonAvailable = availableRoomsByDay[0];
      } else {
        commonAvailable = availableRoomsByDay.reduce((acc, set) => {
          return new Set([...acc].filter(x => set.has(x)));
        });
      }

      return {
        typeId,
        typeName,
        availableCount: commonAvailable.size,
        total,
        availableRooms: Array.from(commonAvailable).sort(),
      };
    }).filter(rt => rt.total > 0);
  };

  // Phòng còn trống trong TẤT CẢ ngày đã chọn (dùng để chặn)
  const getBlockableRooms = (): Room[] => {
    const available = new Set(
      getAggregatedAvailability().flatMap(rt => rt.availableRooms)
    );
    return allRooms.filter(r => available.has(r.room_number));
  };

  const getBlockRange = () => {
    const sorted = [...selectedDates].sort((a, b) => a.getTime() - b.getTime());
    const start = sorted[0];
    const end = new Date(sorted[sorted.length - 1]);
    end.setDate(end.getDate() + 1);
    return { checkInDate: formatLocalDateString(start), checkOutDate: formatLocalDateString(end) };
  };

  const openBlockDialog = () => {
    if (selectedDates.length === 0) return;
    setBlockRoomIds([]);
    setIsBlockOpen(true);
  };

  const toggleBlockRoom = (roomId: string) => {
    setBlockRoomIds(prev =>
      prev.includes(roomId) ? prev.filter(id => id !== roomId) : [...prev, roomId]
    );
  };

  const handleBlockRooms = async () => {
    if (blockRoomIds.length === 0) {
      toast.error('Vui lòng chọn ít nhất 1 phòng để chặn');
      return;
    }
    const { checkInDate, checkOutDate } = getBlockRange();
    setIsBlocking(true);
    let ok = 0;
    const errors: string[] = [];
    for (const roomId of blockRoomIds) {
      const room = allRooms.find(r => r.id === roomId);
      try {
        const res = await bookingsApi.create({
          roomId,
          guestName: '🔒 Block (Thủ công)',
          guestPhone: '',
          checkInDate,
          checkOutDate,
          roomPrice: 0,
          deposit: 0,
          notes: 'Chặn phòng từ lịch tổng quan',
          roomLocked: true,
        });
        if ((res as any)?.error) {
          errors.push(`P.${room?.room_number}: ${(res as any).error}`);
        } else {
          ok += 1;
        }
      } catch (e: any) {
        errors.push(`P.${room?.room_number}: ${e?.message || 'Lỗi không xác định'}`);
      }
    }
    setIsBlocking(false);
    if (ok > 0) {
      toast.success(`Đã chặn ${ok} phòng từ ${formatDate(new Date(checkInDate))} đến ${formatDate(new Date(checkOutDate))}`);
      setIsBlockOpen(false);
      setSelectedDates([]);
      fetchCalendarData();
    }
    if (errors.length > 0) {
      toast.error(errors.join(' | '));
    }
  };

  const getStatusColor = (bookedRooms: number, totalRooms: number) => {
    if (totalRooms === 0) return 'bg-muted';
    const ratio = bookedRooms / totalRooms;
    if (ratio >= 1) return 'bg-destructive/20 text-destructive';
    if (ratio >= 0.7) return 'bg-yellow-500/20 text-yellow-700';
    return 'bg-green-500/20 text-green-700';
  };

  const previousMonth = () => {
    setCurrentDate(new Date(currentDate.getFullYear(), currentDate.getMonth() - 1, 1));
  };

  const nextMonth = () => {
    setCurrentDate(new Date(currentDate.getFullYear(), currentDate.getMonth() + 1, 1));
  };

  const goToToday = () => {
    setCurrentDate(new Date());
  };

  useEffect(() => {
    fetchCalendarData();
  }, [currentDate]);

  if (isLoading) {
    return (
      <div className="space-y-6">
        <h1 className="text-3xl font-bold">Lịch tổng quan</h1>
        <Skeleton className="h-[600px]" />
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between flex-wrap gap-2">
        <h1 className="text-3xl font-bold">Lịch tổng quan</h1>
        <div className="flex items-center gap-2">
          {selectedDates.length > 0 && (
            <>
              <Badge variant="secondary" className="text-sm">
                Đã chọn {selectedDates.length} ngày
              </Badge>
              <Button variant="outline" size="sm" onClick={clearSelection}>
                <X className="h-4 w-4 mr-1" />
                Bỏ chọn
              </Button>
              <Button size="sm" variant="outline" onClick={viewSelectedDays}>
                Xem trạng thái
              </Button>
              <Button size="sm" onClick={openBlockDialog}>
                <Lock className="h-4 w-4 mr-1" />
                Chặn phòng
              </Button>
            </>
          )}
          <Button variant="outline" size="sm" onClick={goToToday}>
            Hôm nay
          </Button>
        </div>
      </div>

      <Card>
        <CardHeader className="flex flex-row items-center justify-between pb-4">
          <Button variant="ghost" size="icon" onClick={previousMonth}>
            <ChevronLeft className="h-5 w-5" />
          </Button>
          <CardTitle className="text-xl">
            {vietnameseMonths[currentDate.getMonth()]} {currentDate.getFullYear()}
          </CardTitle>
          <Button variant="ghost" size="icon" onClick={nextMonth}>
            <ChevronRight className="h-5 w-5" />
          </Button>
        </CardHeader>
        <CardContent>
          {/* Week day headers */}
          <div className="grid grid-cols-7 gap-1 mb-2">
            {weekDays.map((day) => (
              <div
                key={day}
                className="text-center text-sm font-medium text-muted-foreground py-2"
              >
                {day}
              </div>
            ))}
          </div>

          {/* Calendar grid */}
          <div className="grid grid-cols-7 gap-1">
            {calendarDays.map((day, index) => (
              <button
                key={index}
                onClick={() => handleDayClick(day)}
                className={cn(
                  'p-2 min-h-[80px] rounded-lg border transition-all text-left cursor-pointer',
                  day.isCurrentMonth
                    ? 'bg-card hover:border-primary'
                    : 'bg-muted/30 text-muted-foreground',
                  day.isToday && 'ring-2 ring-primary',
                  isDateSelected(day.date) && 'ring-2 ring-primary bg-primary/10'
                )}
              >
                <div className="text-sm font-medium mb-1">
                  {day.date.getDate()}
                </div>
                {day.isCurrentMonth && totalRooms > 0 && (
                  <div
                    className={cn(
                      'text-xs p-1 rounded text-center',
                      getStatusColor(day.bookedRooms, day.totalRooms)
                    )}
                  >
                    <div className="flex items-center justify-center gap-1">
                      <BedDouble className="h-3 w-3" />
                      <span>
                        {day.totalRooms - day.bookedRooms}/{day.totalRooms}
                      </span>
                    </div>
                  </div>
                )}
              </button>
            ))}
          </div>

          {/* Legend */}
          <div className="flex items-center justify-center gap-6 mt-4 pt-4 border-t">
            <div className="flex items-center gap-2">
              <div className="w-4 h-4 rounded bg-green-500/20" />
              <span className="text-sm">Còn nhiều</span>
            </div>
            <div className="flex items-center gap-2">
              <div className="w-4 h-4 rounded bg-yellow-500/20" />
              <span className="text-sm">Còn ít</span>
            </div>
            <div className="flex items-center gap-2">
              <div className="w-4 h-4 rounded bg-destructive/20" />
              <span className="text-sm">Đã đầy</span>
            </div>
          </div>
        </CardContent>
      </Card>

      {/* Multi-Day Detail Dialog */}
      <Dialog open={isDialogOpen} onOpenChange={setIsDialogOpen}>
        <DialogContent className="max-w-lg max-h-[80vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>
              {selectedDates.length === 1
                ? `Chi tiết ngày ${formatDate(selectedDates[0])}`
                : `Trạng thái phòng (${selectedDates.length} ngày)`}
            </DialogTitle>
          </DialogHeader>
          
          {selectedDates.length === 1 ? (
            // Single day view
            (() => {
              const dayData = getSelectedDaysData()[0];
              if (!dayData) return null;
              return (
                <div className="space-y-4">
                  {/* Room Type Availability Summary */}
                  <div className="space-y-3">
                    <h3 className="font-semibold text-sm flex items-center gap-2">
                      <BedDouble className="h-4 w-4" />
                      Phòng trống theo loại
                    </h3>
                    <div className="grid gap-2">
                      {dayData.roomTypeAvailability.map((rt) => (
                        <div
                          key={rt.typeId}
                          className={cn(
                            'p-3 rounded-lg border',
                            rt.available > 0 ? 'bg-green-500/10 border-green-500/20' : 'bg-destructive/10 border-destructive/20'
                          )}
                        >
                          <div className="flex items-center justify-between">
                            <span className="font-medium">{rt.typeName}</span>
                            <Badge variant={rt.available > 0 ? 'default' : 'destructive'}>
                              {rt.available}/{rt.total} trống
                            </Badge>
                          </div>
                          {rt.available > 0 && rt.availableRooms.length > 0 && (
                            <div className="mt-2 flex flex-wrap gap-1">
                              {rt.availableRooms.map((roomNum) => (
                                <Badge key={roomNum} variant="secondary" className="text-xs">
                                  <CheckCircle2 className="h-3 w-3 mr-1 text-green-600" />
                                  P.{roomNum}
                                </Badge>
                              ))}
                            </div>
                          )}
                          {rt.bookedRooms.length > 0 && (
                            <div className="mt-2 flex flex-wrap gap-1">
                              {rt.bookedRooms.map((roomNum) => (
                                <Badge key={roomNum} variant="outline" className="text-xs text-muted-foreground">
                                  <XCircle className="h-3 w-3 mr-1 text-destructive" />
                                  P.{roomNum}
                                </Badge>
                              ))}
                            </div>
                          )}
                        </div>
                      ))}
                    </div>
                  </div>

                  {/* Bookings List */}
                  {dayData.bookings.length > 0 && (
                    <div className="space-y-3">
                      <h3 className="font-semibold text-sm">Booking trong ngày</h3>
                      <div className="space-y-2">
                        {dayData.bookings.map((booking) => (
                          <div
                            key={booking.id}
                            className="p-3 rounded-lg bg-muted/50 space-y-1"
                          >
                            <div className="flex items-center justify-between">
                              <p className="font-medium">{booking.guest_name}</p>
                              <Badge
                                variant={
                                  booking.status === 'checked_in' ? 'default' : 'secondary'
                                }
                              >
                                {booking.status === 'checked_in' ? 'Đang ở' : 'Chờ nhận'}
                              </Badge>
                            </div>
                            <p className="text-sm text-muted-foreground">
                              Phòng {booking.room_number}
                            </p>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}

                  {dayData.bookings.length === 0 && (
                    <div className="text-center text-muted-foreground py-4">
                      Không có booking nào trong ngày này
                    </div>
                  )}
                </div>
              );
            })()
          ) : (
            // Multi-day view - show rooms available across all selected dates
            <div className="space-y-4">
              <div className="text-sm text-muted-foreground">
                Phòng trống trong khoảng: {selectedDates.sort((a, b) => a.getTime() - b.getTime()).map(d => formatDate(d)).join(', ')}
              </div>
              
              <div className="space-y-3">
                <h3 className="font-semibold text-sm flex items-center gap-2">
                  <BedDouble className="h-4 w-4" />
                  Phòng trống trong tất cả các ngày đã chọn
                </h3>
                <div className="grid gap-2">
                  {getAggregatedAvailability().map((rt) => (
                    <div
                      key={rt.typeId}
                      className={cn(
                        'p-3 rounded-lg border',
                        rt.availableCount > 0 ? 'bg-green-500/10 border-green-500/20' : 'bg-destructive/10 border-destructive/20'
                      )}
                    >
                      <div className="flex items-center justify-between">
                        <span className="font-medium">{rt.typeName}</span>
                        <Badge variant={rt.availableCount > 0 ? 'default' : 'destructive'}>
                          {rt.availableCount}/{rt.total} trống
                        </Badge>
                      </div>
                      {rt.availableCount > 0 && rt.availableRooms.length > 0 && (
                        <div className="mt-2 flex flex-wrap gap-1">
                          {rt.availableRooms.map((roomNum) => (
                            <Badge key={roomNum} variant="secondary" className="text-xs">
                              <CheckCircle2 className="h-3 w-3 mr-1 text-green-600" />
                              P.{roomNum}
                            </Badge>
                          ))}
                        </div>
                      )}
                      {rt.availableCount === 0 && (
                        <div className="mt-2 text-sm text-muted-foreground">
                          Không có phòng nào trống trong tất cả các ngày đã chọn
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}
        </DialogContent>
      </Dialog>

      {/* Block rooms dialog */}
      <Dialog open={isBlockOpen} onOpenChange={setIsBlockOpen}>
        <DialogContent className="max-w-lg max-h-[80vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Lock className="h-4 w-4" />
              Chặn phòng theo ngày đã chọn
            </DialogTitle>
          </DialogHeader>

          {selectedDates.length > 0 && (
            <div className="space-y-4">
              <p className="text-sm text-muted-foreground">
                Chặn từ {formatDate(new Date(getBlockRange().checkInDate))} đến{' '}
                {formatDate(new Date(getBlockRange().checkOutDate))} (trả phòng). Phòng bị chặn sẽ tự
                khoá trên các OTA qua iCal.
              </p>

              {getBlockableRooms().length === 0 ? (
                <div className="text-sm text-muted-foreground">
                  Không có phòng nào trống trong tất cả các ngày đã chọn.
                </div>
              ) : (
                <div className="flex flex-wrap gap-2">
                  {getBlockableRooms().map((room) => (
                    <Button
                      key={room.id}
                      type="button"
                      size="sm"
                      variant={blockRoomIds.includes(room.id) ? 'default' : 'outline'}
                      onClick={() => toggleBlockRoom(room.id)}
                    >
                      P.{room.room_number}
                    </Button>
                  ))}
                </div>
              )}
            </div>
          )}

          <DialogFooter>
            <Button variant="outline" onClick={() => setIsBlockOpen(false)} disabled={isBlocking}>
              Huỷ
            </Button>
            <Button onClick={handleBlockRooms} disabled={isBlocking || blockRoomIds.length === 0}>
              {isBlocking ? 'Đang chặn...' : `Chặn ${blockRoomIds.length} phòng`}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
