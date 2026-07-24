import { useState } from 'react';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { useToast } from '@/hooks/use-toast';
import { bookingsApi } from '@/lib/db';
import { formatCurrency } from '@/lib/constants';

interface EditDepositDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  bookingId: string;
  initialDeposit: number;
  totalAmount: number;
  onSuccess: () => void;
}

export function EditDepositDialog({
  open,
  onOpenChange,
  bookingId,
  initialDeposit,
  totalAmount,
  onSuccess,
}: EditDepositDialogProps) {
  const { toast } = useToast();
  const [deposit, setDeposit] = useState(initialDeposit.toString());
  const [isSubmitting, setIsSubmitting] = useState(false);

  const depositValue = parseFloat(deposit) || 0;
  const remaining = totalAmount - depositValue;

  const handleSubmit = async () => {
    setIsSubmitting(true);
    try {
      const { error } = await bookingsApi.update(bookingId, {
        deposit: depositValue,
      });

      if (error) throw error;

      toast({
        title: 'Thành công',
        description: 'Đã cập nhật tiền cọc',
      });

      onOpenChange(false);
      onSuccess();
    } catch (error: any) {
      toast({
        variant: 'destructive',
        title: 'Lỗi',
        description: error.message || 'Không thể cập nhật tiền cọc',
      });
    } finally {
      setIsSubmitting(false);
    }
  };

  // Reset form when dialog opens
  const handleOpenChange = (open: boolean) => {
    if (open) {
      setDeposit(initialDeposit.toString());
    }
    onOpenChange(open);
  };

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent className="max-w-sm">
        <DialogHeader>
          <DialogTitle>Chỉnh sửa tiền cọc</DialogTitle>
        </DialogHeader>
        <div className="space-y-4">
          <div className="space-y-2">
            <Label htmlFor="deposit">Tiền cọc</Label>
            <Input
              id="deposit"
              type="number"
              value={deposit}
              onChange={(e) => setDeposit(e.target.value)}
              placeholder="Nhập số tiền cọc"
            />
          </div>
          
          <div className="p-3 bg-muted rounded-lg space-y-2">
            <div className="flex justify-between text-sm">
              <span className="text-muted-foreground">Tổng cộng</span>
              <span>{formatCurrency(totalAmount)}</span>
            </div>
            <div className="flex justify-between text-sm">
              <span className="text-muted-foreground">Tiền cọc</span>
              <span className="text-green-600">-{formatCurrency(depositValue)}</span>
            </div>
            <div className="flex justify-between font-medium pt-2 border-t">
              <span>Còn lại</span>
              <span className={remaining > 0 ? 'text-destructive' : 'text-green-600'}>
                {formatCurrency(remaining)}
              </span>
            </div>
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
