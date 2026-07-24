import { useEffect, useState } from 'react';
import { motorbikesApi, bookingsApi } from '@/lib/db';
import { useAuth } from '@/contexts/AuthContext';
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Skeleton } from '@/components/ui/skeleton';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from '@/components/ui/dialog';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from '@/components/ui/alert-dialog';
import { DatePicker } from '@/components/ui/date-picker';
import { Plus, Pencil, Trash2, Bike, CalendarDays } from 'lucide-react';
import { useToast } from '@/hooks/use-toast';
import { formatCurrency, motorbikeStatusLabels, formatDate } from '@/lib/constants';
import { cn } from '@/lib/utils';
import { format } from 'date-fns';

type MotorbikeStatus = 'available' | 'maintenance';

interface Motorbike {
  id: string;
  name: string;
  license_plate: string | null;
  status: MotorbikeStatus;
  price_per_day: number;
  notes: string | null;
}

interface MotorbikeRentalInfo {
  motorbike_id: string;
  motorbike_name: string;
  license_plate: string | null;
  guest_name: string;
  booking_id: string;
  start_date: string;
  end_date: string;
}

export default function Motorbikes() {
  const [motorbikes, setMotorbikes] = useState<Motorbike[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [isDialogOpen, setIsDialogOpen] = useState(false);
  const [isDeleteDialogOpen, setIsDeleteDialogOpen] = useState(false);
  const [editingMotorbike, setEditingMotorbike] = useState<Motorbike | null>(null);
  const [deletingMotorbike, setDeletingMotorbike] = useState<Motorbike | null>(null);
  const [formData, setFormData] = useState({ name: '', license_plate: '', status: 'available' as MotorbikeStatus, price_per_day: '', notes: '' });
  const { isAdmin } = useAuth();
  const { toast } = useToast();

  // Motorbike demand state
  const [demandDate, setDemandDate] = useState<Date>(new Date());
  const [demandRentals, setDemandRentals] = useState<MotorbikeRentalInfo[]>([]);
  const [isLoadingDemand, setIsLoadingDemand] = useState(false);

  const fetchData = async () => {
    try {
      const { data } = await motorbikesApi.getAll();
      setMotorbikes((data || []) as Motorbike[]);
    } catch (error) { console.error('Error fetching motorbikes:', error); }
    finally { setIsLoading(false); }
  };

  // Fetch motorbike demand for selected date
  const fetchDemand = async (date: Date) => {
    setIsLoadingDemand(true);
    try {
      const dateStr = format(date, 'yyyy-MM-dd');
      // Get all active bookings
      const [pendingRes, checkedInRes] = await Promise.all([
        bookingsApi.getAll({ status: 'pending' }),
        bookingsApi.getAll({ status: 'checked_in' }),
      ]);
      
      const allBookings = [...(pendingRes.data || []), ...(checkedInRes.data || [])];
      
      // For each booking, check if it has motorbike rentals on this date
      const rentals: MotorbikeRentalInfo[] = [];
      for (const booking of allBookings) {
        try {
          const { data: bookingDetail } = await bookingsApi.getById(booking.id);
          if (bookingDetail?.motorbikes) {
            for (const mb of bookingDetail.motorbikes) {
              const startDate = (mb.start_date || '').substring(0, 10);
              const endDate = (mb.end_date || '').substring(0, 10);
              if (dateStr >= startDate && dateStr < endDate && mb.motorbike_id) {
                rentals.push({
                  motorbike_id: mb.motorbike_id,
                  motorbike_name: mb.motorbike_name || mb.motorbike?.name || 'Xe',
                  license_plate: mb.license_plate || mb.motorbike?.license_plate || null,
                  guest_name: booking.guest_name,
                  booking_id: booking.id,
                  start_date: startDate,
                  end_date: endDate,
                });
              }
            }
          }
        } catch {
          // Skip individual booking errors
        }
      }
      
      setDemandRentals(rentals);
    } catch (error) {
      console.error('Error fetching motorbike demand:', error);
    } finally {
      setIsLoadingDemand(false);
    }
  };

  useEffect(() => {
    fetchData();
  }, []);

  useEffect(() => {
    if (demandDate) {
      fetchDemand(demandDate);
    }
  }, [demandDate]);

  const openCreateDialog = () => { setEditingMotorbike(null); setFormData({ name: '', license_plate: '', status: 'available', price_per_day: '', notes: '' }); setIsDialogOpen(true); };
  const openEditDialog = (m: Motorbike) => { setEditingMotorbike(m); setFormData({ name: m.name, license_plate: m.license_plate || '', status: m.status, price_per_day: m.price_per_day.toString(), notes: m.notes || '' }); setIsDialogOpen(true); };

  const handleSubmit = async () => {
    if (!formData.name.trim()) { toast({ variant: 'destructive', title: 'Lỗi', description: 'Vui lòng nhập tên xe' }); return; }
    try {
      const apiData = { name: formData.name.trim(), licensePlate: formData.license_plate.trim() || null, status: formData.status, pricePerDay: parseInt(formData.price_per_day) || 0, notes: formData.notes.trim() || null };
      if (editingMotorbike) { const { error } = await motorbikesApi.update(editingMotorbike.id, apiData); if (error) throw error; }
      else { const { error } = await motorbikesApi.create(apiData); if (error) throw error; }
      toast({ title: 'Thành công', description: editingMotorbike ? 'Đã cập nhật xe' : 'Đã thêm xe mới' });
      setIsDialogOpen(false); fetchData();
    } catch (error: any) { toast({ variant: 'destructive', title: 'Lỗi', description: error.message || 'Không thể lưu xe' }); }
  };

  const handleDelete = async () => {
    if (!deletingMotorbike) return;
    try {
      const { error } = await motorbikesApi.delete(deletingMotorbike.id); if (error) throw error;
      toast({ title: 'Thành công', description: 'Đã xóa xe' }); setIsDeleteDialogOpen(false); fetchData();
    } catch (error: any) { toast({ variant: 'destructive', title: 'Lỗi', description: error.message || 'Không thể xóa xe' }); }
  };

  const totalMotorbikes = motorbikes.length;
  const availableCount = motorbikes.filter(m => m.status === 'available').length;
  const rentedOnDate = demandRentals.length;
  const freeOnDate = availableCount - rentedOnDate;

  if (isLoading) return (<div className="space-y-6"><h1 className="text-3xl font-bold">Quản lý Xe máy</h1><div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">{[1,2,3,4].map(i => <Skeleton key={i} className="h-48" />)}</div></div>);

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <h1 className="text-3xl font-bold">Quản lý Xe máy</h1>
        {isAdmin && <Button onClick={openCreateDialog}><Plus className="h-4 w-4 mr-2" />Thêm xe</Button>}
      </div>

      {/* Motorbike Demand by Date */}
      <Card>
        <CardHeader>
          <div className="flex items-center gap-2">
            <CalendarDays className="h-5 w-5 text-primary" />
            <CardTitle className="text-base md:text-lg">Nhu cầu xe máy theo ngày</CardTitle>
          </div>
          <CardDescription>Xem xe nào đang được thuê và còn bao nhiêu xe trống trong ngày</CardDescription>
        </CardHeader>
        <CardContent>
          <div className="flex flex-col sm:flex-row gap-4 items-start sm:items-center mb-4">
            <DatePicker
              value={format(demandDate, 'yyyy-MM-dd')}
              onChange={(val) => {
                if (val) {
                  const [y, m, d] = val.split('-').map(Number);
                  setDemandDate(new Date(y, m - 1, d));
                }
              }}
            />
            <div className="flex gap-3 text-sm">
              <div className="flex items-center gap-1.5">
                <div className="w-3 h-3 rounded-full bg-primary"></div>
                <span>Tổng: {totalMotorbikes}</span>
              </div>
              <div className="flex items-center gap-1.5">
                <div className="w-3 h-3 rounded-full bg-destructive"></div>
                <span>Đang thuê: {rentedOnDate}</span>
              </div>
              <div className="flex items-center gap-1.5">
                <div className="w-3 h-3 rounded-full bg-green-500"></div>
                <span>Trống: {Math.max(0, freeOnDate)}</span>
              </div>
            </div>
          </div>

          {isLoadingDemand ? (
            <div className="space-y-2">{[1,2,3].map(i => <Skeleton key={i} className="h-12" />)}</div>
          ) : demandRentals.length === 0 ? (
            <p className="text-muted-foreground text-center py-4">Không có xe nào được thuê trong ngày {format(demandDate, 'dd/MM/yyyy')}</p>
          ) : (
            <div className="space-y-2">
              {demandRentals.map((rental, idx) => (
                <div key={`${rental.motorbike_id}-${rental.booking_id}-${idx}`} className="flex items-center justify-between p-3 rounded-lg bg-muted/50 gap-3">
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <Bike className="h-4 w-4 text-primary shrink-0" />
                      <span className="font-medium">{rental.motorbike_name}</span>
                      {rental.license_plate && <span className="text-xs text-muted-foreground">({rental.license_plate})</span>}
                    </div>
                    <p className="text-sm text-muted-foreground mt-0.5">
                      Khách: {rental.guest_name} • {formatDate(rental.start_date)} → {formatDate(rental.end_date)}
                    </p>
                  </div>
                  <Badge variant="destructive" className="shrink-0">Đang thuê</Badge>
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>

      {/* Motorbike List */}
      {motorbikes.length === 0 ? (
        <Card><CardContent className="flex flex-col items-center justify-center py-12"><Bike className="h-12 w-12 text-muted-foreground mb-4" /><p className="text-muted-foreground">Chưa có xe nào</p>{isAdmin && <Button className="mt-4" onClick={openCreateDialog}>Thêm xe đầu tiên</Button>}</CardContent></Card>
      ) : (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
          {motorbikes.map((m) => (
            <Card key={m.id} className={cn('transition-all hover:shadow-md', m.status === 'maintenance' && 'opacity-60')}>
              <CardHeader className="pb-3">
                <div className="flex items-center justify-between"><CardTitle className="text-lg">{m.name}</CardTitle><Badge variant={m.status === 'available' ? 'default' : 'secondary'}>{motorbikeStatusLabels[m.status]}</Badge></div>
                {m.license_plate && <p className="text-sm text-muted-foreground">{m.license_plate}</p>}
              </CardHeader>
              <CardContent className="space-y-3">
                <div className="text-sm"><p className="text-muted-foreground">Giá/ngày</p><p className="font-medium text-primary">{formatCurrency(m.price_per_day)}</p></div>
                {m.notes && <p className="text-sm text-muted-foreground">{m.notes}</p>}
                {isAdmin && <div className="flex gap-2 pt-2"><Button variant="outline" size="sm" className="flex-1" onClick={() => openEditDialog(m)}><Pencil className="h-4 w-4 mr-1" />Sửa</Button><Button variant="outline" size="sm" className="text-destructive hover:text-destructive" onClick={() => { setDeletingMotorbike(m); setIsDeleteDialogOpen(true); }}><Trash2 className="h-4 w-4" /></Button></div>}
              </CardContent>
            </Card>
          ))}
        </div>
      )}

      <Dialog open={isDialogOpen} onOpenChange={setIsDialogOpen}>
        <DialogContent>
          <DialogHeader><DialogTitle>{editingMotorbike ? 'Chỉnh sửa xe' : 'Thêm xe mới'}</DialogTitle></DialogHeader>
          <div className="space-y-4">
            <div className="space-y-2"><Label htmlFor="name">Tên xe *</Label><Input id="name" placeholder="VD: Honda Wave..." value={formData.name} onChange={(e) => setFormData({ ...formData, name: e.target.value })} /></div>
            <div className="space-y-2"><Label htmlFor="license_plate">Biển số</Label><Input id="license_plate" placeholder="VD: 43B1-12345" value={formData.license_plate} onChange={(e) => setFormData({ ...formData, license_plate: e.target.value })} /></div>
            <div className="space-y-2"><Label htmlFor="price_per_day">Giá/ngày (VNĐ)</Label><Input id="price_per_day" type="number" placeholder="100000" value={formData.price_per_day} onChange={(e) => setFormData({ ...formData, price_per_day: e.target.value })} /></div>
            <div className="space-y-2"><Label htmlFor="status">Trạng thái</Label><Select value={formData.status} onValueChange={(v) => setFormData({ ...formData, status: v as MotorbikeStatus })}><SelectTrigger><SelectValue /></SelectTrigger><SelectContent><SelectItem value="available">Sẵn sàng</SelectItem><SelectItem value="maintenance">Bảo trì</SelectItem></SelectContent></Select></div>
            <div className="space-y-2"><Label htmlFor="notes">Ghi chú</Label><Input id="notes" placeholder="Ghi chú thêm..." value={formData.notes} onChange={(e) => setFormData({ ...formData, notes: e.target.value })} /></div>
          </div>
          <DialogFooter><Button variant="outline" onClick={() => setIsDialogOpen(false)}>Hủy</Button><Button onClick={handleSubmit}>{editingMotorbike ? 'Cập nhật' : 'Thêm mới'}</Button></DialogFooter>
        </DialogContent>
      </Dialog>

      <AlertDialog open={isDeleteDialogOpen} onOpenChange={setIsDeleteDialogOpen}>
        <AlertDialogContent><AlertDialogHeader><AlertDialogTitle>Xác nhận xóa xe?</AlertDialogTitle><AlertDialogDescription>Bạn có chắc muốn xóa xe {deletingMotorbike?.name}? Hành động này không thể hoàn tác.</AlertDialogDescription></AlertDialogHeader><AlertDialogFooter><AlertDialogCancel>Hủy</AlertDialogCancel><AlertDialogAction onClick={handleDelete} className="bg-destructive text-destructive-foreground hover:bg-destructive/90">Xóa</AlertDialogAction></AlertDialogFooter></AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
