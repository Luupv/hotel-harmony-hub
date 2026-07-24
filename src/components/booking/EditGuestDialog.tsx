import { useState } from 'react';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { useToast } from '@/hooks/use-toast';
import { bookingsApi } from '@/lib/db';

interface EditGuestDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  bookingId: string;
  initialData: {
    guest_name: string;
    guest_phone: string;
  };
  onSuccess: () => void;
}

export function EditGuestDialog({ 
  open, 
  onOpenChange, 
  bookingId, 
  initialData, 
  onSuccess 
}: EditGuestDialogProps) {
  const { toast } = useToast();
  const [form, setForm] = useState({
    guest_name: initialData.guest_name,
    guest_phone: initialData.guest_phone,
  });
  const [isSubmitting, setIsSubmitting] = useState(false);

  const handleSubmit = async () => {
    if (!form.guest_name.trim() || !form.guest_phone.trim()) {
      toast({
        variant: 'destructive',
        title: 'Lỗi',
        description: 'Vui lòng điền tên và số điện thoại khách',
      });
      return;
    }

    setIsSubmitting(true);
    try {
      const { error } = await bookingsApi.update(bookingId, {
        guestName: form.guest_name.trim(),
        guestPhone: form.guest_phone.trim(),
      });

      if (error) throw error;

      toast({
        title: 'Thành công',
        description: 'Đã cập nhật thông tin khách',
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

  // Reset form when dialog opens with new data
  const handleOpenChange = (isOpen: boolean) => {
    if (isOpen) {
      setForm({
        guest_name: initialData.guest_name,
        guest_phone: initialData.guest_phone,
      });
    }
    onOpenChange(isOpen);
  };

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>Chỉnh sửa thông tin khách</DialogTitle>
        </DialogHeader>
        <div className="space-y-4">
          <div className="space-y-2">
            <Label htmlFor="guest_name">Tên khách *</Label>
            <Input
              id="guest_name"
              value={form.guest_name}
              onChange={(e) => setForm({ ...form, guest_name: e.target.value })}
              placeholder="Nhập tên khách"
            />
          </div>
          <div className="space-y-2">
            <Label htmlFor="guest_phone">Số điện thoại *</Label>
            <Input
              id="guest_phone"
              value={form.guest_phone}
              onChange={(e) => setForm({ ...form, guest_phone: e.target.value })}
              placeholder="Nhập số điện thoại"
            />
          </div>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)} disabled={isSubmitting}>
            Hủy
          </Button>
          <Button onClick={handleSubmit} disabled={isSubmitting}>
            {isSubmitting ? 'Đang lưu...' : 'Lưu thay đổi'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
