import { useState, useEffect } from 'react';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { useToast } from '@/hooks/use-toast';
import { bookingsApi } from '@/lib/db';
import { OtaBadge } from '@/components/OtaBadge';

interface EditNotesDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  bookingId: string;
  initialNotes: string | null;
  onSuccess: () => void;
}

// Tách dòng [OTA] ... khỏi ghi chú người dùng để nó luôn được bảo toàn
function splitOtaLine(raw: string | null): { otaLine: string | null; rest: string } {
  if (!raw) return { otaLine: null, rest: '' };
  const lines = raw.split(/\r?\n/);
  const idx = lines.findIndex((l) => /^\s*\[OTA\]/i.test(l));
  if (idx === -1) return { otaLine: null, rest: raw };
  const otaLine = lines[idx].trim();
  const rest = [...lines.slice(0, idx), ...lines.slice(idx + 1)].join('\n').trim();
  return { otaLine, rest };
}

export function EditNotesDialog({
  open,
  onOpenChange,
  bookingId,
  initialNotes,
  onSuccess,
}: EditNotesDialogProps) {
  const { toast } = useToast();
  const [otaLine, setOtaLine] = useState<string | null>(null);
  const [notes, setNotes] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);

  useEffect(() => {
    if (open) {
      const { otaLine, rest } = splitOtaLine(initialNotes);
      setOtaLine(otaLine);
      setNotes(rest);
    }
  }, [open, initialNotes]);

  const handleSubmit = async () => {
    setIsSubmitting(true);
    try {
      const trimmed = notes.trim();
      const merged = otaLine
        ? (trimmed ? `${otaLine}\n${trimmed}` : otaLine)
        : (trimmed || null);

      const { error } = await bookingsApi.update(bookingId, { notes: merged });
      if (error) throw error;

      toast({ title: 'Thành công', description: 'Đã cập nhật ghi chú' });
      onOpenChange(false);
      onSuccess();
    } catch (error: any) {
      toast({
        variant: 'destructive',
        title: 'Lỗi',
        description: error.message || 'Không thể cập nhật ghi chú',
      });
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>Chỉnh sửa ghi chú</DialogTitle>
        </DialogHeader>
        <div className="space-y-4">
          {otaLine && (
            <div className="rounded-md border border-dashed p-2 flex items-center gap-2 bg-muted/40">
              <OtaBadge notes={otaLine} />
              <span className="text-xs text-muted-foreground">
                Nguồn OTA được giữ nguyên tự động
              </span>
            </div>
          )}
          <div className="space-y-2">
            <Label htmlFor="notes">Ghi chú</Label>
            <Textarea
              id="notes"
              rows={5}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Ghi chú về booking (tùy chọn)"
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
