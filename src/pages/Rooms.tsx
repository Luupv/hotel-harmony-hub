import { useEffect, useState } from 'react';
import { roomsApi, roomTypesApi } from '@/lib/db';
import { useAuth } from '@/contexts/AuthContext';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Skeleton } from '@/components/ui/skeleton';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from '@/components/ui/dialog';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from '@/components/ui/alert-dialog';
import { Plus, Pencil, Trash2, BedDouble } from 'lucide-react';
import { useToast } from '@/hooks/use-toast';
import { formatCurrency, roomStatusLabels } from '@/lib/constants';
import { cn } from '@/lib/utils';

type RoomStatus = 'available' | 'maintenance';

interface RoomType {
  id: string;
  name: string;
  base_price: number;
}

interface Room {
  id: string;
  room_number: string;
  room_type_id: string | null;
  status: RoomStatus;
  notes: string | null;
  room_types?: RoomType;
  room_type_name?: string;
  base_price?: number;
}

export default function Rooms() {
  const [rooms, setRooms] = useState<Room[]>([]);
  const [roomTypes, setRoomTypes] = useState<RoomType[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [isDialogOpen, setIsDialogOpen] = useState(false);
  const [isDeleteDialogOpen, setIsDeleteDialogOpen] = useState(false);
  const [editingRoom, setEditingRoom] = useState<Room | null>(null);
  const [deletingRoom, setDeletingRoom] = useState<Room | null>(null);
  const [formData, setFormData] = useState({ room_number: '', room_type_id: '', status: 'available' as RoomStatus, notes: '' });
  const { isAdmin } = useAuth();
  const { toast } = useToast();

  const fetchData = async () => {
    try {
      const [roomsRes, typesRes] = await Promise.all([roomsApi.getAll(), roomTypesApi.getAll()]);
      setRooms((roomsRes.data || []).map((r: any) => ({ ...r, room_types: { id: r.room_type_id, name: r.room_type_name, base_price: r.base_price } })));
      setRoomTypes(typesRes.data || []);
    } catch (error) {
      console.error('Error fetching rooms:', error);
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    fetchData();
  }, []);

  const openCreateDialog = () => { setEditingRoom(null); setFormData({ room_number: '', room_type_id: '', status: 'available', notes: '' }); setIsDialogOpen(true); };
  const openEditDialog = (room: Room) => { setEditingRoom(room); setFormData({ room_number: room.room_number, room_type_id: room.room_type_id || '', status: room.status, notes: room.notes || '' }); setIsDialogOpen(true); };

  const handleSubmit = async () => {
    if (!formData.room_number.trim()) { toast({ variant: 'destructive', title: 'Lỗi', description: 'Vui lòng nhập số phòng' }); return; }
    try {
      const apiData = { roomNumber: formData.room_number.trim(), roomTypeId: formData.room_type_id || null, status: formData.status, notes: formData.notes.trim() || null };
      if (editingRoom) { const { error } = await roomsApi.update(editingRoom.id, apiData); if (error) throw error; }
      else { const { error } = await roomsApi.create(apiData); if (error) throw error; }
      toast({ title: 'Thành công', description: editingRoom ? 'Đã cập nhật phòng' : 'Đã thêm phòng mới' });
      setIsDialogOpen(false); fetchData();
    } catch (error: any) { toast({ variant: 'destructive', title: 'Lỗi', description: error.message || 'Không thể lưu phòng' }); }
  };

  const handleDelete = async () => {
    if (!deletingRoom) return;
    try {
      const { error } = await roomsApi.delete(deletingRoom.id); if (error) throw error;
      toast({ title: 'Thành công', description: 'Đã xóa phòng' }); setIsDeleteDialogOpen(false); fetchData();
    } catch (error: any) { toast({ variant: 'destructive', title: 'Lỗi', description: error.message || 'Không thể xóa phòng' }); }
  };

  if (isLoading) return (<div className="space-y-6"><h1 className="text-3xl font-bold">Quản lý Phòng</h1><div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">{[1,2,3,4].map(i => <Skeleton key={i} className="h-40" />)}</div></div>);

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <h1 className="text-3xl font-bold">Quản lý Phòng</h1>
        {isAdmin && <Button onClick={openCreateDialog}><Plus className="h-4 w-4 mr-2" />Thêm phòng</Button>}
      </div>

      {rooms.length === 0 ? (
        <Card><CardContent className="flex flex-col items-center justify-center py-12"><BedDouble className="h-12 w-12 text-muted-foreground mb-4" /><p className="text-muted-foreground">Chưa có phòng nào</p>{isAdmin && <Button className="mt-4" onClick={openCreateDialog}>Thêm phòng đầu tiên</Button>}</CardContent></Card>
      ) : (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
          {rooms.map((room) => (
            <Card key={room.id} className={cn('transition-all hover:shadow-md', room.status === 'maintenance' && 'opacity-60')}>
              <CardHeader className="pb-3">
                <div className="flex items-center justify-between">
                  <CardTitle className="text-xl">Phòng {room.room_number}</CardTitle>
                  <Badge variant={room.status === 'available' ? 'default' : 'secondary'}>{roomStatusLabels[room.status]}</Badge>
                </div>
              </CardHeader>
              <CardContent className="space-y-3">
                {room.room_types && <div><p className="text-sm text-muted-foreground">Loại phòng</p><p className="font-medium">{room.room_types.name}</p><p className="text-sm text-primary">{formatCurrency(room.room_types.base_price)}/đêm</p></div>}
                {room.notes && <p className="text-sm text-muted-foreground">{room.notes}</p>}
                {isAdmin && <div className="flex gap-2 pt-2"><Button variant="outline" size="sm" className="flex-1" onClick={() => openEditDialog(room)}><Pencil className="h-4 w-4 mr-1" />Sửa</Button><Button variant="outline" size="sm" className="text-destructive hover:text-destructive" onClick={() => { setDeletingRoom(room); setIsDeleteDialogOpen(true); }}><Trash2 className="h-4 w-4" /></Button></div>}
              </CardContent>
            </Card>
          ))}
        </div>
      )}

      <Dialog open={isDialogOpen} onOpenChange={setIsDialogOpen}>
        <DialogContent>
          <DialogHeader><DialogTitle>{editingRoom ? 'Chỉnh sửa phòng' : 'Thêm phòng mới'}</DialogTitle></DialogHeader>
          <div className="space-y-4">
            <div className="space-y-2"><Label htmlFor="room_number">Số phòng *</Label><Input id="room_number" placeholder="VD: 101, A1..." value={formData.room_number} onChange={(e) => setFormData({ ...formData, room_number: e.target.value })} /></div>
            <div className="space-y-2"><Label htmlFor="room_type">Loại phòng</Label><Select value={formData.room_type_id} onValueChange={(v) => setFormData({ ...formData, room_type_id: v })}><SelectTrigger><SelectValue placeholder="Chọn loại phòng" /></SelectTrigger><SelectContent>{roomTypes.map((type) => <SelectItem key={type.id} value={type.id}>{type.name} - {formatCurrency(type.base_price)}</SelectItem>)}</SelectContent></Select></div>
            <div className="space-y-2"><Label htmlFor="status">Trạng thái</Label><Select value={formData.status} onValueChange={(v) => setFormData({ ...formData, status: v as RoomStatus })}><SelectTrigger><SelectValue /></SelectTrigger><SelectContent><SelectItem value="available">Sẵn sàng</SelectItem><SelectItem value="maintenance">Bảo trì</SelectItem></SelectContent></Select></div>
            <div className="space-y-2"><Label htmlFor="notes">Ghi chú</Label><Input id="notes" placeholder="Ghi chú thêm..." value={formData.notes} onChange={(e) => setFormData({ ...formData, notes: e.target.value })} /></div>
          </div>
          <DialogFooter><Button variant="outline" onClick={() => setIsDialogOpen(false)}>Hủy</Button><Button onClick={handleSubmit}>{editingRoom ? 'Cập nhật' : 'Thêm mới'}</Button></DialogFooter>
        </DialogContent>
      </Dialog>

      <AlertDialog open={isDeleteDialogOpen} onOpenChange={setIsDeleteDialogOpen}>
        <AlertDialogContent><AlertDialogHeader><AlertDialogTitle>Xác nhận xóa phòng?</AlertDialogTitle><AlertDialogDescription>Bạn có chắc muốn xóa phòng {deletingRoom?.room_number}? Hành động này không thể hoàn tác.</AlertDialogDescription></AlertDialogHeader><AlertDialogFooter><AlertDialogCancel>Hủy</AlertDialogCancel><AlertDialogAction onClick={handleDelete} className="bg-destructive text-destructive-foreground hover:bg-destructive/90">Xóa</AlertDialogAction></AlertDialogFooter></AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
