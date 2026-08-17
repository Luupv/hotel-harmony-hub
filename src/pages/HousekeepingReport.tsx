import { useEffect, useState } from 'react';
import { housekeepingApi } from '@/lib/db';
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Badge } from '@/components/ui/badge';
import { Skeleton } from '@/components/ui/skeleton';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { toast } from 'sonner';
import { Sparkles, Save, RefreshCw, Search, History } from 'lucide-react';
import { formatCurrency } from '@/lib/constants';

interface Rate {
  roomTypeId: string;
  roomTypeName: string;
  kind: 'single' | 'double';
  price: number;
}

interface TodayRoom {
  roomNumber: string;
  roomTypeName: string;
  kind: string;
  price: number;
  cleanedByName: string;
  cleanedAt: string;
}

interface CarriedOverRoom {
  roomNumber: string;
  roomTypeName: string;
  price: number;
  dirtySince: string;
  status: string;
}

interface ReportData {
  year: string;
  month: string;
  today: string;
  monthly: { month: string; count: number; total: number }[];
  monthTotal: number;
  monthCount: number;
  yearTotal: number;
  byStaff: { name: string; count: number; total: number }[];
  byType: { roomTypeName: string; kind: string; price: number; count: number; total: number }[];
  todayRooms: TodayRoom[];
  todayCount: number;
  todayTotal: number;
  carriedOver: CarriedOverRoom[];
}

interface HistoryItem {
  id: string;
  roomNumber: string;
  roomTypeName: string;
  kind: string;
  price: number;
  cleanedByName: string;
  cleanedAt: string;
  note: string | null;
}

interface HistoryData {
  from: string;
  to: string;
  items: HistoryItem[];
  count: number;
  total: number;
  byStaff: { name: string; count: number; total: number }[];
  byDate: { date: string; count: number; total: number }[];
}

const todayMonth = new Date().toISOString().slice(0, 7);

// Ngày hiện tại theo giờ Việt Nam (UTC+7)
const vnDate = (offsetDays = 0) => {
  const d = new Date(Date.now() + 7 * 60 * 60 * 1000 + offsetDays * 86400000);
  return d.toISOString().slice(0, 10);
};

type PresetKey = 'today' | 'yesterday' | 'thisWeek' | 'lastWeek' | 'thisMonth' | 'lastMonth' | 'custom';

function presetRange(key: PresetKey): { from: string; to: string } {
  const today = vnDate();
  const now = new Date(`${today}T00:00:00Z`);
  const dow = (now.getUTCDay() + 6) % 7; // thứ 2 = 0
  const iso = (d: Date) => d.toISOString().slice(0, 10);
  const shift = (days: number) => {
    const d = new Date(now);
    d.setUTCDate(d.getUTCDate() + days);
    return d;
  };
  switch (key) {
    case 'yesterday':
      return { from: vnDate(-1), to: vnDate(-1) };
    case 'thisWeek':
      return { from: iso(shift(-dow)), to: today };
    case 'lastWeek':
      return { from: iso(shift(-dow - 7)), to: iso(shift(-dow - 1)) };
    case 'thisMonth':
      return { from: `${today.slice(0, 7)}-01`, to: today };
    case 'lastMonth': {
      const d = new Date(`${today.slice(0, 7)}-01T00:00:00Z`);
      d.setUTCDate(0); // ngày cuối tháng trước
      return { from: `${iso(d).slice(0, 7)}-01`, to: iso(d) };
    }
    default:
      return { from: today, to: today };
  }
}

