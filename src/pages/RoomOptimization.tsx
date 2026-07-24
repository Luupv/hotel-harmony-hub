import { useEffect, useState } from 'react';
import { optimizationApi } from '@/lib/db';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Skeleton } from '@/components/ui/skeleton';
import { Link } from 'react-router-dom';
import { toast } from 'sonner';
import { ArrowRight, Sparkles, RefreshCw, CheckCircle2, Info, Check } from 'lucide-react';

interface Move {
  booking_id: string;
  guest_name: string;
  check_in_date: string;
  check_out_date: string;
  from_room_id: string;
  from_room_number: string;
  to_room_id: string;
  to_room_number: string;
  reason?: string;
}
interface Group {
  typeId: string;
  typeName: string;
  roomCount: number;
  bookingCount: number;
  currentFragments: number;
  suggestedFragments: number;
  improvement: number;
  moves: Move[];
}

function fmtDate(d: string) {
  const [y, m, day] = d.split('-');
  return `${day}/${m}/${y}`;
}

export default function RoomOptimization() {
  const [loading, setLoading] = useState(true);
  const [applying, setApplying] = useState<string | null>(null);
  const [groups, setGroups] = useState<Group[]>([]);
  const [generatedAt, setGeneratedAt] = useState<string>('');

  async function load() {
    setLoading(true);
    try {
      const res = await optimizationApi.getSuggestions();
      if (res.error) throw res.error;
      setGroups(res.data?.groups || []);
      setGeneratedAt(res.data?.generated_at || '');
    } catch (err: any) {
      toast.error(err?.message || 'Lỗi tải gợi ý');
    } finally {
      setLoading(false);
    }
  }

  async function applyOne(m: Move) {
    if (!confirm(`Xác nhận đổi ${m.guest_name} từ phòng ${m.from_room_number} sang phòng ${m.to_room_number}?`)) return;
    setApplying(m.booking_id);
    try {
      const res = await optimizationApi.applyMove(m.booking_id, m.to_room_id);
      if (res.error) throw res.error;
      toast.success(`Đã đổi ${m.guest_name} sang phòng ${m.to_room_number}`);
      await load();
    } catch (err: any) {
      toast.error(err?.message || 'Không thể áp dụng đề xuất');
    } finally {
      setApplying(null);
    }
  }

  useEffect(() => {
    load();
  }, []);

  return (
    <div className="p-4 md:p-6 space-y-4 max-w-5xl mx-auto">
      <div className="flex items-center justify-between flex-wrap gap-3">
        <div>
          <h1 className="text-2xl font-bold flex items-center gap-2">
            <Sparkles className="w-6 h-6 text-primary" />
            Tối ưu phòng
          </h1>
          <p className="text-sm text-muted-foreground mt-1">
            Gợi ý sắp xếp lại phòng cùng loại (đôi ↔ đôi, đơn ↔ đơn) để giảm ngày trống xen kẽ.
            Chỉ hiển thị đề xuất — bạn tự quyết định có áp dụng hay không.
          </p>
        </div>
        <Button onClick={load} disabled={loading} variant="outline">
          <RefreshCw className={`w-4 h-4 mr-2 ${loading ? 'animate-spin' : ''}`} />
          Làm mới
        </Button>
      </div>

      {generatedAt && (
        <p className="text-xs text-muted-foreground">
          Cập nhật lúc: {new Date(generatedAt).toLocaleString('vi-VN')} • Phạm vi: 60 ngày tới •
          Bỏ qua booking đã khóa 🔒
        </p>
      )}

      {loading ? (
        <div className="space-y-3">
          <Skeleton className="h-32" />
          <Skeleton className="h-32" />
        </div>
      ) : groups.length === 0 ? (
        <Card>
          <CardContent className="py-12 text-center">
            <CheckCircle2 className="w-12 h-12 text-green-500 mx-auto mb-3" />
            <p className="text-lg font-medium">Lịch phòng đã tối ưu</p>
            <p className="text-sm text-muted-foreground mt-1">
              Không tìm thấy cách sắp xếp nào tốt hơn hiện tại.
            </p>
          </CardContent>
        </Card>
      ) : (
        groups.map((g) => (
          <Card key={g.typeId}>
            <CardHeader>
              <CardTitle className="flex items-center justify-between flex-wrap gap-2">
                <span>{g.typeName}</span>
                <div className="flex gap-2 flex-wrap">
                  <Badge variant="outline">{g.roomCount} phòng</Badge>
                  <Badge variant="outline">{g.bookingCount} booking</Badge>
                  {g.improvement > 0 && (
                    <Badge className="bg-green-600">
                      Giảm {g.improvement} ngày trống xen kẽ
                    </Badge>
                  )}
                </div>
              </CardTitle>
            </CardHeader>
            <CardContent>
              {g.moves.length === 0 ? (
                <p className="text-sm text-muted-foreground">
                  Không cần đổi phòng — cách sắp xếp hiện tại đã đủ tốt.
                </p>
              ) : (
                <div className="space-y-2">
                  <p className="text-sm text-muted-foreground mb-2">
                    Đề xuất {g.moves.length} thay đổi:
                  </p>
                  {g.moves.map((m) => (
                    <div
                      key={m.booking_id}
                      className="p-3 rounded-lg border bg-muted/30 space-y-2"
                    >
                      <div className="flex items-center justify-between gap-3 flex-wrap">
                        <div className="flex-1 min-w-[200px]">
                          <Link
                            to={`/bookings/${m.booking_id}`}
                            className="font-medium hover:underline"
                          >
                            {m.guest_name}
                          </Link>
                          <p className="text-xs text-muted-foreground">
                            {fmtDate(m.check_in_date)} → {fmtDate(m.check_out_date)}
                          </p>
                        </div>
                        <div className="flex items-center gap-2">
                          <Badge variant="secondary">Phòng {m.from_room_number}</Badge>
                          <ArrowRight className="w-4 h-4 text-muted-foreground" />
                          <Badge className="bg-primary">Phòng {m.to_room_number}</Badge>
                        </div>
                        <Button
                          size="sm"
                          onClick={() => applyOne(m)}
                          disabled={applying === m.booking_id}
                        >
                          <Check className="w-4 h-4 mr-1" />
                          {applying === m.booking_id ? 'Đang đổi...' : 'Đồng ý đổi'}
                        </Button>
                      </div>
                      {m.reason && (
                        <div className="flex items-start gap-2 text-xs text-muted-foreground bg-background/60 rounded p-2 border">
                          <Info className="w-3.5 h-3.5 mt-0.5 shrink-0 text-primary" />
                          <span>{m.reason}</span>
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </CardContent>
          </Card>
        ))
      )}
    </div>
  );
}
