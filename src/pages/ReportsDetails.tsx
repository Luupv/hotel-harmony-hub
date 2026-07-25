import { Fragment, useEffect, useMemo, useState } from 'react';
import { Link, Navigate } from 'react-router-dom';
import { reportsApi, type RevenueReportParams } from '@/lib/db';
import { useAuth } from '@/contexts/AuthContext';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from '@/components/ui/select';
import {
  Table, TableBody, TableCell, TableHead, TableHeader, TableRow,
} from '@/components/ui/table';
import { formatCurrency } from '@/lib/constants';
import { ArrowLeft, Download, BedDouble, Bike, Wallet, HandCoins, ChevronDown, ChevronRight, Plus, Sparkles } from 'lucide-react';

type Mode = 'week' | 'month' | 'year' | 'pickMonth' | 'custom';
type FilterType = 'all' | 'deposit' | 'remaining';
type FilterCat = 'all' | 'bill' | 'room' | 'additional_room' | 'surcharge' | 'motorbike';

const CAT_LABEL: Record<string, string> = {
  bill: 'Bill',
  room: 'Phòng chính',
  additional_room: 'Phòng phụ',
  surcharge: 'Phụ thu',
  motorbike: 'Xe máy',
};

function currentMonthStr() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
}

export default function ReportsDetails() {
  const { isAdmin } = useAuth();
  const [mode, setMode] = useState<Mode>('month');
  const [pickedMonth, setPickedMonth] = useState(currentMonthStr());
  const today = new Date().toISOString().split('T')[0];
  const [startDate, setStartDate] = useState(today);
  const [endDate, setEndDate] = useState(today);
  const [filterType, setFilterType] = useState<FilterType>('all');
  const [filterCat, setFilterCat] = useState<FilterCat>('all');
  const [search, setSearch] = useState('');
  const [expanded, setExpanded] = useState<Record<string, boolean>>({});
  const [data, setData] = useState<Awaited<ReturnType<typeof reportsApi.getRevenueDetails>>['data'] | null>(null);
  const [loading, setLoading] = useState(true);

  if (!isAdmin) return <Navigate to="/dashboard" replace />;

  const params: RevenueReportParams = useMemo(() => {
    switch (mode) {
      case 'week': return { period: 'week' };
      case 'year': return { period: 'year' };
      case 'pickMonth': return { month: pickedMonth };
      case 'custom': return { period: 'custom', startDate, endDate };
      default: return { period: 'month' };
    }
  }, [mode, pickedMonth, startDate, endDate]);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      setLoading(true);
      try {
        const { data } = await reportsApi.getRevenueDetails(params);
        if (!cancelled && data) setData(data);
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => { cancelled = true; };
  }, [params]);

  const filtered = useMemo(() => {
    if (!data) return [];
    const s = search.trim().toLowerCase();
    return data.items.filter(it =>
      (filterType === 'all' || it.type === filterType) &&
      (filterCat === 'all' || it.category === filterCat) &&
      (!s || it.guestName?.toLowerCase().includes(s) || it.guestPhone?.toLowerCase().includes(s) || it.itemName?.toLowerCase().includes(s))
    );
  }, [data, filterType, filterCat, search]);

  // Group detail rows under the single bill row. Detail rows are never included in visible totals
  // unless user explicitly filters by a detail category.
  const flatMode = filterCat !== 'all' && filterCat !== 'bill';
  const primaryRows = useMemo(
    () => flatMode ? filtered : filtered.filter(it => !it.isDetail),
    [filtered, flatMode]
  );
  const childrenByKey = useMemo(() => {
    const map: Record<string, typeof filtered> = {};
    if (flatMode) return map;
    for (const it of filtered) {
      if (!it.isDetail) continue;
      const key = `${it.bookingId}::${it.type}`;
      (map[key] ||= []).push(it);
    }
    return map;
  }, [filtered, flatMode]);

  const visibleRows = flatMode ? filtered : primaryRows;
  const filteredTotal = visibleRows.reduce((sum, it) => sum + it.amount, 0);

  const exportCsv = () => {
    if (!visibleRows.length) return;
    const header = ['Ngày ghi nhận', 'Loại', 'Hạng mục', 'Tên phòng/xe', 'Khách', 'SĐT', 'Booking ID', 'Nhận', 'Trả', 'Trạng thái', 'Số tiền'];
    const rows = visibleRows.map(it => [
      it.date,
      it.type === 'deposit' ? 'Cọc' : 'Còn lại',
      CAT_LABEL[it.category] || it.category,
      it.itemName || '',
      it.guestName || '',
      it.guestPhone || '',
      it.bookingId,
      it.checkInDate ? String(it.checkInDate).split('T')[0] : '',
      it.checkOutDate ? String(it.checkOutDate).split('T')[0] : '',
      it.status,
      it.amount,
    ]);
    const csv = [header, ...rows]
      .map(r => r.map(v => `"${String(v).replace(/"/g, '""')}"`).join(','))
      .join('\n');
    const blob = new Blob(['\uFEFF' + csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `doanh-thu-chi-tiet_${data?.startDate}_${data?.endDate}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const totals = data?.totals || { total: 0, deposit: 0, remaining: 0, room: 0, motorbike: 0 };

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4">
        <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
          <div>
            <Button asChild variant="ghost" size="sm" className="mb-2 -ml-2">
              <Link to="/reports"><ArrowLeft className="h-4 w-4 mr-1" />Về báo cáo tổng</Link>
            </Button>
            <h1 className="text-2xl font-bold tracking-tight">Chi tiết doanh thu</h1>
            <p className="text-sm text-muted-foreground">
              Từng khoản tiền ghi nhận trong kỳ. Cọc theo ngày tạo booking · Còn lại theo ngày check-out.
            </p>
            {data && (
              <p className="text-xs text-muted-foreground mt-1">
                Kỳ: {new Date(data.startDate).toLocaleDateString('vi-VN')} → {new Date(data.endDate).toLocaleDateString('vi-VN')}
              </p>
            )}
          </div>
          <div className="flex flex-wrap items-end gap-2">
            <div>
              <Label className="text-xs text-muted-foreground">Xem theo</Label>
              <Select value={mode} onValueChange={(v) => setMode(v as Mode)}>
                <SelectTrigger className="w-[170px]"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="week">7 ngày qua</SelectItem>
                  <SelectItem value="month">Tháng này</SelectItem>
                  <SelectItem value="year">Năm nay</SelectItem>
                  <SelectItem value="pickMonth">Chọn tháng…</SelectItem>
                  <SelectItem value="custom">Khoảng ngày…</SelectItem>
                </SelectContent>
              </Select>
            </div>
            {mode === 'pickMonth' && (
              <div>
                <Label className="text-xs text-muted-foreground">Tháng</Label>
                <Input type="month" value={pickedMonth} onChange={(e) => setPickedMonth(e.target.value)} className="w-[160px]" />
              </div>
            )}
            {mode === 'custom' && (
              <>
                <div>
                  <Label className="text-xs text-muted-foreground">Từ ngày</Label>
                  <Input type="date" value={startDate} onChange={(e) => setStartDate(e.target.value)} className="w-[160px]" />
                </div>
                <div>
                  <Label className="text-xs text-muted-foreground">Đến ngày</Label>
                  <Input type="date" value={endDate} onChange={(e) => setEndDate(e.target.value)} className="w-[160px]" />
                </div>
              </>
            )}
            <Button variant="outline" size="sm" onClick={exportCsv} disabled={!visibleRows.length}>
              <Download className="h-4 w-4 mr-1" />Xuất CSV
            </Button>
          </div>
        </div>
      </div>

      {loading ? (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {[1,2,3,4].map(i => <Skeleton key={i} className="h-24" />)}
        </div>
      ) : (
        <>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-5">
            <Card className="border-l-4 border-l-primary">
              <CardHeader className="flex flex-row items-center justify-between pb-2">
                <CardTitle className="text-sm text-muted-foreground">Tổng thu</CardTitle>
                <Sparkles className="h-4 w-4 text-primary" />
              </CardHeader>
              <CardContent>
                <p className="text-xl font-bold">{formatCurrency(totals.deposit + totals.remaining)}</p>
                <p className="text-[11px] text-muted-foreground mt-1">= Cọc trong kỳ + Còn lại (đã checkout)</p>
              </CardContent>
            </Card>
            <Card className="border-l-4 border-l-chart-3">
              <CardHeader className="flex flex-row items-center justify-between pb-2">
                <CardTitle className="text-sm text-muted-foreground">Cọc thu</CardTitle>
                <Wallet className="h-4 w-4 text-chart-3" />
              </CardHeader>
              <CardContent><p className="text-xl font-bold">{formatCurrency(totals.deposit)}</p></CardContent>
            </Card>
            <Card className="border-l-4 border-l-chart-2">
              <CardHeader className="flex flex-row items-center justify-between pb-2">
                <CardTitle className="text-sm text-muted-foreground">Còn lại (checkout)</CardTitle>
                <HandCoins className="h-4 w-4 text-chart-2" />
              </CardHeader>
              <CardContent><p className="text-xl font-bold">{formatCurrency(totals.remaining)}</p></CardContent>
            </Card>
            <Card className="border-l-4 border-l-primary">
              <CardHeader className="flex flex-row items-center justify-between pb-2">
                <CardTitle className="text-sm text-muted-foreground">Doanh thu phòng</CardTitle>
                <BedDouble className="h-4 w-4 text-primary" />
              </CardHeader>
              <CardContent><p className="text-xl font-bold">{formatCurrency(totals.room)}</p></CardContent>
            </Card>
            <Card className="border-l-4 border-l-chart-4">
              <CardHeader className="flex flex-row items-center justify-between pb-2">
                <CardTitle className="text-sm text-muted-foreground">Doanh thu xe máy</CardTitle>
                <Bike className="h-4 w-4 text-chart-4" />
              </CardHeader>
              <CardContent><p className="text-xl font-bold">{formatCurrency(totals.motorbike)}</p></CardContent>
            </Card>
          </div>

          <Card>
            <CardHeader>
              <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                <CardTitle>Danh sách khoản thu ({visibleRows.length})</CardTitle>
                <div className="flex flex-wrap gap-2">
                  <Select value={filterType} onValueChange={(v) => setFilterType(v as FilterType)}>
                    <SelectTrigger className="w-[140px]"><SelectValue /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value="all">Tất cả loại</SelectItem>
                      <SelectItem value="deposit">Chỉ cọc</SelectItem>
                      <SelectItem value="remaining">Chỉ còn lại</SelectItem>
                    </SelectContent>
                  </Select>
                  <Select value={filterCat} onValueChange={(v) => setFilterCat(v as FilterCat)}>
                    <SelectTrigger className="w-[140px]"><SelectValue /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value="all">Tất cả hạng mục</SelectItem>
                       <SelectItem value="bill">Bill</SelectItem>
                      <SelectItem value="room">Phòng chính</SelectItem>
                      <SelectItem value="additional_room">Phòng phụ</SelectItem>
                      <SelectItem value="surcharge">Phụ thu</SelectItem>
                      <SelectItem value="motorbike">Xe máy</SelectItem>
                    </SelectContent>
                  </Select>
                  <Input
                    placeholder="Tìm khách / SĐT / phòng"
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                    className="w-[220px]"
                  />
                </div>
              </div>
              <p className="text-sm text-muted-foreground mt-2">
                Tổng đang hiển thị: <span className="font-semibold text-foreground">{formatCurrency(filteredTotal)}</span>
              </p>
            </CardHeader>
            <CardContent>
              {!visibleRows.length ? (
                <div className="py-12 text-center text-muted-foreground">Không có khoản thu nào khớp bộ lọc.</div>
              ) : (
                <div className="overflow-x-auto">
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead className="w-8"></TableHead>
                        <TableHead>Ngày ghi nhận</TableHead>
                        <TableHead>Loại</TableHead>
                        <TableHead>Hạng mục</TableHead>
                        <TableHead>Phòng / Xe</TableHead>
                        <TableHead>Khách</TableHead>
                        <TableHead>Nhận → Trả</TableHead>
                        <TableHead className="text-right">Số tiền</TableHead>
                        <TableHead></TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {primaryRows.map((it, i) => {
                        const key = `${it.bookingId}::${it.type}`;
                        const children = childrenByKey[key] || [];
                        const isOpen = !!expanded[key];
                        const extrasTotal = children.reduce((s, c) => s + c.amount, 0);
                        return (
                          <Fragment key={`g-${key}-${i}`}>
                            <TableRow key={`p-${key}-${i}`}>
                              <TableCell className="p-1">
                                {children.length > 0 ? (
                                  <Button
                                    variant="ghost"
                                    size="icon"
                                    className="h-7 w-7"
                                    onClick={() => setExpanded(prev => ({ ...prev, [key]: !prev[key] }))}
                                    title={isOpen ? 'Ẩn hạng mục phụ' : `Hiện ${children.length} hạng mục phụ`}
                                  >
                                    {isOpen ? <ChevronDown className="h-4 w-4" /> : <ChevronRight className="h-4 w-4" />}
                                  </Button>
                                ) : null}
                              </TableCell>
                              <TableCell className="whitespace-nowrap">
                                {new Date(it.date).toLocaleDateString('vi-VN')}
                              </TableCell>
                              <TableCell>
                                <Badge variant={it.type === 'deposit' ? 'secondary' : 'default'}>
                                  {it.type === 'deposit' ? 'Cọc' : 'Còn lại'}
                                </Badge>
                              </TableCell>
                              <TableCell>
                                <span className="inline-flex items-center gap-1">
                                  {it.category === 'motorbike' ? <Bike className="h-3.5 w-3.5" /> : <BedDouble className="h-3.5 w-3.5" />}
                                  {CAT_LABEL[it.category] || it.category}
                                </span>
                              </TableCell>
                              <TableCell className="font-medium">
                                {it.itemName || '—'}
                                {children.length > 0 && !isOpen && (
                                  <button
                                    type="button"
                                    onClick={() => setExpanded(prev => ({ ...prev, [key]: true }))}
                                    className="ml-2 inline-flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground"
                                  >
                                    <Plus className="h-3 w-3" />
                                    {children.length} hạng mục phụ ({formatCurrency(extrasTotal)})
                                  </button>
                                )}
                              </TableCell>
                              <TableCell>
                                <div className="text-sm">{it.guestName || '—'}</div>
                                <div className="text-xs text-muted-foreground">{it.guestPhone || ''}</div>
                              </TableCell>
                              <TableCell className="whitespace-nowrap text-xs text-muted-foreground">
                                {it.checkInDate ? new Date(it.checkInDate).toLocaleDateString('vi-VN') : '—'}
                                {' → '}
                                {it.checkOutDate ? new Date(it.checkOutDate).toLocaleDateString('vi-VN') : '—'}
                              </TableCell>
                              <TableCell className="text-right font-semibold">
                                {formatCurrency(it.amount)}
                              </TableCell>
                              <TableCell>
                                <Button asChild variant="ghost" size="sm">
                                  <Link to={`/bookings/${it.bookingId}`}>Xem</Link>
                                </Button>
                              </TableCell>
                            </TableRow>
                            {isOpen && children.map((c, j) => (
                              <TableRow key={`c-${key}-${j}`} className="bg-muted/30">
                                <TableCell></TableCell>
                                <TableCell className="whitespace-nowrap text-xs text-muted-foreground">
                                  {new Date(c.date).toLocaleDateString('vi-VN')}
                                </TableCell>
                                <TableCell>
                                  <Badge variant="outline" className="text-xs">
                                    {c.type === 'deposit' ? 'Cọc' : 'Còn lại'}
                                  </Badge>
                                </TableCell>
                                <TableCell>
                                  <span className="inline-flex items-center gap-1 text-xs text-muted-foreground">
                                    {c.category === 'motorbike' ? <Bike className="h-3.5 w-3.5" /> : <Sparkles className="h-3.5 w-3.5" />}
                                    {CAT_LABEL[c.category] || c.category}
                                  </span>
                                </TableCell>
                                <TableCell className="pl-6 text-sm">↳ {c.itemName || '—'}</TableCell>
                                <TableCell></TableCell>
                                <TableCell></TableCell>
                                <TableCell className="text-right text-sm">
                                  {formatCurrency(c.amount)}
                                </TableCell>
                                <TableCell></TableCell>
                              </TableRow>
                            ))}
                          </Fragment>
                        );
                      })}
                    </TableBody>
                  </Table>
                </div>
              )}
            </CardContent>
          </Card>
        </>
      )}
    </div>
  );
}