export default function HousekeepingReport() {
  const [rates, setRates] = useState<Rate[]>([]);
  const [report, setReport] = useState<ReportData | null>(null);
  const [month, setMonth] = useState(todayMonth);
  const [isLoading, setIsLoading] = useState(true);
  const [savingId, setSavingId] = useState<string | null>(null);

  // Tra cứu lịch sử dọn phòng
  const [preset, setPreset] = useState<PresetKey>('today');
  const [range, setRange] = useState(() => presetRange('today'));
  const [staffQuery, setStaffQuery] = useState('');
  const [history, setHistory] = useState<HistoryData | null>(null);
  const [historyLoading, setHistoryLoading] = useState(false);

  const loadHistory = async (r = range, staff = staffQuery) => {
    setHistoryLoading(true);
    try {
      const { data, error } = await housekeepingApi.getHistory({
        from: r.from,
        to: r.to,
        staff: staff.trim() || undefined,
      });
      if (error) throw error;
      setHistory(data as HistoryData);
    } catch (err: any) {
      toast.error(err?.message || 'Không tra cứu được lịch sử dọn phòng');
    } finally {
      setHistoryLoading(false);
    }
  };

  useEffect(() => {
    loadHistory(range, staffQuery);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [range.from, range.to]);

  const applyPreset = (key: PresetKey) => {
    setPreset(key);
    if (key !== 'custom') setRange(presetRange(key));
  };

  const load = async (m = month) => {
    setIsLoading(true);
    try {
      const [ratesRes, reportRes] = await Promise.all([
        housekeepingApi.getRates(),
        housekeepingApi.getRateReport({ month: m, year: m.slice(0, 4) }),
      ]);
      if (ratesRes.error) throw ratesRes.error;
      if (reportRes.error) throw reportRes.error;
      setRates(ratesRes.data?.rates || []);
      setReport(reportRes.data as ReportData);
    } catch (err: any) {
      toast.error(err?.message || 'Không tải được báo cáo dọn phòng');
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    load(month);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [month]);

  const handleSave = async (rate: Rate) => {
    setSavingId(rate.roomTypeId);
    try {
      const { error } = await housekeepingApi.updateRate(rate.roomTypeId, {
        price: Number(rate.price),
        kind: rate.kind,
      });
      if (error) throw error;
      toast.success(`Đã lưu giá dọn ${rate.roomTypeName}`);
      load(month);
    } catch (err: any) {
      toast.error(err?.message || 'Không lưu được giá');
    } finally {
      setSavingId(null);
    }
  };

  const patch = (id: string, changes: Partial<Rate>) =>
    setRates((prev) => prev.map((r) => (r.roomTypeId === id ? { ...r, ...changes } : r)));

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-display font-bold tracking-tight">Dịch vụ dọn phòng</h1>
          <p className="text-sm text-muted-foreground">
            Giá công dọn theo loại phòng và tổng chi phí theo từng tháng
          </p>
        </div>
        <div className="flex items-end gap-2">
          <div className="space-y-1">
            <Label htmlFor="hk-month" className="text-xs">Tháng</Label>
            <Input
              id="hk-month"
              type="month"
              value={month}
              onChange={(e) => setMonth(e.target.value || todayMonth)}
              className="w-[160px]"
            />
          </div>
          <Button variant="outline" onClick={() => load(month)} disabled={isLoading}>
            <RefreshCw className="h-4 w-4 mr-2" /> Tải lại
          </Button>
        </div>
      </div>

      {isLoading ? (
        <Skeleton className="h-64 w-full" />
      ) : (
        <>
          <div className="grid gap-4 sm:grid-cols-3">
            <Card>
              <CardHeader className="pb-2">
                <CardDescription>Số lượt dọn tháng {month}</CardDescription>
              </CardHeader>
              <CardContent className="text-2xl font-bold">{report?.monthCount ?? 0}</CardContent>
            </Card>
            <Card>
              <CardHeader className="pb-2">
                <CardDescription>Tổng tiền tháng {month}</CardDescription>
              </CardHeader>
              <CardContent className="text-2xl font-bold text-primary">
                {formatCurrency(report?.monthTotal ?? 0)}
              </CardContent>
            </Card>
            <Card>
              <CardHeader className="pb-2">
                <CardDescription>Tổng năm {report?.year}</CardDescription>
              </CardHeader>
              <CardContent className="text-2xl font-bold">
                {formatCurrency(report?.yearTotal ?? 0)}
              </CardContent>
            </Card>
          </div>

          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2 text-base">
                <Sparkles className="h-4 w-4" /> Hôm nay đã dọn ({report?.today})
              </CardTitle>
              <CardDescription>
                {report?.todayCount ?? 0} lượt dọn — tổng {formatCurrency(report?.todayTotal ?? 0)}
              </CardDescription>
            </CardHeader>
            <CardContent>
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Phòng</TableHead>
                    <TableHead>Loại</TableHead>
                    <TableHead>Người dọn</TableHead>
                    <TableHead>Lúc</TableHead>
                    <TableHead className="text-right">Tiền công</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {(report?.todayRooms || []).map((t, i) => (
                    <TableRow key={`${t.roomNumber}-${i}`}>
                      <TableCell className="font-medium">{t.roomNumber}</TableCell>
                      <TableCell>
                        {t.roomTypeName}{' '}
                        <Badge variant="secondary">{t.kind === 'double' ? 'Đôi' : 'Đơn'}</Badge>
                      </TableCell>
                      <TableCell>{t.cleanedByName}</TableCell>
                      <TableCell>
                        {t.cleanedAt ? new Date(t.cleanedAt).toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' }) : '—'}
                      </TableCell>
                      <TableCell className="text-right font-medium">
                        {formatCurrency(t.price)}
                      </TableCell>
                    </TableRow>
                  ))}
                  {(report?.todayRooms?.length ?? 0) === 0 && (
                    <TableRow>
                      <TableCell colSpan={5} className="text-center text-muted-foreground">
                        Hôm nay chưa có phòng nào được dọn
                      </TableCell>
                    </TableRow>
                  )}
                </TableBody>
              </Table>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2 text-base">
                <History className="h-4 w-4" /> Tra cứu lịch sử dọn phòng
              </CardTitle>
              <CardDescription>
                Xem ai đã dọn phòng nào — chọn hôm qua, tuần trước, tháng trước hoặc khoảng ngày cụ thể
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="flex flex-wrap items-end gap-2">
                <div className="space-y-1">
                  <Label className="text-xs">Khoảng thời gian</Label>
                  <Select value={preset} onValueChange={(v) => applyPreset(v as PresetKey)}>
                    <SelectTrigger className="w-[170px]">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="today">Hôm nay</SelectItem>
                      <SelectItem value="yesterday">Hôm qua</SelectItem>
                      <SelectItem value="thisWeek">Tuần này</SelectItem>
                      <SelectItem value="lastWeek">Tuần trước</SelectItem>
                      <SelectItem value="thisMonth">Tháng này</SelectItem>
                      <SelectItem value="lastMonth">Tháng trước</SelectItem>
                      <SelectItem value="custom">Tùy chọn</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
                <div className="space-y-1">
                  <Label htmlFor="hk-from" className="text-xs">Từ ngày</Label>
                  <Input
                    id="hk-from"
                    type="date"
                    className="w-[150px]"
                    value={range.from}
                    onChange={(e) => {
                      setPreset('custom');
                      setRange((r) => ({ ...r, from: e.target.value || r.from }));
                    }}
                  />
                </div>
                <div className="space-y-1">
                  <Label htmlFor="hk-to" className="text-xs">Đến ngày</Label>
                  <Input
                    id="hk-to"
                    type="date"
                    className="w-[150px]"
                    value={range.to}
                    onChange={(e) => {
                      setPreset('custom');
                      setRange((r) => ({ ...r, to: e.target.value || r.to }));
                    }}
                  />
                </div>
                <div className="space-y-1">
                  <Label htmlFor="hk-staff" className="text-xs">Nhân viên</Label>
                  <Input
                    id="hk-staff"
                    placeholder="Tên người dọn"
                    className="w-[180px]"
                    value={staffQuery}
                    onChange={(e) => setStaffQuery(e.target.value)}
                    onKeyDown={(e) => e.key === 'Enter' && loadHistory(range, staffQuery)}
                  />
                </div>
                <Button onClick={() => loadHistory(range, staffQuery)} disabled={historyLoading}>
                  <Search className="h-4 w-4 mr-2" /> Tra cứu
                </Button>
              </div>

              {historyLoading ? (
                <Skeleton className="h-40 w-full" />
              ) : (
                <>
                  <div className="flex flex-wrap gap-4 text-sm">
                    <span>
                      Tổng lượt dọn: <b>{history?.count ?? 0}</b>
                    </span>
                    <span>
                      Tổng tiền công:{' '}
                      <b className="text-primary">{formatCurrency(history?.total ?? 0)}</b>
                    </span>
                  </div>

                  {(history?.byStaff?.length ?? 0) > 0 && (
                    <div className="flex flex-wrap gap-2">
                      {history!.byStaff.map((s) => (
                        <Badge key={s.name} variant="secondary" className="text-xs">
                          {s.name}: {s.count} lượt — {formatCurrency(s.total)}
                        </Badge>
                      ))}
                    </div>
                  )}

                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead>Ngày</TableHead>
                        <TableHead>Phòng</TableHead>
                        <TableHead>Loại</TableHead>
                        <TableHead>Người dọn</TableHead>
                        <TableHead className="text-right">Tiền công</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {(history?.items || []).map((it) => (
                        <TableRow key={it.id}>
                          <TableCell className="whitespace-nowrap">
                            {it.cleanedAt
                              ? new Date(it.cleanedAt).toLocaleString('vi-VN', {
                                  day: '2-digit',
                                  month: '2-digit',
                                  year: 'numeric',
                                  hour: '2-digit',
                                  minute: '2-digit',
                                })
                              : '—'}
                          </TableCell>
                          <TableCell className="font-medium">{it.roomNumber}</TableCell>
                          <TableCell>
                            {it.roomTypeName}{' '}
                            <Badge variant="secondary">{it.kind === 'double' ? 'Đôi' : 'Đơn'}</Badge>
                          </TableCell>
                          <TableCell>{it.cleanedByName}</TableCell>
                          <TableCell className="text-right font-medium">
                            {formatCurrency(it.price)}
                          </TableCell>
                        </TableRow>
                      ))}
                      {(history?.items?.length ?? 0) === 0 && (
                        <TableRow>
                          <TableCell colSpan={5} className="text-center text-muted-foreground">
                            Không có lượt dọn nào trong khoảng này
                          </TableCell>
                        </TableRow>
                      )}
                    </TableBody>
                  </Table>
                </>
              )}
            </CardContent>
          </Card>

          {(report?.carriedOver?.length ?? 0) > 0 && (
            <Card className="border-amber-500/40">
              <CardHeader>
                <CardTitle className="text-base">Phòng tồn từ hôm trước (dời sang hôm nay)</CardTitle>
                <CardDescription>
                  Trả phòng trước hôm nay nhưng chưa dọn xong — vẫn nằm trong danh sách cần dọn
                </CardDescription>
              </CardHeader>
              <CardContent>
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Phòng</TableHead>
                      <TableHead>Loại</TableHead>
                      <TableHead>Chờ từ</TableHead>
                      <TableHead className="text-right">Tiền công dự kiến</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {(report?.carriedOver || []).map((c, i) => (
                      <TableRow key={`${c.roomNumber}-${i}`}>
                        <TableCell className="font-medium">{c.roomNumber}</TableCell>
                        <TableCell>{c.roomTypeName}</TableCell>
                        <TableCell>
                          {c.dirtySince ? new Date(c.dirtySince).toLocaleString('vi-VN') : '—'}
                        </TableCell>
                        <TableCell className="text-right font-medium">
                          {formatCurrency(c.price)}
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </CardContent>
            </Card>
          )}



          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2 text-base">
                <Sparkles className="h-4 w-4" /> Bảng giá công dọn phòng
              </CardTitle>
              <CardDescription>Mặc định: phòng đơn 35.000đ, phòng đôi 45.000đ</CardDescription>
            </CardHeader>
            <CardContent className="space-y-3">
              {rates.length === 0 && (
                <p className="text-sm text-muted-foreground">Chưa có loại phòng nào.</p>
              )}
              {rates.map((r) => (
                <div key={r.roomTypeId} className="flex flex-wrap items-center gap-3">
                  <span className="min-w-[160px] font-medium">{r.roomTypeName}</span>
                  <Select
                    value={r.kind}
                    onValueChange={(v) => patch(r.roomTypeId, { kind: v as 'single' | 'double' })}
                  >
                    <SelectTrigger className="w-[130px]">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="single">Phòng đơn</SelectItem>
                      <SelectItem value="double">Phòng đôi</SelectItem>
                    </SelectContent>
                  </Select>
                  <Input
                    type="number"
                    min={0}
                    step={1000}
                    className="w-[140px]"
                    value={r.price}
                    onChange={(e) => patch(r.roomTypeId, { price: Number(e.target.value) })}
                  />
                  <Button
                    size="sm"
                    onClick={() => handleSave(r)}
                    disabled={savingId === r.roomTypeId}
                  >
                    <Save className="h-4 w-4 mr-1" /> Lưu
                  </Button>
                </div>
              ))}
            </CardContent>
          </Card>

          <div className="grid gap-4 lg:grid-cols-2">
            <Card>
              <CardHeader>
                <CardTitle className="text-base">Tổng theo từng tháng ({report?.year})</CardTitle>
              </CardHeader>
              <CardContent>
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Tháng</TableHead>
                      <TableHead className="text-right">Lượt dọn</TableHead>
                      <TableHead className="text-right">Thành tiền</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {(report?.monthly || []).map((m) => (
                      <TableRow key={m.month}>
                        <TableCell>{m.month}</TableCell>
                        <TableCell className="text-right">{m.count}</TableCell>
                        <TableCell className="text-right font-medium">
                          {formatCurrency(m.total)}
                        </TableCell>
                      </TableRow>
                    ))}
                    {(report?.monthly?.length ?? 0) === 0 && (
                      <TableRow>
                        <TableCell colSpan={3} className="text-center text-muted-foreground">
                          Chưa có dữ liệu
                        </TableCell>
                      </TableRow>
                    )}
                  </TableBody>
                </Table>
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <CardTitle className="text-base">Chi tiết tháng {report?.month}</CardTitle>
              </CardHeader>
              <CardContent className="space-y-6">
                <div>
                  <p className="text-xs uppercase text-muted-foreground mb-2">Theo nhân viên</p>
                  <Table>
                    <TableBody>
                      {(report?.byStaff || []).map((s) => (
                        <TableRow key={s.name}>
                          <TableCell>{s.name}</TableCell>
                          <TableCell className="text-right">{s.count} lượt</TableCell>
                          <TableCell className="text-right font-medium">
                            {formatCurrency(s.total)}
                          </TableCell>
                        </TableRow>
                      ))}
                      {(report?.byStaff?.length ?? 0) === 0 && (
                        <TableRow>
                          <TableCell colSpan={3} className="text-center text-muted-foreground">
                            Chưa có dữ liệu
                          </TableCell>
                        </TableRow>
                      )}
                    </TableBody>
                  </Table>
                </div>
                <div>
                  <p className="text-xs uppercase text-muted-foreground mb-2">Theo loại phòng</p>
                  <Table>
                    <TableBody>
                      {(report?.byType || []).map((t) => (
                        <TableRow key={`${t.roomTypeName}-${t.price}`}>
                          <TableCell>
                            {t.roomTypeName}{' '}
                            <Badge variant="secondary">
                              {t.kind === 'double' ? 'Đôi' : 'Đơn'}
                            </Badge>
                          </TableCell>
                          <TableCell className="text-right">
                            {t.count} × {formatCurrency(t.price)}
                          </TableCell>
                          <TableCell className="text-right font-medium">
                            {formatCurrency(t.total)}
                          </TableCell>
                        </TableRow>
                      ))}
                      {(report?.byType?.length ?? 0) === 0 && (
                        <TableRow>
                          <TableCell colSpan={3} className="text-center text-muted-foreground">
                            Chưa có dữ liệu
                          </TableCell>
                        </TableRow>
                      )}
                    </TableBody>
                  </Table>
                </div>
              </CardContent>
            </Card>
          </div>
        </>
      )}
    </div>
  );
}
