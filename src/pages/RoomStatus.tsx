import { useEffect, useMemo, useState } from 'react';
import { housekeepingApi } from '@/lib/db';
import { useAuth } from '@/contexts/AuthContext';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Checkbox } from '@/components/ui/checkbox';
import { Skeleton } from '@/components/ui/skeleton';
import { toast } from 'sonner';
import { Sparkles, RefreshCw, CheckCircle2, BedDouble, CalendarClock, UserCheck, Hand } from 'lucide-react';
import { formatDate } from '@/lib/constants';

interface RoomStatusItem {
  roomId: string;
  roomNumber: string;
  roomStatus: string;
  taskId: string | null;
  status: 'dirty' | 'cleaning' | 'clean';
  dirtySince: string | null;
  cleanedAt: string | null;
  cleanedByName: string | null;
  note: string | null;
  bookingId: string | null;
  guestName: string | null;
  checkInDate: string | null;
  checkInTime: string | null;
  checkOutDate: string | null;
  checkOutTime: string | null;
}

interface UpcomingRoom {
  roomId: string;
  roomNumber: string;
  bookingId: string;
  guestName: string | null;
  checkInDate: string;
  checkInTime: string | null;
  checkOutDate: string;
  checkOutTime: string | null;
  bookingStatus: string;
  assignedTo: string | null;
  assignedToName: string | null;
}

function formatTime(t: string | null | undefined): string {
  if (!t) return '';
  return String(t).slice(0, 5);
}

function vietnamToday(): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Ho_Chi_Minh' }).format(new Date());
}

