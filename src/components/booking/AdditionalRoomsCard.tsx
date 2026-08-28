import { useState, useEffect } from 'react';
import { format, parseISO } from 'date-fns';
import { bookingsApi, roomsApi, pricePresetsApi } from '@/lib/db';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Checkbox } from '@/components/ui/checkbox';
import { DatePicker } from '@/components/ui/date-picker';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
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
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Separator } from '@/components/ui/separator';
import { Plus, Trash2, Home, AlertTriangle, Pencil, Clock } from 'lucide-react';
import { useToast } from '@/hooks/use-toast';
import { formatCurrency, formatDate } from '@/lib/constants';
import { calculateRoomPrice, getTodayLocalString } from '@/lib/pricing';

interface AdditionalRoom {
  id: string;
  room_id: string;
  room_number?: string;
  room_type_name?: string;
  base_price?: number;
  room_price: number;
  check_in_date?: string | null;
  check_out_date?: string | null;
  check_in_time?: string | null;
  check_out_time?: string | null;
}

interface Room {
  id: string;
  room_number: string;
  room_type?: {
    name: string;
    base_price: number;
  } | null;
  room_types?: {
    name: string;
    base_price: number;
  } | null;
}

interface PricePreset {
  id: string;
  name: string;
  price: number;
  type: string;
}

interface ConflictInfo {
  bookingId: string;
  guestName: string;
  checkInDate: string;
  checkOutDate: string;
  roomNumber: string;
}

interface AdditionalRoomsCardProps {
  bookingId: string;
  checkInDate: string;
  checkOutDate: string;
  status: string;
  additionalRooms: AdditionalRoom[];
  mainRoomId: string | null;
  onRefresh: () => void;
}

