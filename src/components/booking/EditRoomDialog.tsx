import { useState, useEffect } from 'react';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Separator } from '@/components/ui/separator';
import { Checkbox } from '@/components/ui/checkbox';
import { DatePicker } from '@/components/ui/date-picker';
import { useToast } from '@/hooks/use-toast';
import { bookingsApi, roomsApi, pricePresetsApi } from '@/lib/db';
import { calculateRoomPrice } from '@/lib/pricing';
import { formatCurrency, formatDate } from '@/lib/constants';
import { AlertTriangle } from 'lucide-react';

interface PricePreset {
  id: string;
  name: string;
  price: number;
  type: string;
}

interface EditRoomDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  bookingId: string;
  initialData: {
    room_id: string | null;
    check_in_date: string;
    check_in_time: string;
    check_out_date: string;
    check_out_time: string;
    room_price: number;
    current_room?: {
      room_number: string;
      room_type?: { name: string; base_price: number } | null;
    } | null;
  };
  onSuccess: () => void;
}

export function EditRoomDialog({
  open,
  onOpenChange,
  bookingId,
  initialData,
  onSuccess,
}: EditRoomDialogProps) {
  const { toast } = useToast();
  const [pricePresets, setPricePresets] = useState<PricePreset[]>([]);
  const [form, setForm] = useState({
    check_in_date: '',
    check_in_time: '',
    check_out_date: '',
    check_out_time: '',
  });
  const [useCustomPrice, setUseCustomPrice] = useState(false);
  const [customPrice, setCustomPrice] = useState('');
  const [calculatedPrice, setCalculatedPrice] = useState(0);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [conflictWarning, setConflictWarning] = useState<string | null>(null);
  const [isCheckingConflict, setIsCheckingConflict] = useState(false);

  // Parse date string to get YYYY-MM-DD format
  const parseToDateInputValue = (dateStr: string): string => {
    if (!dateStr) return '';
    // If already in YYYY-MM-DD format
    if (/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) {
      return dateStr;
    }
    // Try to parse other formats
    try {
      const date = new Date(dateStr);
      if (isNaN(date.getTime())) return '';
      const year = date.getFullYear();
      const month = String(date.getMonth() + 1).padStart(2, '0');
      const day = String(date.getDate()).padStart(2, '0');
      return `${year}-${month}-${day}`;
    } catch {
      return '';
    }
  };

  // Parse time string to get HH:MM format
  const parseToTimeInputValue = (timeStr: string): string => {
    if (!timeStr) return '';
    // If contains ":", take first 5 chars
    if (timeStr.includes(':')) {
      return timeStr.slice(0, 5);
    }
    return timeStr;
  };

  // Initialize form when dialog opens
  useEffect(() => {
    if (open) {
      const checkInDate = parseToDateInputValue(initialData.check_in_date);
      const checkOutDate = parseToDateInputValue(initialData.check_out_date);
      const checkInTime = parseToTimeInputValue(initialData.check_in_time);
      const checkOutTime = parseToTimeInputValue(initialData.check_out_time);

      setForm({
        check_in_date: checkInDate,
        check_in_time: checkInTime,
        check_out_date: checkOutDate,
        check_out_time: checkOutTime,
      });
      setCalculatedPrice(initialData.room_price);
      setUseCustomPrice(false);
      setCustomPrice('');
      setConflictWarning(null);

      // Fetch price presets
      pricePresetsApi.getAll().then(({ data }) => {
        const roomPresets = ((data as PricePreset[]) || [])
          .filter((p) => p.type === 'room')
          .sort((a, b) => a.price - b.price);
        setPricePresets(roomPresets);
      });
    }
  }, [open, initialData]);

  // Check for booking conflicts when dates change
  const checkConflicts = async (checkInDate: string, checkOutDate: string, checkInTime = form.check_in_time, checkOutTime = form.check_out_time) => {
    if (!checkInDate || !checkOutDate || !initialData.room_id) {
      setConflictWarning(null);
      return;
    }

    // If dates haven't changed, no need to check
    if (
      checkInDate === parseToDateInputValue(initialData.check_in_date) &&
      checkOutDate === parseToDateInputValue(initialData.check_out_date) &&
      checkInTime === parseToTimeInputValue(initialData.check_in_time) &&
      checkOutTime === parseToTimeInputValue(initialData.check_out_time)
    ) {
      setConflictWarning(null);
      return;
    }

    setIsCheckingConflict(true);
    try {
      // Use the new check-conflicts API
      const { data, error } = await roomsApi.checkConflicts(
        initialData.room_id,
        checkInDate,
        checkOutDate,
        bookingId,
        checkInTime,
        checkOutTime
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
    } catch (error) {
      console.error('Error checking conflicts:', error);
      setConflictWarning('Không thể kiểm tra xung đột lịch. Vui lòng thử lại.');
    } finally {
      setIsCheckingConflict(false);
    }
  };

  // Calculate price when form changes (only when not using custom price)
  useEffect(() => {
    if (useCustomPrice) return;

    if (!form.check_in_date || !form.check_out_date) {
      return;
    }

    const basePrice = initialData.current_room?.room_type?.base_price;
    if (!basePrice) {
      // If no base price, keep original price
      setCalculatedPrice(initialData.room_price);
      return;
    }

    try {
      const { totalRoomPrice } = calculateRoomPrice(
        form.check_in_date,
        form.check_out_date,
        basePrice
      );
      setCalculatedPrice(totalRoomPrice);
    } catch (error) {
      console.error('Error calculating price:', error);
    }
  }, [form.check_in_date, form.check_out_date, useCustomPrice, initialData]);

  // Handle date changes
  const handleDateChange = (field: 'check_in_date' | 'check_out_date', value: string) => {
    const newForm = { ...form, [field]: value };
    setForm(newForm);

    // Check conflicts with new dates
    const newCheckIn = field === 'check_in_date' ? value : form.check_in_date;
    const newCheckOut = field === 'check_out_date' ? value : form.check_out_date;
    checkConflicts(newCheckIn, newCheckOut);
  };

  // Calculate nights
  const getNights = () => {
    if (!form.check_in_date || !form.check_out_date) return 1;
    try {
      const { nights } = calculateRoomPrice(form.check_in_date, form.check_out_date, 1);
      return nights || 1;
    } catch {
      return 1;
    }
  };

  const nights = getNights();

  const handlePresetSelect = (price: number) => {
    setCustomPrice((price * nights).toString());
    setCalculatedPrice(price * nights);
  };

  const handleCustomPriceChange = (value: string) => {
    setCustomPrice(value);
    const numValue = parseFloat(value) || 0;
    setCalculatedPrice(numValue);
  };

  const handleSubmit = async () => {
    if (!form.check_in_date || !form.check_out_date) {
      toast({
        variant: 'destructive',
        title: 'Lỗi',
        description: 'Vui lòng chọn ngày check-in và check-out',
      });
      return;
    }

    if (form.check_out_date < form.check_in_date) {
      toast({
        variant: 'destructive',
        title: 'Lỗi',
        description: 'Ngày trả phòng không được trước ngày nhận phòng',
      });
      return;
    }

    if (conflictWarning) {
      toast({
        variant: 'destructive',
        title: 'Lỗi',
        description: 'Ngày đã chọn trùng với booking khác. Vui lòng chọn ngày khác.',
      });
      return;
    }

    setIsSubmitting(true);
    try {
      const { error } = await bookingsApi.update(bookingId, {
        checkInDate: form.check_in_date,
        checkInTime: form.check_in_time,
        checkOutDate: form.check_out_date,
        checkOutTime: form.check_out_time,
        roomPrice: calculatedPrice,
      });

      if (error) throw error;

      toast({
        title: 'Thành công',
        description: 'Đã cập nhật thông tin phòng',
      });

      onOpenChange(false);
      onSuccess();
    } catch (error: any) {
      toast({
        variant: 'destructive',
        title: 'Lỗi',
        description: error.message || 'Không thể cập nhật thông tin',
      });
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-md max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Chỉnh sửa thông tin phòng</DialogTitle>
        </DialogHeader>
        <div className="space-y-4">
          {/* Room info (read-only) */}
          <div className="p-3 bg-muted/50 rounded-lg">
            <div className="flex justify-between items-center">
              <span className="text-sm text-muted-foreground">Phòng</span>
              <span className="font-medium">
                {initialData.current_room?.room_number || 'Chưa chọn'}
                {initialData.current_room?.room_type && (
                  <span className="text-muted-foreground ml-1">
                    ({initialData.current_room.room_type.name})
                  </span>
                )}
              </span>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-4">
            <div className="space-y-2">
              <Label>Ngày check-in</Label>
              <DatePicker
                id="check_in_date"
                value={form.check_in_date}
                onChange={(value) => handleDateChange('check_in_date', value)}
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="check_in_time">Giờ check-in</Label>
              <Input
                id="check_in_time"
                type="time"
                value={form.check_in_time}
                onChange={(e) => {
                  const value = e.target.value;
                  setForm({ ...form, check_in_time: value });
                  checkConflicts(form.check_in_date, form.check_out_date, value, form.check_out_time);
                }}
              />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-4">
            <div className="space-y-2">
              <Label>Ngày check-out</Label>
              <DatePicker
                id="check_out_date"
                value={form.check_out_date}
                onChange={(value) => handleDateChange('check_out_date', value)}
                min={form.check_in_date}
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="check_out_time">Giờ check-out</Label>
              <Input
                id="check_out_time"
                type="time"
                value={form.check_out_time}
                onChange={(e) => {
                  const value = e.target.value;
                  setForm({ ...form, check_out_time: value });
                  checkConflicts(form.check_in_date, form.check_out_date, form.check_in_time, value);
                }}
              />
            </div>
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

          <Separator />

          {/* Custom Price Toggle */}
          <div className="flex items-center space-x-2">
            <Checkbox
              id="use_custom_price"
              checked={useCustomPrice}
              onCheckedChange={(checked) => {
                setUseCustomPrice(checked as boolean);
                if (!checked) {
                  setCustomPrice('');
                  // Recalculate default price
                  const basePrice = initialData.current_room?.room_type?.base_price;
                  if (basePrice && form.check_in_date && form.check_out_date) {
                    const { totalRoomPrice } = calculateRoomPrice(
                      form.check_in_date,
                      form.check_out_date,
                      basePrice
                    );
                    setCalculatedPrice(totalRoomPrice);
                  }
                }
              }}
            />
            <Label htmlFor="use_custom_price" className="text-sm font-normal cursor-pointer">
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
                <Label htmlFor="custom_price">Tổng tiền phòng</Label>
                <Input
                  id="custom_price"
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
              <span className="text-muted-foreground">Tiền phòng ({nights} đêm)</span>
              <span className="font-medium">{formatCurrency(calculatedPrice)}</span>
            </div>
          </div>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)} disabled={isSubmitting}>
            Hủy
          </Button>
          <Button
            onClick={handleSubmit}
            disabled={isSubmitting || isCheckingConflict || !!conflictWarning}
          >
            {isSubmitting ? 'Đang lưu...' : 'Lưu thay đổi'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