export default function RoomStatus() {
  const { role, user } = useAuth();
  const canUpdate = role === 'admin' || role === 'staff' || role === 'housekeeping';
  const isAdmin = role === 'admin';
  const [rooms, setRooms] = useState<RoomStatusItem[]>([]);
  const [upcoming, setUpcoming] = useState<UpcomingRoom[]>([]);
  const [upcomingDate, setUpcomingDate] = useState<string>('');
  const [todayRooms, setTodayRooms] = useState<UpcomingRoom[]>([]);
  const [todayDate, setTodayDate] = useState<string>(vietnamToday());
  const [isLoading, setIsLoading] = useState(true);
  const [pendingId, setPendingId] = useState<string | null>(null);

  const load = async () => {
    try {
      const [statusRes, upcomingRes, todayRes] = await Promise.all([
        housekeepingApi.getAll(),
        housekeepingApi.getUpcoming(),
        housekeepingApi.getUpcoming(vietnamToday()),
      ]);
      if (statusRes.error) throw statusRes.error;
      setRooms(Array.isArray(statusRes.data) ? (statusRes.data as RoomStatusItem[]) : []);
      if (!upcomingRes.error && upcomingRes.data) {
        setUpcoming((upcomingRes.data.rooms || []) as UpcomingRoom[]);
        setUpcomingDate(upcomingRes.data.date || '');
      }
      if (!todayRes.error && todayRes.data) {
        setTodayRooms((todayRes.data.rooms || []) as UpcomingRoom[]);
        setTodayDate(todayRes.data.date || vietnamToday());
      }
    } catch (err: any) {
      toast.error(err?.message || 'Không tải được tình trạng phòng');
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    load();
    const t = setInterval(load, 60_000);
    return () => clearInterval(t);
  }, []);


  const handleClaim = async (room: UpcomingRoom, claim: boolean, date?: string) => {
    const workDate = date || upcomingDate;
    if (!canUpdate || !workDate) return;
    setPendingId(`assign-${workDate}-${room.roomId}`);
    try {
      const { error } = claim
        ? await housekeepingApi.claimAssignment({
            roomId: room.roomId,
            date: workDate,
            bookingId: room.bookingId,
          })
        : await housekeepingApi.releaseAssignment({ roomId: room.roomId, date: workDate });
      if (error) throw error;
      toast.success(claim ? `Bạn đã nhận dọn phòng ${room.roomNumber}` : 'Đã hủy nhận việc');
      await load();
    } catch (err: any) {
      toast.error(err?.message || 'Không cập nhật được nhận việc');
    } finally {
      setPendingId(null);
    }
  };

  const dirtyRooms = useMemo(() => rooms.filter((r) => r.status !== 'clean'), [rooms]);
  const cleanRooms = useMemo(() => rooms.filter((r) => r.status === 'clean'), [rooms]);

  const handleToggle = async (room: RoomStatusItem, markAsClean: boolean) => {
    if (!canUpdate) return;
    setPendingId(room.roomId);
    try {
      const { error } = markAsClean
        ? await housekeepingApi.markClean(room.roomId)
        : await housekeepingApi.markDirty(room.roomId);
      if (error) throw error;
      toast.success(markAsClean ? `Phòng ${room.roomNumber} đã dọn xong` : `Phòng ${room.roomNumber} cần dọn`);
      await load();
    } catch (err: any) {
      toast.error(err?.message || 'Không cập nhật được tình trạng phòng');
    } finally {
      setPendingId(null);
    }
  };

  if (isLoading) {
    return (
      <div className="space-y-3">
        {[1, 2, 3].map((i) => (
          <Skeleton key={i} className="h-20 w-full" />
        ))}
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold flex items-center gap-2">
            <Sparkles className="h-5 w-5 text-primary" aria-hidden="true" />
            Tình trạng phòng
          </h2>
          <p className="text-sm text-muted-foreground">
            Phòng khách vừa trả sẽ tự động hiện ở danh sách cần dọn.
          </p>
        </div>
        <Button variant="outline" size="sm" onClick={load}>
          <RefreshCw className="h-4 w-4 mr-2" aria-hidden="true" />
          Làm mới
        </Button>
      </div>

      <Card className="border-primary/30">
        <CardHeader className="pb-3">
          <CardTitle className="text-base flex items-center gap-2">
            <CalendarClock className="h-4 w-4 text-primary" aria-hidden="true" />
            Ngày mai cần dọn{upcomingDate ? ` (${formatDate(upcomingDate)})` : ''}
            <Badge variant="secondary">{upcoming.length}</Badge>
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-2">
          {upcoming.length === 0 && (
            <p className="text-sm text-muted-foreground">Ngày mai chưa có phòng nào trả.</p>
          )}
          {upcoming.map((room) => (
            <div
              key={`${room.bookingId}-${room.roomId}`}
              className="flex items-center gap-3 rounded-lg border border-border/50 p-3"
            >
              <BedDouble className="h-4 w-4 text-muted-foreground flex-shrink-0" aria-hidden="true" />
              <div className="min-w-0 flex-1">
                <div className="font-medium">Phòng {room.roomNumber}</div>
                <p className="text-xs text-muted-foreground truncate">
                  {room.guestName ? `Khách: ${room.guestName}` : 'Khách lẻ'} •{' '}
                  {formatDate(room.checkInDate)} {formatTime(room.checkInTime)} →{' '}
                  {formatDate(room.checkOutDate)} {formatTime(room.checkOutTime)}
                </p>
              </div>
              <div className="flex items-center gap-2 flex-shrink-0">
                <Badge variant="outline" className="text-[10px]">
                  {room.bookingStatus === 'checked_in' ? 'Đang ở' : 'Đã xác nhận'}
                </Badge>
                {room.assignedToName ? (
                  <>
                    <Badge className="text-[10px] gap-1">
                      <UserCheck className="h-3 w-3" aria-hidden="true" />
                      {room.assignedToName}
                    </Badge>
                    {canUpdate && (room.assignedTo === user?.id || role === 'admin') && (
                      <Button
                        size="sm"
                        variant="ghost"
                        disabled={pendingId === `assign-${upcomingDate}-${room.roomId}`}
                        onClick={() => handleClaim(room, false)}
                      >
                        Hủy
                      </Button>
                    )}
                  </>
                ) : (
                  canUpdate && (
                    <Button
                      size="sm"
                      variant="outline"
                      disabled={pendingId === `assign-${upcomingDate}-${room.roomId}`}
                      onClick={() => handleClaim(room, true)}
                    >
                      <Hand className="h-4 w-4 mr-1" aria-hidden="true" />
                      Nhận dọn
                    </Button>
                  )
                )}
              </div>
            </div>
          ))}
        </CardContent>
      </Card>


      <Card className="border-destructive/40">
        <CardHeader className="pb-3">
          <CardTitle className="text-base flex items-center gap-2">
            Cần dọn
            <Badge variant="destructive">{dirtyRooms.length}</Badge>
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-2">
          <div className="space-y-2">
            <p className="text-xs font-medium text-muted-foreground uppercase tracking-wide">
              Trả phòng hôm nay ({formatDate(todayDate)}) • {todayRooms.length} phòng
            </p>
            {todayRooms.length === 0 && (
              <p className="text-sm text-muted-foreground">Hôm nay chưa có phòng nào trả.</p>
            )}
            {todayRooms.map((room) => (
              <div
                key={`today-${room.bookingId}-${room.roomId}`}
                className="flex items-center gap-3 rounded-lg border border-border/50 p-3"
              >
                <BedDouble className="h-4 w-4 text-muted-foreground flex-shrink-0" aria-hidden="true" />
                <div className="min-w-0 flex-1">
                  <div className="font-medium">Phòng {room.roomNumber}</div>
                  <p className="text-xs text-muted-foreground truncate">
                    {room.guestName ? `Khách: ${room.guestName}` : 'Khách lẻ'} •{' '}
                    {formatDate(room.checkInDate)} {formatTime(room.checkInTime)} →{' '}
                    {formatDate(room.checkOutDate)} {formatTime(room.checkOutTime)}
                  </p>
                </div>
                <div className="flex items-center gap-2 flex-shrink-0">
                  {room.assignedToName ? (
                    <>
                      <Badge className="text-[10px] gap-1">
                        <UserCheck className="h-3 w-3" aria-hidden="true" />
                        {room.assignedToName}
                      </Badge>
                      {canUpdate && (room.assignedTo === user?.id || role === 'admin') && (
                        <Button
                          size="sm"
                          variant="ghost"
                          disabled={pendingId === `assign-${todayDate}-${room.roomId}`}
                          onClick={() => handleClaim(room, false, todayDate)}
                        >
                          Hủy
                        </Button>
                      )}
                    </>
                  ) : (
                    canUpdate && (
                      <Button
                        size="sm"
                        variant="outline"
                        disabled={pendingId === `assign-${todayDate}-${room.roomId}`}
                        onClick={() => handleClaim(room, true, todayDate)}
                      >
                        <Hand className="h-4 w-4 mr-1" aria-hidden="true" />
                        Nhận dọn
                      </Button>
                    )
                  )}
                </div>
              </div>
            ))}
          </div>

          {dirtyRooms.length === 0 && (
            <p className="text-sm text-muted-foreground flex items-center gap-2">
              <CheckCircle2 className="h-4 w-4 text-success" aria-hidden="true" />
              Tất cả phòng đều đã dọn sạch.
            </p>
          )}
          {dirtyRooms.map((room) => (
            <div
              key={room.roomId}
              className="flex items-center gap-3 rounded-lg border border-border/70 bg-card p-3"
            >
              <Checkbox
                checked={false}
                disabled={!canUpdate || pendingId === room.roomId}
                onCheckedChange={() => handleToggle(room, true)}
                aria-label={`Đánh dấu phòng ${room.roomNumber} đã dọn`}
                className="h-6 w-6"
              />
              <div className="min-w-0 flex-1">
                <div className="font-semibold flex items-center gap-2">
                  <BedDouble className="h-4 w-4 text-muted-foreground" aria-hidden="true" />
                  Phòng {room.roomNumber}
                  {room.roomStatus === 'maintenance' && (
                    <Badge variant="outline" className="text-[10px]">Bảo trì</Badge>
                  )}
                </div>
                <p className="text-xs text-muted-foreground truncate">
                  {room.guestName ? `Khách: ${room.guestName}` : 'Đánh dấu thủ công'}
                  {room.checkInDate && room.checkOutDate
                    ? ` • ${formatDate(room.checkInDate)} ${formatTime(room.checkInTime)} → ${formatDate(
                        room.checkOutDate
                      )} ${formatTime(room.checkOutTime)}`
                    : room.checkOutDate
                      ? ` • Trả phòng ${formatDate(room.checkOutDate)} ${formatTime(room.checkOutTime)}`
                      : ''}
                </p>
              </div>
              {canUpdate && (
                <Button
                  size="sm"
                  disabled={pendingId === room.roomId}
                  onClick={() => handleToggle(room, true)}
                >
                  Đã dọn
                </Button>
              )}
            </div>
          ))}
        </CardContent>
      </Card>

      {isAdmin && (
      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="text-base flex items-center gap-2">
            Đã dọn
            <Badge variant="secondary">{cleanRooms.length}</Badge>
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-2">
          {cleanRooms.map((room) => (
            <div
              key={room.roomId}
              className="flex items-center gap-3 rounded-lg border border-border/50 p-3"
            >
              <CheckCircle2 className="h-5 w-5 text-success flex-shrink-0" aria-hidden="true" />
              <div className="min-w-0 flex-1">
                <div className="font-medium">Phòng {room.roomNumber}</div>
                <p className="text-xs text-muted-foreground truncate">
                  {room.cleanedAt
                    ? `Dọn lúc ${new Date(room.cleanedAt).toLocaleString('vi-VN')}${
                        room.cleanedByName ? ` • ${room.cleanedByName}` : ''
                      }`
                    : 'Chưa có lịch sử dọn'}
                </p>
              </div>
              {canUpdate && (
                <Button
                  variant="ghost"
                  size="sm"
                  disabled={pendingId === room.roomId}
                  onClick={() => handleToggle(room, false)}
                >
                  Cần dọn lại
                </Button>
              )}
            </div>
          ))}
          {cleanRooms.length === 0 && (
            <p className="text-sm text-muted-foreground">Chưa có phòng nào được đánh dấu đã dọn.</p>
          )}
        </CardContent>
      </Card>
      )}
    </div>
  );
}