export default function AdditionalRoomsCard({
  bookingId,
  checkInDate,
  checkOutDate,
  status,
  additionalRooms,
  mainRoomId,
  onRefresh,
}: AdditionalRoomsCardProps) {
  const { toast } = useToast();
  const [isDialogOpen, setIsDialogOpen] = useState(false);
  const [availableRooms, setAvailableRooms] = useState<Room[]>([]);
  const [pricePresets, setPricePresets] = useState<PricePreset[]>([]);
  const [selectedRoomId, setSelectedRoomId] = useState('');
  const [useCustomPrice, setUseCustomPrice] = useState(false);
  const [customPrice, setCustomPrice] = useState('');
  const [calculatedPrice, setCalculatedPrice] = useState(0);
  const [deletingRoom, setDeletingRoom] = useState<AdditionalRoom | null>(null);
  const [isLoading, setIsLoading] = useState(false);

  // Date selection for additional room
  const [roomCheckIn, setRoomCheckIn] = useState('');
  const [roomCheckOut, setRoomCheckOut] = useState('');
  const [roomCheckInTime, setRoomCheckInTime] = useState('14:00');
  const [roomCheckOutTime, setRoomCheckOutTime] = useState('12:00');

  // Edit existing additional room (ngày/giờ/giá linh hoạt)
  const [editingRoom, setEditingRoom] = useState<AdditionalRoom | null>(null);
  const [editForm, setEditForm] = useState({
    checkIn: '', checkOut: '', checkInTime: '14:00', checkOutTime: '12:00', price: '',
  });
  const [isSavingEdit, setIsSavingEdit] = useState(false);
  
  // Conflict checking
  const [conflicts, setConflicts] = useState<ConflictInfo[]>([]);
  const [isCheckingConflicts, setIsCheckingConflicts] = useState(false);

  const canEdit = status === 'pending' || status === 'checked_in';

  // Calculate nights for current date range
  const getNights = (startDate: string, endDate: string) => {
    if (!startDate || !endDate) return 1;
    try {
      const { nights } = calculateRoomPrice(startDate, endDate, 1);
      return nights || 1;
    } catch {
      return 1;
    }
  };

  const nights = getNights(roomCheckIn, roomCheckOut);

  // Determine default dates based on booking status
  const getDefaultDates = () => {
    const today = getTodayLocalString();
    
    // If today is >= check-in date (already checked in or on check-in day), use today as start
    if (today >= checkInDate) {
      return { start: today, end: checkOutDate };
    }
    // If booking is in future, use check-in/check-out dates
    return { start: checkInDate, end: checkOutDate };
  };

  // Fetch available rooms when dates change
  const fetchAvailableRooms = async (startDate: string, endDate: string) => {
    if (!startDate || !endDate) {
      setAvailableRooms([]);
      return;
    }
    
    try {
      const { data } = await roomsApi.getAvailable(startDate, endDate);
      const normalizedRooms: Room[] = ((data as any[]) || []).map((r: any) => ({
        id: r.id,
        room_number: r.room_number,
        room_type: r.room_type || r.room_types || (r.room_type_name ? {
          name: r.room_type_name,
          base_price: r.base_price || 0,
        } : null),
      }));
      
      // Filter out main room and already added rooms
      const addedRoomIds = additionalRooms.map(r => r.room_id);
      const filtered = normalizedRooms.filter(
        r => r.id !== mainRoomId && !addedRoomIds.includes(r.id)
      );
      setAvailableRooms(filtered);
    } catch (error) {
      console.error('Error fetching available rooms:', error);
      setAvailableRooms([]);
    }
  };

  // Check conflicts when room or dates change
  const checkConflicts = async (roomId: string, startDate: string, endDate: string) => {
    if (!roomId || !startDate || !endDate) {
      setConflicts([]);
      return;
    }
    
    setIsCheckingConflicts(true);
    try {
      const { data } = await roomsApi.checkConflicts(roomId, startDate, endDate, bookingId);
      if (data && data.hasConflict) {
        setConflicts(data.conflicts);
      } else {
        setConflicts([]);
      }
    } catch (error) {
      console.error('Error checking conflicts:', error);
      setConflicts([]);
    } finally {
      setIsCheckingConflicts(false);
    }
  };

  // Open dialog with default dates
  const openAddRoomDialog = async () => {
    const { start, end } = getDefaultDates();
    setRoomCheckIn(start);
    setRoomCheckOut(end);
    setRoomCheckInTime('14:00');
    setRoomCheckOutTime('12:00');
    setSelectedRoomId('');
    setUseCustomPrice(false);
    setCustomPrice('');
    setCalculatedPrice(0);
    setConflicts([]);
    
    // Fetch price presets
    try {
      const { data: presetsData } = await pricePresetsApi.getAll();
      const roomPresets = ((presetsData as PricePreset[]) || [])
        .filter((p) => p.type === 'room')
        .sort((a, b) => a.price - b.price);
      setPricePresets(roomPresets);
    } catch (error) {
      console.error('Error fetching presets:', error);
    }
    
    // Fetch available rooms for default dates
    await fetchAvailableRooms(start, end);
    
    setIsDialogOpen(true);
  };

  // Handle date changes
  const handleDateChange = async (field: 'checkIn' | 'checkOut', value: string) => {
    if (field === 'checkIn') {
      setRoomCheckIn(value);
      // Reset room selection when dates change
      setSelectedRoomId('');
      setConflicts([]);
      if (value && roomCheckOut) {
        await fetchAvailableRooms(value, roomCheckOut);
      }
    } else {
      setRoomCheckOut(value);
      setSelectedRoomId('');
      setConflicts([]);
      if (roomCheckIn && value) {
        await fetchAvailableRooms(roomCheckIn, value);
      }
    }
  };

  // Handle room selection
  const handleRoomSelect = async (roomId: string) => {
    setSelectedRoomId(roomId);
    
    if (roomId && roomCheckIn && roomCheckOut) {
      // Check for conflicts
      await checkConflicts(roomId, roomCheckIn, roomCheckOut);
      
      // Calculate price if not using custom price
      if (!useCustomPrice) {
        const room = availableRooms.find(r => r.id === roomId);
        const roomType = room?.room_type || room?.room_types;
        if (roomType?.base_price) {
          const { totalRoomPrice } = calculateRoomPrice(roomCheckIn, roomCheckOut, roomType.base_price);
          setCalculatedPrice(totalRoomPrice);
        }
      }
    }
  };

  // Calculate price when dates or room changes
  useEffect(() => {
    if (useCustomPrice) return;
    
    if (!selectedRoomId || !roomCheckIn || !roomCheckOut) {
      setCalculatedPrice(0);
      return;
    }
    const room = availableRooms.find(r => r.id === selectedRoomId);
    const roomType = room?.room_type || room?.room_types;
    if (!roomType?.base_price) {
      setCalculatedPrice(0);
      return;
    }
    const { totalRoomPrice } = calculateRoomPrice(roomCheckIn, roomCheckOut, roomType.base_price);
    setCalculatedPrice(totalRoomPrice);
  }, [selectedRoomId, roomCheckIn, roomCheckOut, availableRooms, useCustomPrice]);

  const handlePresetSelect = (price: number) => {
    setCustomPrice((price * nights).toString());
    setCalculatedPrice(price * nights);
  };

  const handleCustomPriceChange = (value: string) => {
    setCustomPrice(value);
    const numValue = parseFloat(value) || 0;
    setCalculatedPrice(numValue);
  };

  const handleAddRoom = async () => {
    if (!selectedRoomId) {
      toast({
        variant: 'destructive',
        title: 'Lỗi',
        description: 'Vui lòng chọn phòng',
      });
      return;
    }

    if (roomCheckOut < roomCheckIn) {
      toast({
        variant: 'destructive',
        title: 'Lỗi',
        description: 'Ngày trả phòng không được trước ngày nhận phòng',
      });
      return;
    }

    if (conflicts.length > 0) {
      toast({
        variant: 'destructive',
        title: 'Lỗi',
        description: 'Phòng đã bị xung đột lịch đặt. Vui lòng chọn phòng hoặc ngày khác.',
      });
      return;
    }

    setIsLoading(true);
    try {
      const { error } = await bookingsApi.addRoom(bookingId, {
        roomId: selectedRoomId,
        roomPrice: calculatedPrice,
        checkInDate: roomCheckIn,
        checkOutDate: roomCheckOut,
        checkInTime: roomCheckInTime,
        checkOutTime: roomCheckOutTime,
      });

      if (error) throw error;

      toast({
        title: 'Thành công',
        description: 'Đã thêm phòng vào booking',
      });

      setIsDialogOpen(false);
      onRefresh();
    } catch (error: any) {
      toast({
        variant: 'destructive',
        title: 'Lỗi',
        description: error.message || 'Không thể thêm phòng',
      });
    } finally {
      setIsLoading(false);
    }
  };

  const openEditRoom = (room: AdditionalRoom) => {
    setEditingRoom(room);
    setEditForm({
      checkIn: (room.check_in_date || checkInDate || '').slice(0, 10),
      checkOut: (room.check_out_date || checkOutDate || '').slice(0, 10),
      checkInTime: (room.check_in_time || '14:00:00').slice(0, 5),
      checkOutTime: (room.check_out_time || '12:00:00').slice(0, 5),
      price: String(Number(room.room_price || 0)),
    });
  };

  const handleSaveEditRoom = async () => {
    if (!editingRoom) return;
    if (`${editForm.checkOut} ${editForm.checkOutTime}` <= `${editForm.checkIn} ${editForm.checkInTime}`) {
      toast({ variant: 'destructive', title: 'Lỗi', description: 'Thời điểm trả phòng phải sau thời điểm nhận phòng' });
      return;
    }
    setIsSavingEdit(true);
    try {
      const { error } = await bookingsApi.updateBookingRoom(bookingId, editingRoom.id, {
        roomPrice: parseFloat(editForm.price) || 0,
        checkInDate: editForm.checkIn,
        checkOutDate: editForm.checkOut,
        checkInTime: editForm.checkInTime,
        checkOutTime: editForm.checkOutTime,
      });
      if (error) throw error;
      toast({ title: 'Thành công', description: 'Đã cập nhật phòng bổ sung' });
      setEditingRoom(null);
      onRefresh();
    } catch (error: any) {
      toast({ variant: 'destructive', title: 'Lỗi', description: error.message || 'Không thể cập nhật phòng' });
    } finally {
      setIsSavingEdit(false);
    }
  };

  const handleDeleteRoom = async () => {
    if (!deletingRoom) return;

    setIsLoading(true);
    try {
      const { error } = await bookingsApi.removeRoom(bookingId, deletingRoom.id);

      if (error) throw error;

      toast({
        title: 'Thành công',
        description: 'Đã xóa phòng khỏi booking',
      });

      setDeletingRoom(null);
      onRefresh();
    } catch (error) {
      toast({
        variant: 'destructive',
        title: 'Lỗi',
        description: 'Không thể xóa phòng',
      });
    } finally {
      setIsLoading(false);
    }
  };

  const totalAdditionalRoomPrice = additionalRooms.reduce(
    (sum, r) => sum + Number(r.room_price || 0),
    0
  );

  return (
    <>
      <Card>
        <CardHeader className="flex flex-row items-center justify-between">
          <CardTitle className="flex items-center gap-2">
            <Home className="h-5 w-5" />
            Phòng bổ sung
          </CardTitle>
          {canEdit && (
            <Button size="sm" variant="outline" onClick={openAddRoomDialog}>
              <Plus className="h-4 w-4 mr-1" />
              Thêm phòng
            </Button>
          )}
        </CardHeader>
        <CardContent className="space-y-4">
          {additionalRooms.length === 0 ? (
            <p className="text-sm text-muted-foreground text-center py-4">
              Chưa có phòng bổ sung
            </p>
          ) : (
            <>
              {additionalRooms.map((room) => (
                <div
                  key={room.id}
                  className="flex justify-between items-center p-3 bg-muted/50 rounded-lg"
                >
                  <div>
                    <span className="font-medium">
                      Phòng {room.room_number || 'N/A'}
                    </span>
                    {room.room_type_name && (
                      <span className="text-sm text-muted-foreground ml-2">
                        ({room.room_type_name})
                      </span>
                    )}
                    <div className="text-xs text-muted-foreground mt-1">
                      {room.check_in_date
                        ? `${formatDate(room.check_in_date)} ${(room.check_in_time || '14:00:00').slice(0, 5)} → ${formatDate(room.check_out_date || '')} ${(room.check_out_time || '12:00:00').slice(0, 5)}`
                        : 'Theo lịch booking chính'}
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <span className="font-medium">{formatCurrency(room.room_price)}</span>
                    {canEdit && (
                      <Button
                        size="sm"
                        variant="ghost"
                        className="h-6 w-6 p-0"
                        onClick={() => openEditRoom(room)}
                      >
                        <Pencil className="h-3 w-3" />
                      </Button>
                    )}
                    {canEdit && (
                      <Button
                        size="sm"
                        variant="ghost"
                        className="h-6 w-6 p-0 text-destructive hover:text-destructive"
                        onClick={() => setDeletingRoom(room)}
                      >
                        <Trash2 className="h-3 w-3" />
                      </Button>
                    )}
                  </div>
                </div>
              ))}
              <Separator />
              <div className="flex justify-between font-medium">
                <span>Tổng tiền phòng bổ sung</span>
                <span>{formatCurrency(totalAdditionalRoomPrice)}</span>
              </div>
            </>
          )}
        </CardContent>
      </Card>

      {/* Add Room Dialog */}
      <Dialog open={isDialogOpen} onOpenChange={setIsDialogOpen}>
        <DialogContent className="max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>Thêm phòng bổ sung</DialogTitle>
          </DialogHeader>
          <div className="space-y-4">
            {/* Date selection */}
            <div className="grid grid-cols-2 gap-4">
              <div className="space-y-2">
                <Label>Ngày nhận phòng *</Label>
                <DatePicker
                  id="room_check_in"
                  value={roomCheckIn}
                  onChange={(value) => handleDateChange('checkIn', value)}
                />
              </div>
              <div className="space-y-2">
                <Label>Ngày trả phòng *</Label>
                <DatePicker
                  id="room_check_out"
                  value={roomCheckOut}
                  onChange={(value) => handleDateChange('checkOut', value)}
                  min={roomCheckIn}
                />
              </div>
            </div>

            {/* Giờ linh hoạt */}
            <div className="grid grid-cols-2 gap-4">
              <div className="space-y-2">
                <Label className="flex items-center gap-1"><Clock className="h-3 w-3" /> Giờ nhận</Label>
                <Input
                  type="time"
                  value={roomCheckInTime}
                  onChange={(e) => setRoomCheckInTime(e.target.value)}
                />
              </div>
              <div className="space-y-2">
                <Label className="flex items-center gap-1"><Clock className="h-3 w-3" /> Giờ trả</Label>
                <Input
                  type="time"
                  value={roomCheckOutTime}
                  onChange={(e) => setRoomCheckOutTime(e.target.value)}
                />
              </div>
            </div>

            {/* Room selection */}
            <div className="space-y-2">
              <Label>Chọn phòng *</Label>
              <Select 
                value={selectedRoomId} 
                onValueChange={handleRoomSelect}
                disabled={!roomCheckIn || !roomCheckOut}
              >
                <SelectTrigger>
                  <SelectValue placeholder={
                    !roomCheckIn || !roomCheckOut
                      ? "Chọn ngày trước"
                      : "Chọn phòng"
                  } />
                </SelectTrigger>
                <SelectContent>
                  {availableRooms.length === 0 ? (
                    <div className="p-2 text-sm text-muted-foreground text-center">
                      Không có phòng trống
                    </div>
                  ) : (
                    availableRooms.map((room) => {
                      const roomType = room.room_type || room.room_types;
                      return (
                        <SelectItem key={room.id} value={room.id}>
                          Phòng {room.room_number}
                          {roomType && ` - ${roomType.name} (${formatCurrency(roomType.base_price)}/đêm)`}
                        </SelectItem>
                      );
                    })
                  )}
                </SelectContent>
              </Select>
            </div>

            {/* Conflict warning */}
            {conflicts.length > 0 && (
              <Alert variant="destructive">
                <AlertTriangle className="h-4 w-4" />
                <AlertDescription>
                  <p className="font-medium mb-2">Xung đột lịch đặt phòng:</p>
                  <ul className="space-y-1 text-sm">
                    {conflicts.map((c, idx) => (
                      <li key={idx}>
                        • Phòng <strong>{c.roomNumber}</strong>: Khách <strong>{c.guestName}</strong> đã đặt từ{' '}
                        <strong>{formatDate(c.checkInDate)}</strong> đến{' '}
                        <strong>{formatDate(c.checkOutDate)}</strong>
                      </li>
                    ))}
                  </ul>
                </AlertDescription>
              </Alert>
            )}

            {/* Custom Price Toggle */}
            <div className="flex items-center space-x-2">
              <Checkbox
                id="use_custom_price_additional"
                checked={useCustomPrice}
                onCheckedChange={(checked) => {
                  setUseCustomPrice(checked as boolean);
                  if (!checked) {
                    setCustomPrice('');
                    // Recalculate default price
                    if (selectedRoomId) {
                      const room = availableRooms.find(r => r.id === selectedRoomId);
                      const roomType = room?.room_type || room?.room_types;
                      if (roomType?.base_price) {
                        const { totalRoomPrice } = calculateRoomPrice(roomCheckIn, roomCheckOut, roomType.base_price);
                        setCalculatedPrice(totalRoomPrice);
                      }
                    }
                  }
                }}
              />
              <Label htmlFor="use_custom_price_additional" className="text-sm font-normal cursor-pointer">
                Sử dụng giá tùy chỉnh
              </Label>
            </div>

            {useCustomPrice && (
              <div className="space-y-3 p-3 border rounded-lg">
                {pricePresets.length > 0 && (
                  <div className="space-y-2">
                    <Label className="text-xs text-muted-foreground">Chọn nhanh (giá x {nights} đêm)</Label>
                    <div className="flex flex-wrap gap-2">
                      {pricePresets.map((preset) => (
                        <Button
                          key={preset.id}
                          type="button"
                          variant="outline"
                          size="sm"
                          onClick={() => handlePresetSelect(preset.price)}
                          className="text-xs"
                        >
                          {preset.name}: {formatCurrency(preset.price * nights)}
                        </Button>
                      ))}
                    </div>
                  </div>
                )}
                <div className="space-y-2">
                  <Label htmlFor="custom_price_additional">Tổng tiền phòng</Label>
                  <Input
                    id="custom_price_additional"
                    type="number"
                    value={customPrice}
                    onChange={(e) => handleCustomPriceChange(e.target.value)}
                    placeholder="Nhập tổng tiền"
                  />
                </div>
              </div>
            )}

            {calculatedPrice > 0 && (
              <div className="p-3 bg-muted rounded-lg">
                <div className="flex justify-between">
                  <span className="text-muted-foreground">Tiền phòng ({nights} đêm)</span>
                  <span className="font-medium">{formatCurrency(calculatedPrice)}</span>
                </div>
              </div>
            )}
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setIsDialogOpen(false)}>
              Hủy
            </Button>
            <Button 
              onClick={handleAddRoom} 
              disabled={isLoading || !selectedRoomId || conflicts.length > 0 || isCheckingConflicts}
            >
              {isLoading ? 'Đang thêm...' : 'Thêm phòng'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Delete Confirmation */}
      <AlertDialog open={!!deletingRoom} onOpenChange={() => setDeletingRoom(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Xác nhận xóa phòng</AlertDialogTitle>
            <AlertDialogDescription>
              Bạn có chắc muốn xóa Phòng {deletingRoom?.room_number} khỏi booking này?
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Hủy</AlertDialogCancel>
            <AlertDialogAction onClick={handleDeleteRoom} disabled={isLoading}>
              {isLoading ? 'Đang xóa...' : 'Xóa'}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
