import { useCallback, useEffect, useState } from 'react';
import { roomTypesApi } from '@/lib/db';
import { useAuth } from '@/contexts/AuthContext';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Skeleton } from '@/components/ui/skeleton';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
} from '@/components/ui/dialog';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { Plus, Pencil, Trash2, Layers, RefreshCw } from 'lucide-react';
import { useToast } from '@/hooks/use-toast';
import { formatCurrency } from '@/lib/constants';

interface RoomType {
  id: string;
  name: string;
  description: string | null;
  base_price: number;
}

interface DayAvailability {
  date: string;
  occupied: number;
  available: number;
  rooms: string[];
}

interface AvailabilityType {
  id: string;
  name: string;
  base_price: number;
  description: string | null;
  total: number;
  maintenance: number;
  days: DayAvailability[];
}

function todayVN() {
  return new Date(Date.now() + 7 * 3600 * 1000).toISOString().slice(0, 10);
}

const WEEKDAYS = ['CN', 'T2', 'T3', 'T4', 'T5', 'T6', 'T7'];

function formatDay(d: string) {
  const dt = new Date(`${d}T00:00:00Z`);
  return `${WEEKDAYS[dt.getUTCDay()]} ${String(dt.getUTCDate()).padStart(2, '0')}/${String(
    dt.getUTCMonth() + 1
  ).padStart(2, '0')}`;
}

