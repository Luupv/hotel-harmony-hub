import { useState, useEffect } from 'react';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import { Separator } from '@/components/ui/separator';
import { useToast } from '@/hooks/use-toast';
import { bookingsApi, roomsApi, pricePresetsApi } from '@/lib/db';
import { calculateRoomPrice } from '@/lib/pricing';
import { formatCurrency, formatDate } from '@/lib/constants';
import { AlertTriangle, ArrowRight } from 'lucide-react';

interface PricePreset {
  id: string;
  name: string;
  price: number;
  type: string;
}

interface Room {
  id: string;
  room_number: string;
  room_type?: {
    name: string;
    base_price: number;
  } | null;
}

interface ChangeRoomDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  bookingId: string;
  currentRoom: {
    id: string | null;
    room_number: string;
    room_type_name?: string;
  };
  checkInDate: string;
  checkInTime: string;
  checkOutDate: string;
  checkOutTime: string;
  currentRoomPrice: number;
  isLocked?: boolean;
  onSuccess: () => void;
}

export function ChangeRoomDialog({
  open,
  onOpenChange,
  bookingId,
  currentRoom,
  checkInDate,
  checkInTime,
  checkOutDate,
  checkOutTime,
  currentRoomPrice,
  isLocked = false,
  onSuccess,
}: ChangeRoomDialogProps) {
  const { toast } = useToast();
  const [rooms, setRooms] = useState<Room[]>([]);
  const [selectedRoomId, setSelectedRoomId] = useState('');
  const [selectedRoom, setSelectedRoom] = useState<Room | null>(null);
  const [conflictWarning, setConflictWarning] = useState<string | null>(null);
  const [isCheckingConflict, setIsCheckingConflict] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [pricePresets, setPricePresets] = useState<PricePreset[]>([]);
  const [useCustomPrice, setUseCustomPrice] = useState(false);
  const [customPrice, setCustomPrice] = useState('');
  const [calculatedPrice, setCalculatedPrice] = useState(0);

  // Calculate nights
  const getNights = () => {
    if (!checkInDate || !checkOutDate) return 1;
    try {
      const { nights } = calculateRoomPrice(checkInDate, checkOutDate, 1);
      return nights || 1;
    } catch {
      return 1;
    }
  };
  const nights = getNights();

  // Load rooms and presets when dialog opens
  useEffect(() => {
    if (!open) return;

    setSelectedRoomId('');
    setSelectedRoom(null);
    setConflictWarning(null);
    setUseCustomPrice(false);
    setCustomPrice('');
    setCalculatedPrice(currentRoomPrice);

    roomsApi.getAvailable(checkInDate, checkOutDate, checkInTime, checkOutTime).then(({ data, error }) => {
      if (error) {
        setRooms([]);
        toast({ variant: 'destructive', title: 'Không thể tải phòng trống', description: error.message });
        return;
      }
      const availableRooms = ((data as any[]) || []).map((r) => ({
        id: r.id,
        room_number: r.room_number,
        room_type: r.room_type || r.room_types || (r.room_type_name ? {
          name: r.room_type_name,
          base_price: r.base_price || 0,
        } : null),
      }));
      setRooms(availableRooms.filter((r) => r.id !== currentRoom.id));
    });

    pricePresetsApi.getAll().then(({ data }) => {
      const roomPresets = ((data as PricePreset[]) || [])
        .filter((p) => p.type === 'room')
        .sort((a, b) => a.price - b.price);
      setPricePresets(roomPresets);
    });
  }, [open, checkInDate, checkInTime, checkOutDate, checkOutTime, currentRoom.id, currentRoomPrice, toast]);

  // When a room is selected, check conflicts and calculate price
  useEffect(() => {
    if (!selectedRoomId) {
      setSelectedRoom(null);
      setConflictWarning(null);
      return;
    }

    const room = rooms.find((r) => r.id === selectedRoomId);
    setSelectedRoom(room || null);

    // Calculate price based on new room's base price
    if (!useCustomPrice && room?.room_type?.base_price) {
      try {
        const { totalRoomPrice } = calculateRoomPrice(checkInDate, checkOutDate, room.room_type.base_price);
        setCalculatedPrice(totalRoomPrice);
      } catch {
        setCalculatedPrice(currentRoomPrice);
      }
    }

    // Check conflicts
    checkConflicts(selectedRoomId);
  }, [selectedRoomId]);

  const checkConflicts = async (roomId: string) => {
    if (!roomId) return;
    setIsCheckingConflict(true);
    try {
      const { data, error } = await roomsApi.checkConflicts(
        roomId, checkInDate, checkOutDate, bookingId, checkInTime, checkOutTime
      );
      if (error) throw error;
      if (data && data.hasConflict && data.conflicts.length > 0) {
        const c = data.conflicts[0];
        setConflictWarning(
          `Phòng ${c.roomNumber}: Khách "${c.guestName}" đã đặt từ ${formatDate(c.checkInDate)} đến ${formatDate(c.checkOutDate)}`
        );
      } else {
        setConflictWarning(null);
      }
    } catch {
      setConflictWarning('Không thể kiểm tra xung đột lịch. Vui lòng thử lại.');
    } finally {
      setIsCheckingConflict(false);
    }
  };

  const handlePresetSelect = (price: number) => {
    setCustomPrice((price * nights).toString());
    setCalculatedPrice(price * nights);
  };

  const handleCustomPriceChange = (value: string) => {
    setCustomPrice(value);
    setCalculatedPrice(parseFloat(value) || 0);
  };

  const handleSubmit = async () => {
    if (!selectedRoomId) {
      toast({ variant: 'destructive', title: 'Lỗi', description: 'Vui lòng chọn phòng mới' });
      return;
    }

    if (conflictWarning) {
      toast({ variant: 'destructive', title: 'Lỗi', description: 'Phòng đã chọn bị trùng lịch' });
      return;
    }

    setIsSubmitting(true);
    try {
      const finalPrice = useCustomPrice ? calculatedPrice : calculatedPrice;
      const { error } = await bookingsApi.update(bookingId, {
        roomId: selectedRoomId,
        roomPrice: finalPrice,
      });

      if (error) throw error;

      toast({ title: 'Thành công', description: `Đã đổi sang phòng ${selectedRoom?.room_number}` });
      onOpenChange(false);
      onSuccess();
    } catch (error: any) {
      toast({
        variant: 'destructive',
        title: 'Lỗi',
        description: error.message || 'Không thể đổi phòng',
      });
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-md max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Đổi phòng</DialogTitle>
        </DialogHeader>
        <div className="space-y-4">
          {isLocked && (
            <div className="flex items-start gap-2 p-3 bg-amber-50 dark:bg-amber-950/40 border border-amber-300 rounded-lg text-amber-900 dark:text-amber-200">
              <AlertTriangle className="h-4 w-4 mt-0.5 shrink-0" />
              <div className="text-sm">
                <p className="font-medium">Phòng đã khóa (phòng yêu cầu)</p>
                <p>Booking này được đánh dấu "phòng yêu cầu". Vui lòng mở khóa trong trang chi tiết trước khi đổi phòng.</p>
              </div>
            </div>
          )}
          {/* Current room */}
          <div className="p-3 bg-muted/50 rounded-lg">
            <div className="flex justify-between items-center">
              <span className="text-sm text-muted-foreground">Phòng hiện tại</span>
              <span className="font-medium">
                {currentRoom.room_number}
                {currentRoom.room_type_name && (
                  <span className="text-muted-foreground ml-1">({currentRoom.room_type_name})</span>
                )}
              </span>
            </div>
            <div className="flex justify-between items-center mt-1">
              <span className="text-sm text-muted-foreground">Tiền phòng hiện tại</span>
              <span className="text-sm">{formatCurrency(currentRoomPrice)}</span>
            </div>
          </div>

          <div className="flex items-center justify-center">
            <ArrowRight className="h-5 w-5 text-muted-foreground" />
          </div>

          {/* New room selection */}
          <div className="space-y-2">
            <Label>Chọn phòng mới</Label>
            <Select value={selectedRoomId} onValueChange={setSelectedRoomId}>
              <SelectTrigger>
                <SelectValue placeholder="Chọn phòng..." />
              </SelectTrigger>
              <SelectContent>
                {rooms.map((room) => (
                  <SelectItem key={room.id} value={room.id}>
                    {room.room_number}
                    {room.room_type && ` - ${room.room_type.name} (${formatCurrency(room.room_type.base_price)}/đêm)`}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          {/* Conflict Warning */}
          {conflictWarning && (
            <div className="flex items-start gap-2 p-3 bg-destructive/10 border border-destructive/30 rounded-lg text-destructive">
              <AlertTriangle className="h-4 w-4 mt-0.5 shrink-0" />
              <div className="text-sm">
                <p className="font-medium">Xung đột lịch đặt phòng</p>
                <p>{conflictWarning}</p>
              </div>
            </div>
          )}

          {selectedRoom && (
            <>
              <Separator />

              {/* Custom Price Toggle */}
              <div className="flex items-center space-x-2">
                <Checkbox
                  id="change_room_custom_price"
                  checked={useCustomPrice}
                  onCheckedChange={(checked) => {
                    setUseCustomPrice(checked as boolean);
                    if (!checked && selectedRoom?.room_type?.base_price) {
                      setCustomPrice('');
                      try {
                        const { totalRoomPrice } = calculateRoomPrice(
                          checkInDate, checkOutDate, selectedRoom.room_type.base_price
                        );
                        setCalculatedPrice(totalRoomPrice);
                      } catch {
                        setCalculatedPrice(currentRoomPrice);
                      }
                    }
                  }}
                />
                <Label htmlFor="change_room_custom_price" className="text-sm font-normal cursor-pointer">
                  Sử dụng giá tùy chỉnh
                </Label>
              </div>

              {useCustomPrice && (
                <div className="space-y-3 p-3 border rounded-lg">
                  {pricePresets.length > 0 && (
                    <div className="space-y-2">
                      <Label className="text-xs text-muted-foreground">
                        Chọn nhanh (giá x {nights} đêm)
                      </Label>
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
                    <Label htmlFor="change_room_price">Tổng tiền phòng</Label>
                    <Input
                      id="change_room_price"
                      type="number"
                      value={customPrice}
                      onChange={(e) => handleCustomPriceChange(e.target.value)}
                      placeholder="Nhập tổng tiền"
                    />
                  </div>
                </div>
              )}

              <div className="p-3 bg-muted rounded-lg">
                <div className="flex justify-between">
                  <span className="text-muted-foreground">Tiền phòng mới ({nights} đêm)</span>
                  <span className="font-medium">{formatCurrency(calculatedPrice)}</span>
                </div>
              </div>
            </>
          )}
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)} disabled={isSubmitting}>
            Hủy
          </Button>
          <Button
            onClick={handleSubmit}
            disabled={isLocked || isSubmitting || isCheckingConflict || !!conflictWarning || !selectedRoomId}
          >
            {isSubmitting ? 'Đang lưu...' : 'Đổi phòng'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
