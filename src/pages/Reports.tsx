import { useEffect, useMemo, useState } from 'react';
import { reportsApi, type RevenueReportParams } from '@/lib/db';
import { useAuth } from '@/contexts/AuthContext';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import {
  ComposedChart,
  Bar,
  Line,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
  BarChart,
  PieChart,
  Pie,
  Cell,
  Legend,
} from 'recharts';
import { formatCurrency } from '@/lib/constants';
import { Link, Navigate } from 'react-router-dom';
import { TrendingUp, Users, Percent, DollarSign, Bike, BedDouble, Wallet, HandCoins, ListChecks } from 'lucide-react';
import { Button } from '@/components/ui/button';

interface ReportData {
  period: string;
  startDate: string;
  endDate: string;
  summary: {
    totalRevenue: number;
    totalDeposit: number;
    totalRemaining: number;
    depositRoom: number;
    depositMoto: number;
    remainingRoom: number;
    remainingMoto: number;
    totalBookings: number;
    totalNewBookings: number;
    occupancyRate: number;
    avgRevenuePerBooking: number;
  };
  chartData: Array<{ date: string; rawDate: string; deposit: number; remaining: number; revenue: number }>;
  roomStats: Array<{ name: string; bookings: number; revenue: number }>;
  motorbikeStats: Array<{ name: string; rentals: number; revenue: number }>;
}

const COLORS = [
  'hsl(var(--primary))',
  'hsl(var(--chart-2))',
  'hsl(var(--chart-3))',
  'hsl(var(--chart-4))',
  'hsl(var(--chart-5))',
];

type Mode = 'week' | 'month' | 'year' | 'pickMonth' | 'custom';

function currentMonthStr() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
}