export default function RoomTypes() {
  const [roomTypes, setRoomTypes] = useState<RoomType[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [isDialogOpen, setIsDialogOpen] = useState(false);
  const [isDeleteDialogOpen, setIsDeleteDialogOpen] = useState(false);
  const [editingType, setEditingType] = useState<RoomType | null>(null);
  const [deletingType, setDeletingType] = useState<RoomType | null>(null);
  const [formData, setFormData] = useState({
    name: '',
    description: '',
    base_price: '',
  });
  const [days, setDays] = useState(30);
  const [dates, setDates] = useState<string[]>([]);
  const [availability, setAvailability] = useState<AvailabilityType[]>([]);
  const [isLoadingAvail, setIsLoadingAvail] = useState(true);
  const { isAdmin, isRoomTypeViewer } = useAuth();
  const { toast } = useToast();

  const fetchData = async () => {
    try {
      const { data } = await roomTypesApi.getAll();
      setRoomTypes((data || []) as RoomType[]);
    } catch (error) {
      console.error('Error fetching room types:', error);
    } finally {
      setIsLoading(false);
    }
  };

  const fetchAvailability = useCallback(async (n: number) => {
    setIsLoadingAvail(true);
    try {
      const { data, error } = await roomTypesApi.getAvailabilityRange(todayVN(), n);
      if (error) throw error;
      setDates(data?.dates || []);
      setAvailability((data?.roomTypes || []) as AvailabilityType[]);
    } catch (error: any) {
      toast({
        variant: 'destructive',
        title: 'Lỗi',
        description: error?.message || 'Không tải được lịch phòng trống',
      });
    } finally {
      setIsLoadingAvail(false);
    }
  }, [toast]);

  useEffect(() => {
    fetchData();
  }, []);

  useEffect(() => {
    fetchAvailability(days);
  }, [days, fetchAvailability]);


  const openCreateDialog = () => {
    setEditingType(null);
    setFormData({ name: '', description: '', base_price: '' });
    setIsDialogOpen(true);
  };

  const openEditDialog = (type: RoomType) => {
    setEditingType(type);
    setFormData({
      name: type.name,
      description: type.description || '',
      base_price: type.base_price.toString(),
    });
    setIsDialogOpen(true);
  };

  const handleSubmit = async () => {
    if (!formData.name.trim()) {
      toast({
        variant: 'destructive',
        title: 'Lỗi',
        description: 'Vui lòng nhập tên hạng phòng',
      });
      return;
    }

    try {
      const apiData = {
        name: formData.name.trim(),
        description: formData.description.trim() || null,
        basePrice: parseInt(formData.base_price) || 0,
      };

      if (editingType) {
        const { error } = await roomTypesApi.update(editingType.id, apiData);
        if (error) throw error;
        toast({ title: 'Thành công', description: 'Đã cập nhật hạng phòng' });
      } else {
        const { error } = await roomTypesApi.create(apiData);
        if (error) throw error;
        toast({ title: 'Thành công', description: 'Đã thêm hạng phòng mới' });
      }

      setIsDialogOpen(false);
      fetchData();
      fetchAvailability(date);
    } catch (error: any) {
      toast({
        variant: 'destructive',
        title: 'Lỗi',
        description: error.message || 'Không thể lưu hạng phòng',
      });
    }
  };

  const handleDelete = async () => {
    if (!deletingType) return;

    try {
      const { error } = await roomTypesApi.delete(deletingType.id);
      if (error) throw error;
      toast({ title: 'Thành công', description: 'Đã xóa hạng phòng' });
      setIsDeleteDialogOpen(false);
      fetchData();
      fetchAvailability(date);
    } catch (error: any) {
      toast({
        variant: 'destructive',
        title: 'Lỗi',
        description: error.message || 'Không thể xóa hạng phòng',
      });
    }
  };

  const availabilityView = (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end gap-3">
        <div className="space-y-1">
          <Label htmlFor="avail-date">Ngày</Label>
          <Input
            id="avail-date"
            type="date"
            className="w-[180px]"
            value={date}
            onChange={(e) => setDate(e.target.value || todayVN())}
          />
        </div>
        <Button variant="outline" onClick={() => fetchAvailability(date)}>
          <RefreshCw className="h-4 w-4 mr-2" />
          Làm mới
        </Button>
      </div>

      {isLoadingAvail ? (
        <Skeleton className="h-[280px]" />
      ) : availability.length === 0 ? (
        <Card>
          <CardContent className="py-12 text-center text-muted-foreground">
            Chưa có hạng phòng nào
          </CardContent>
        </Card>
      ) : (
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          {availability.map((t) => (
            <Card key={t.id}>
              <CardHeader className="pb-3">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <CardTitle className="truncate">{t.name}</CardTitle>
                    <p className="text-sm text-muted-foreground">
                      {t.total} phòng · {formatCurrency(t.base_price)}/đêm
                    </p>
                  </div>
                  <div className="text-right shrink-0">
                    <div
                      className={
                        t.available > 0
                          ? 'text-3xl font-bold text-success'
                          : 'text-3xl font-bold text-destructive'
                      }
                    >
                      {t.available}
                    </div>
                    <p className="text-xs text-muted-foreground">còn trống</p>
                  </div>
                </div>
              </CardHeader>
              <CardContent className="space-y-3">
                <p className="text-xs text-muted-foreground">
                  Đã kín: {t.occupied}
                  {t.maintenance > 0 ? ` · Bảo trì: ${t.maintenance}` : ''}
                </p>
                <div className="flex flex-wrap gap-1.5">
                  {t.rooms.map((r) => (
                    <Badge
                      key={r.id}
                      variant={
                        r.status === 'maintenance'
                          ? 'outline'
                          : r.occupied
                          ? 'destructive'
                          : 'secondary'
                      }
                      className="font-mono"
                      title={
                        r.status === 'maintenance'
                          ? 'Bảo trì'
                          : r.occupied
                          ? 'Đã có khách'
                          : 'Trống'
                      }
                    >
                      {r.room_number}
                    </Badge>
                  ))}
                </div>
              </CardContent>
            </Card>
          ))}
        </div>
      )}
    </div>
  );

  const listView = isLoading ? (
    <Skeleton className="h-[300px]" />
  ) : (
    <Card>
      <CardContent className="p-0">
        {roomTypes.length === 0 ? (
          <div className="flex flex-col items-center justify-center py-12">
            <Layers className="h-12 w-12 text-muted-foreground mb-4" />
            <p className="text-muted-foreground">Chưa có hạng phòng nào</p>
            {isAdmin && (
              <Button className="mt-4" onClick={openCreateDialog}>
                Thêm hạng phòng đầu tiên
              </Button>
            )}
          </div>
        ) : (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Tên hạng phòng</TableHead>
                <TableHead>Mô tả</TableHead>
                <TableHead>Giá cơ bản</TableHead>
                {isAdmin && <TableHead className="text-right">Thao tác</TableHead>}
              </TableRow>
            </TableHeader>
            <TableBody>
              {roomTypes.map((type) => (
                <TableRow key={type.id}>
                  <TableCell className="font-medium">{type.name}</TableCell>
                  <TableCell className="text-muted-foreground">
                    {type.description || '-'}
                  </TableCell>
                  <TableCell className="text-primary font-medium">
                    {formatCurrency(type.base_price)}/đêm
                  </TableCell>
                  {isAdmin && (
                    <TableCell className="text-right">
                      <div className="flex justify-end gap-2">
                        <Button variant="ghost" size="sm" onClick={() => openEditDialog(type)}>
                          <Pencil className="h-4 w-4" />
                        </Button>
                        <Button
                          variant="ghost"
                          size="sm"
                          className="text-destructive hover:text-destructive"
                          onClick={() => {
                            setDeletingType(type);
                            setIsDeleteDialogOpen(true);
                          }}
                        >
                          <Trash2 className="h-4 w-4" />
                        </Button>
                      </div>
                    </TableCell>
                  )}
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </CardContent>
    </Card>
  );

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <h1 className="text-3xl font-bold">Hạng phòng</h1>
        {isAdmin && (
          <Button onClick={openCreateDialog}>
            <Plus className="h-4 w-4 mr-2" />
            Thêm hạng phòng
          </Button>
        )}
      </div>

      {isRoomTypeViewer ? (
        availabilityView
      ) : (
        <Tabs defaultValue="availability">
          <TabsList>
            <TabsTrigger value="availability">Phòng trống</TabsTrigger>
            <TabsTrigger value="list">Danh sách hạng phòng</TabsTrigger>
          </TabsList>
          <TabsContent value="availability" className="mt-4">
            {availabilityView}
          </TabsContent>
          <TabsContent value="list" className="mt-4">
            {listView}
          </TabsContent>
        </Tabs>
      )}

      {/* Create/Edit Dialog */}
      <Dialog open={isDialogOpen} onOpenChange={setIsDialogOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>
              {editingType ? 'Chỉnh sửa hạng phòng' : 'Thêm hạng phòng mới'}
            </DialogTitle>
          </DialogHeader>
          <div className="space-y-4">
            <div className="space-y-2">
              <Label htmlFor="name">Tên hạng phòng *</Label>
              <Input
                id="name"
                placeholder="VD: Phòng đơn, Phòng đôi, VIP..."
                value={formData.name}
                onChange={(e) => setFormData({ ...formData, name: e.target.value })}
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="description">Mô tả</Label>
              <Input
                id="description"
                placeholder="Mô tả ngắn về hạng phòng..."
                value={formData.description}
                onChange={(e) =>
                  setFormData({ ...formData, description: e.target.value })
                }
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="base_price">Giá cơ bản/đêm (VNĐ)</Label>
              <Input
                id="base_price"
                type="number"
                placeholder="300000"
                value={formData.base_price}
                onChange={(e) =>
                  setFormData({ ...formData, base_price: e.target.value })
                }
              />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setIsDialogOpen(false)}>
              Hủy
            </Button>
            <Button onClick={handleSubmit}>
              {editingType ? 'Cập nhật' : 'Thêm mới'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Delete Confirmation */}
      <AlertDialog open={isDeleteDialogOpen} onOpenChange={setIsDeleteDialogOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Xác nhận xóa hạng phòng?</AlertDialogTitle>
            <AlertDialogDescription>
              Bạn có chắc muốn xóa hạng phòng "{deletingType?.name}"? Hành động này
              không thể hoàn tác.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Hủy</AlertDialogCancel>
            <AlertDialogAction
              onClick={handleDelete}
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
            >
              Xóa
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
