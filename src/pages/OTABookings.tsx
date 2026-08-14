import { useEffect, useState } from 'react';
import { icalApi } from '@/lib/db';
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Skeleton } from '@/components/ui/skeleton';
import { Button } from '@/components/ui/button';
import { Link } from 'react-router-dom';
import { Bell, ExternalLink, RefreshCw, Trash2 } from 'lucide-react';
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent,
  AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle, AlertDialogTrigger,
} from '@/components/ui/alert-dialog';
import { formatDate } from '@/lib/constants';
import { useToast } from '@/hooks/use-toast';

interface ExternalBooking {
  id: string;
  room_id: string;
  summary: string | null;
  check_in_date: string;
  check_out_date: string;
  source_name: string | null;
  room_number?: string;
}

export default function OTABookings() {
  const [bookings, setBookings] = useState<ExternalBooking[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [isSyncing, setIsSyncing] = useState(false);
  const { toast } = useToast();

  const fetchData = async () => {
    try {
      const { data } = await icalApi.getExternalBookings();
      if (data) {
        const today = new Date().toISOString().slice(0, 10);
        const sorted = (data as ExternalBooking[])
          .filter(b => b.check_out_date >= today)
          .sort((a, b) => a.check_in_date.localeCompare(b.check_in_date));
        setBookings(sorted);
      }
    } catch (error) {
      console.error('Error fetching OTA bookings:', error);
    } finally {
      setIsLoading(false);
    }
  };

  const handleSync = async () => {
    setIsSyncing(true);
    try {
      const { error } = await icalApi.syncAll();
      if (error) throw error;
      toast({ title: 'Thành công', description: 'Đã đồng bộ dữ liệu OTA' });
      fetchData();
    } catch {
      toast({ variant: 'destructive', title: 'Lỗi', description: 'Không thể đồng bộ' });
    } finally {
      setIsSyncing(false);
    }
  };

  useEffect(() => { fetchData(); }, []);

  const today = new Date().toISOString().slice(0, 10);
  const activeBookings = bookings.filter(b => b.check_in_date <= today && b.check_out_date > today);
  const upcomingBookings = bookings.filter(b => b.check_in_date > today);

  if (isLoading) {
    return (
      <div className="space-y-6">
        <h1 className="text-2xl md:text-3xl font-bold">Booking từ OTA</h1>
        <div className="space-y-3">{[1, 2, 3].map(i => <Skeleton key={i} className="h-20" />)}</div>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-3">
          <Bell className="h-6 w-6 text-orange-500" />
          <h1 className="text-2xl md:text-3xl font-bold">Booking từ OTA</h1>
          {bookings.length > 0 && (
            <Badge variant="secondary">{bookings.length}</Badge>
          )}
        </div>
        <div className="flex gap-2">
          <Button variant="outline" size="sm" onClick={handleSync} disabled={isSyncing}>
            <RefreshCw className={`h-4 w-4 mr-2 ${isSyncing ? 'animate-spin' : ''}`} />
            Đồng bộ
          </Button>
          <Button variant="outline" size="sm" asChild>
            <Link to="/ical-sync">
              <ExternalLink className="h-4 w-4 mr-2" />
              Cài đặt iCal
            </Link>
          </Button>
        </div>
      </div>

      {bookings.length === 0 ? (
        <Card>
          <CardContent className="flex flex-col items-center justify-center py-12">
            <Bell className="h-12 w-12 text-muted-foreground mb-4" />
            <p className="text-muted-foreground">Không có booking OTA nào</p>
            <p className="text-sm text-muted-foreground mt-1">Cấu hình iCal Sync để nhận booking từ Booking.com, Airbnb...</p>
          </CardContent>
        </Card>
      ) : (
        <>
          {/* Đang ở */}
          {activeBookings.length > 0 && (
            <Card className="border-l-4 border-l-destructive">
              <CardHeader>
                <CardTitle className="text-base md:text-lg">Đang ở ({activeBookings.length})</CardTitle>
                <CardDescription>Khách OTA hiện đang lưu trú</CardDescription>
              </CardHeader>
              <CardContent>
                <div className="space-y-2">
                  {activeBookings.map(b => (
                    <BookingRow key={b.id} booking={b} status="active" onDeleted={fetchData} />
                  ))}
                </div>
              </CardContent>
            </Card>
          )}

          {/* Sắp tới */}
          {upcomingBookings.length > 0 && (
            <Card className="border-l-4 border-l-primary">
              <CardHeader>
                <CardTitle className="text-base md:text-lg">Sắp tới ({upcomingBookings.length})</CardTitle>
                <CardDescription>Booking OTA sắp check-in</CardDescription>
              </CardHeader>
              <CardContent>
                <div className="space-y-2">
                  {upcomingBookings.map(b => (
                    <BookingRow key={b.id} booking={b} status="upcoming" onDeleted={fetchData} />
                  ))}
                </div>
              </CardContent>
            </Card>
          )}
        </>
      )}
    </div>
  );
}

function BookingRow({ booking: b, status, onDeleted }: { booking: ExternalBooking; status: 'active' | 'upcoming'; onDeleted: () => void }) {
  const [isDeleting, setIsDeleting] = useState(false);
  const { toast } = useToast();

  const handleDelete = async () => {
    setIsDeleting(true);
    try {
      const { error } = await icalApi.deleteExternalBooking(b.id);
      if (error) throw new Error(typeof error === 'string' ? error : 'Không thể xóa');
      toast({ title: 'Đã xóa', description: 'Booking OTA đã được xóa khỏi app' });
      onDeleted();
    } catch (e) {
      toast({ variant: 'destructive', title: 'Lỗi', description: e instanceof Error ? e.message : 'Không thể xóa booking OTA' });
    } finally {
      setIsDeleting(false);
    }
  };

  return (
    <div className="flex items-center justify-between p-3 rounded-lg bg-muted/50 gap-3">
      <div className="flex-1 min-w-0">
        <div className="flex items-center gap-2 flex-wrap">
          <span className="font-medium">Phòng {b.room_number || '?'}</span>
          {b.source_name && (
            <Badge variant={
              b.source_name === 'Booking.com' ? 'default' :
              b.source_name === 'Airbnb' ? 'secondary' : 'outline'
            } className="text-xs">
              {b.source_name}
            </Badge>
          )}
          <Badge variant={status === 'active' ? 'destructive' : 'outline'} className="text-xs">
            {status === 'active' ? 'Đang ở' : 'Sắp tới'}
          </Badge>
        </div>
        <p className="text-sm text-muted-foreground truncate mt-0.5">
          {b.summary || 'Đã đặt qua OTA'}
        </p>
      </div>
      <div className="text-sm text-right shrink-0 text-muted-foreground">
        <p>{formatDate(b.check_in_date)} → {formatDate(b.check_out_date)}</p>
      </div>
      <AlertDialog>
        <AlertDialogTrigger asChild>
          <Button variant="ghost" size="icon" className="shrink-0 text-destructive" disabled={isDeleting}>
            <Trash2 className="h-4 w-4" />
          </Button>
        </AlertDialogTrigger>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Xóa booking OTA?</AlertDialogTitle>
            <AlertDialogDescription>
              Phòng {b.room_number || '?'} · {formatDate(b.check_in_date)} → {formatDate(b.check_out_date)}.
              Booking này sẽ bị xóa hẳn khỏi app và sẽ không được đồng bộ về lại từ {b.source_name || 'OTA'}.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Hủy</AlertDialogCancel>
            <AlertDialogAction onClick={handleDelete} className="bg-destructive text-destructive-foreground hover:bg-destructive/90">
              Xóa
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