export default function Reports() {
  const [reportData, setReportData] = useState<ReportData | null>(null);
  const [mode, setMode] = useState<Mode>('month');
  const [pickedMonth, setPickedMonth] = useState<string>(currentMonthStr());
  const today = new Date().toISOString().split('T')[0];
  const [startDate, setStartDate] = useState<string>(today);
  const [endDate, setEndDate] = useState<string>(today);
  const [isLoading, setIsLoading] = useState(true);
  const { isAdmin } = useAuth();

  if (!isAdmin) {
    return <Navigate to="/dashboard" replace />;
  }

  const params: RevenueReportParams = useMemo(() => {
    switch (mode) {
      case 'week': return { period: 'week' };
      case 'year': return { period: 'year' };
      case 'pickMonth': return { month: pickedMonth };
      case 'custom': return { period: 'custom', startDate, endDate };
      case 'month':
      default: return { period: 'month' };
    }
  }, [mode, pickedMonth, startDate, endDate]);

  const fetchData = async () => {
    setIsLoading(true);
    try {
      const { data, error } = await reportsApi.getRevenue(params);
      if (error) {
        console.error('Error fetching reports:', error);
        return;
      }
      if (data) setReportData(data);
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    fetchData();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mode, pickedMonth, startDate, endDate]);

  const summary = reportData?.summary || {
    totalRevenue: 0, totalDeposit: 0, totalRemaining: 0,
    depositRoom: 0, depositMoto: 0, remainingRoom: 0, remainingMoto: 0,
    totalBookings: 0, totalNewBookings: 0,
    occupancyRate: 0, avgRevenuePerBooking: 0,
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col gap-4">
        <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
          <div>
            <h1 className="text-2xl font-bold tracking-tight">Báo cáo & Thống kê</h1>
            <p className="text-sm text-muted-foreground">
              Cọc tính vào ngày tạo booking · Phần còn lại tính vào ngày check-out
            </p>
            {reportData && (
              <p className="text-xs text-muted-foreground mt-1">
                Kỳ: {new Date(reportData.startDate).toLocaleDateString('vi-VN')} → {new Date(reportData.endDate).toLocaleDateString('vi-VN')}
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
            <Button asChild variant="outline" size="sm">
              <Link to="/reports/details"><ListChecks className="h-4 w-4 mr-1" />Xem chi tiết</Link>
            </Button>
          </div>
        </div>
      </div>

      {isLoading ? (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {[1, 2, 3, 4].map((i) => <Skeleton key={i} className="h-32" />)}
        </div>
      ) : (
        <>
          {/* Summary Cards */}
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <Card className="border-l-4 border-l-primary">
              <CardHeader className="flex flex-row items-center justify-between pb-2">
                <CardTitle className="text-sm font-medium text-muted-foreground">Tổng doanh thu</CardTitle>
                <DollarSign className="h-4 w-4 text-primary" />
              </CardHeader>
              <CardContent>
                <p className="text-2xl font-bold text-primary">{formatCurrency(summary.totalRevenue)}</p>
                <p className="mt-1 text-xs text-muted-foreground">Cọc + phần còn lại trong kỳ</p>
              </CardContent>
            </Card>

            <Card className="border-l-4 border-l-chart-3">
              <CardHeader className="flex flex-row items-center justify-between pb-2">
                <CardTitle className="text-sm font-medium text-muted-foreground">Tiền cọc thu</CardTitle>
                <Wallet className="h-4 w-4 text-chart-3" />
              </CardHeader>
              <CardContent>
                <p className="text-2xl font-bold">{formatCurrency(summary.totalDeposit)}</p>
                <p className="mt-1 text-xs text-muted-foreground">
                  Phòng {formatCurrency(summary.depositRoom)} · Xe {formatCurrency(summary.depositMoto)}
                </p>
              </CardContent>
            </Card>

            <Card className="border-l-4 border-l-chart-2">
              <CardHeader className="flex flex-row items-center justify-between pb-2">
                <CardTitle className="text-sm font-medium text-muted-foreground">Còn lại (checkout)</CardTitle>
                <HandCoins className="h-4 w-4 text-chart-2" />
              </CardHeader>
              <CardContent>
                <p className="text-2xl font-bold">{formatCurrency(summary.totalRemaining)}</p>
                <p className="mt-1 text-xs text-muted-foreground">
                  Phòng {formatCurrency(summary.remainingRoom)} · Xe {formatCurrency(summary.remainingMoto)}
                </p>
              </CardContent>
            </Card>

            <Card className="border-l-4 border-l-chart-4">
              <CardHeader className="flex flex-row items-center justify-between pb-2">
                <CardTitle className="text-sm font-medium text-muted-foreground">Công suất phòng</CardTitle>
                <Percent className="h-4 w-4 text-chart-4" />
              </CardHeader>
              <CardContent>
                <p className="text-2xl font-bold">{summary.occupancyRate.toFixed(1)}%</p>
                <p className="mt-1 text-xs text-muted-foreground">
                  {summary.totalBookings} đơn checkout · {summary.totalNewBookings} đơn mới
                </p>
              </CardContent>
            </Card>
          </div>

          {/* Revenue Chart */}
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <TrendingUp className="h-5 w-5" />
                Doanh thu theo ngày (Cọc + Còn lại)
              </CardTitle>
            </CardHeader>
            <CardContent>
              {!reportData?.chartData?.length ? (
                <div className="flex h-[300px] items-center justify-center text-muted-foreground">
                  Chưa có dữ liệu doanh thu trong kỳ này
                </div>
              ) : (
                <ResponsiveContainer width="100%" height={320}>
                  <ComposedChart data={reportData.chartData}>
                    <CartesianGrid strokeDasharray="3 3" className="stroke-muted" />
                    <XAxis dataKey="date" tick={{ fontSize: 12 }} />
                    <YAxis
                      tickFormatter={(v) => `${(v / 1000000).toFixed(1)}M`}
                      tick={{ fontSize: 12 }}
                    />
                    <Tooltip
                      formatter={(value: number, name: string) => {
                        const label = name === 'deposit' ? 'Cọc'
                          : name === 'remaining' ? 'Còn lại'
                          : 'Tổng';
                        return [formatCurrency(value), label];
                      }}
                      contentStyle={{
                        backgroundColor: 'hsl(var(--card))',
                        border: '1px solid hsl(var(--border))',
                        borderRadius: '8px',
                      }}
                    />
                    <Legend
                      formatter={(v) => v === 'deposit' ? 'Cọc' : v === 'remaining' ? 'Còn lại' : 'Tổng'}
                    />
                    <Bar dataKey="deposit" stackId="a" fill="hsl(var(--chart-3))" name="deposit" />
                    <Bar dataKey="remaining" stackId="a" fill="hsl(var(--chart-2))" name="remaining" />
                    <Line type="monotone" dataKey="revenue" stroke="hsl(var(--primary))" strokeWidth={2} name="revenue" dot={false} />
                  </ComposedChart>
                </ResponsiveContainer>
              )}
            </CardContent>
          </Card>

          {/* Room & Motorbike Stats */}
          <div className="grid gap-6 lg:grid-cols-2">
            <Card>
              <CardHeader>
                <CardTitle className="flex items-center gap-2">
                  <BedDouble className="h-5 w-5" />
                  Top phòng theo doanh thu
                </CardTitle>
              </CardHeader>
              <CardContent>
                {!reportData?.roomStats?.length ? (
                  <div className="flex h-[280px] items-center justify-center text-muted-foreground">
                    Chưa có dữ liệu phòng trong kỳ này
                  </div>
                ) : (
                  <ResponsiveContainer width="100%" height={280}>
                    <BarChart data={reportData.roomStats} layout="vertical">
                      <CartesianGrid strokeDasharray="3 3" className="stroke-muted" />
                      <XAxis type="number" tickFormatter={(v) => `${(v / 1000000).toFixed(1)}M`} tick={{ fontSize: 12 }} />
                      <YAxis dataKey="name" type="category" width={70} tick={{ fontSize: 12 }} />
                      <Tooltip
                        formatter={(value: number) => [formatCurrency(value), 'Doanh thu']}
                        contentStyle={{
                          backgroundColor: 'hsl(var(--card))',
                          border: '1px solid hsl(var(--border))',
                          borderRadius: '8px',
                        }}
                      />
                      <Bar dataKey="revenue" fill="hsl(var(--primary))" radius={[0, 4, 4, 0]} />
                    </BarChart>
                  </ResponsiveContainer>
                )}
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <CardTitle className="flex items-center gap-2">
                  <Bike className="h-5 w-5" />
                  Top xe máy theo doanh thu
                </CardTitle>
              </CardHeader>
              <CardContent>
                {!reportData?.motorbikeStats?.length ? (
                  <div className="flex h-[280px] items-center justify-center text-muted-foreground">
                    Chưa có dữ liệu xe trong kỳ này
                  </div>
                ) : (
                  <ResponsiveContainer width="100%" height={280}>
                    <PieChart>
                      <Pie
                        data={reportData.motorbikeStats}
                        cx="50%"
                        cy="50%"
                        innerRadius={60}
                        outerRadius={100}
                        paddingAngle={2}
                        dataKey="revenue"
                        nameKey="name"
                        label={({ name, revenue }) => `${name}: ${formatCurrency(Number(revenue))}`}
                        labelLine={{ stroke: 'hsl(var(--muted-foreground))' }}
                      >
                        {reportData.motorbikeStats.map((_, index) => (
                          <Cell key={`cell-${index}`} fill={COLORS[index % COLORS.length]} />
                        ))}
                      </Pie>
                      <Tooltip
                        formatter={(value: number, _n, props: any) => [
                          formatCurrency(value),
                          props.payload.name,
                        ]}
                        contentStyle={{
                          backgroundColor: 'hsl(var(--card))',
                          border: '1px solid hsl(var(--border))',
                          borderRadius: '8px',
                        }}
                      />
                      <Legend />
                    </PieChart>
                  </ResponsiveContainer>
                )}
              </CardContent>
            </Card>
          </div>
        </>
      )}
    </div>
  );
}
