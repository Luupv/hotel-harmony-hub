import { useEffect, useState, useMemo } from 'react';
import { Link } from 'react-router-dom';
import { bookingsApi } from '@/lib/db';
import { Card, CardContent } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Input } from '@/components/ui/input';
import { Skeleton } from '@/components/ui/skeleton';
import { Separator } from '@/components/ui/separator';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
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
import { Plus, Search, Eye, LogIn, LogOut, Phone, BedDouble, Calendar, CheckCircle2, Clock, XCircle, AlertTriangle } from 'lucide-react';
import { useToast } from '@/hooks/use-toast';
import { formatCurrency, formatDate, bookingStatusLabels } from '@/lib/constants';
import { calculateRoomPrice, calculateMotorbikePrice, getTodayLocalString, formatLocalDateString } from '@/lib/pricing';
import { OtaBadge } from '@/components/OtaBadge';


type BookingStatus = 'pending' | 'checked_in' | 'checked_out' | 'cancelled';

interface Booking {
  id: string;
  guest_name: string;
  guest_phone: string;
  check_in_date: string;
  check_out_date: string;
  status: BookingStatus;
  total_amount: number;
  room_price: number;
  deposit: number;
  base_price?: number;
  room_number?: string;
  notes?: string | null;
}


interface CheckoutData {
  booking: Booking;
  isEarlyCheckout: boolean;
  earlyCheckoutPrice: number;
  earlyAdditionalRoomsPrice: number;
  earlyMotorbikeTotal: number;
  additionalRoomTotal: number;
  motorbikeTotal: number;
  surchargeTotal: number;
  totalDeposit: number;
}

export default function Bookings() {
  const [bookings, setBookings] = useState<Booking[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [searchTerm, setSearchTerm] = useState('');
  const [activeTab, setActiveTab] = useState('active'); // 'active' | 'upcoming' | 'checkout' | 'all'
  const [checkoutData, setCheckoutData] = useState<CheckoutData | null>(null);
  const [isCheckoutDialogOpen, setIsCheckoutDialogOpen] = useState(false);
  const { toast } = useToast();

  const fetchData = async () => {
    try {
      const { data, error } = await bookingsApi.getAll();
      if (error) throw error;
      const formattedData = (data || []).map((b: any) => ({
        id: b.id,
        guest_name: b.guest_name,
        guest_phone: b.guest_phone,
        check_in_date: b.check_in_date,
        check_out_date: b.check_out_date,
        status: b.status,
        total_amount: b.total_amount,
        room_price: b.room_price || 0,
        deposit: b.deposit || 0,
        base_price: b.base_price,
        room_number: b.room_number,
        notes: b.notes,
      })) as Booking[];

      setBookings(formattedData);
    } catch (error) {
      console.error('Error fetching bookings:', error);
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    fetchData();
  }, []);

  // Sort bookings by check-in date (nearest first for all tabs)
  const sortedAndFilteredBookings = useMemo(() => {
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    const todayStr = formatLocalDateString(today);
    
    // Calculate date range for "upcoming" (today + next 2 days)
    const dayAfterTomorrow = new Date(today);
    dayAfterTomorrow.setDate(dayAfterTomorrow.getDate() + 2);
    const dayAfterTomorrowStr = formatLocalDateString(dayAfterTomorrow);
    
    let result = bookings;

    // Filter by search term
    if (searchTerm) {
      const term = searchTerm.toLowerCase();
      result = result.filter(
        (b) =>
          b.guest_name.toLowerCase().includes(term) ||
          b.guest_phone.includes(term) ||
          b.room_number?.toLowerCase().includes(term)
      );
    }

    // Filter by tab
    if (activeTab === 'active') {
      result = result.filter((b) => b.status === 'pending' || b.status === 'checked_in');
    } else if (activeTab === 'upcoming') {
      // All checked_in guests - sorted by nearest checkout date
      result = result.filter((b) => b.status === 'checked_in');
    } else if (activeTab === 'checkout') {
      result = result.filter((b) => b.status === 'checked_out');
    }
    // 'all' shows everything

    // Sort all tabs by nearest check-in date first
    result = [...result].sort((a, b) => {
      const aCheckIn = new Date(a.check_in_date).getTime();
      const bCheckIn = new Date(b.check_in_date).getTime();
      const aCheckOut = new Date(a.check_out_date).getTime();
      const bCheckOut = new Date(b.check_out_date).getTime();
      const todayTime = today.getTime();
      
      if (activeTab === 'upcoming') {
        // For upcoming tab, sort by check-out date ascending (soonest first), overdue first
        const aOverdue = aCheckOut < todayTime;
        const bOverdue = bCheckOut < todayTime;
        if (aOverdue !== bOverdue) return aOverdue ? -1 : 1; // Overdue first
        return aCheckOut - bCheckOut;
      } else if (activeTab === 'checkout') {
        // For checkout tab, sort by check-out date descending (most recent first)
        return bCheckOut - aCheckOut;
      } else {
        // For active/all tabs:
        // Priority 1: checked_in status first (they need attention)
        const statusPriority: Record<string, number> = { checked_in: 0, pending: 1, checked_out: 2, cancelled: 3 };
        const aPriority = statusPriority[a.status] ?? 4;
        const bPriority = statusPriority[b.status] ?? 4;
        
        if (aPriority !== bPriority) return aPriority - bPriority;
        
        // Priority 2: Sort by check-in date (nearest to today first)
        // Calculate absolute distance from today for both dates
        const aDistFromToday = Math.abs(aCheckIn - todayTime);
        const bDistFromToday = Math.abs(bCheckIn - todayTime);
        
        return aDistFromToday - bDistFromToday; // Nearest first
      }
    });

    return result;
  }, [bookings, searchTerm, activeTab]);

  // Stats for tabs
  const stats = useMemo(() => {
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    
    // Calculate date range for "upcoming" (today + next 2 days)
    const dayAfterTomorrow = new Date(today);
    dayAfterTomorrow.setDate(dayAfterTomorrow.getDate() + 2);
    const dayAfterTomorrowStr = formatLocalDateString(dayAfterTomorrow);
    
    const pending = bookings.filter(b => b.status === 'pending').length;
    const checkedIn = bookings.filter(b => b.status === 'checked_in').length;
    const checkedOut = bookings.filter(b => b.status === 'checked_out').length;
    // Count all checked_in guests for "Sắp trả" tab
    const upcoming = checkedIn;
    return { pending, checkedIn, checkedOut, upcoming, active: pending + checkedIn };
  }, [bookings]);

  const handleStatusChange = async (bookingId: string, newStatus: BookingStatus) => {
    try {
      if (newStatus === 'checked_in') {
        const { error } = await bookingsApi.checkIn(bookingId);
        if (error) throw error;
        toast({ title: 'Thành công', description: 'Đã cập nhật trạng thái' });
        fetchData();
      } else if (newStatus === 'checked_out') {
        // Show checkout confirmation dialog
        await openCheckoutDialog(bookingId);
      } else {
        const { error } = await bookingsApi.update(bookingId, { status: newStatus });
        if (error) throw error;
        toast({ title: 'Thành công', description: 'Đã cập nhật trạng thái' });
        fetchData();
      }
    } catch (error) {
      toast({ variant: 'destructive', title: 'Lỗi', description: 'Không thể cập nhật trạng thái' });
    }
  };

  const openCheckoutDialog = async (bookingId: string) => {
    const booking = bookings.find(b => b.id === bookingId);
    if (!booking) return;

    try {
      // Fetch full booking details to get motorbikes, surcharges, and additional rooms
      const { data: bookingDetails, error } = await bookingsApi.getById(bookingId);
      if (error) throw error;

      const motorbikes = bookingDetails?.motorbikes || bookingDetails?.booking_motorbikes || [];
      const surcharges = bookingDetails?.surcharges || [];
      const additionalRooms = bookingDetails?.additional_rooms || [];

      const motorbikeTotal = (motorbikes || []).reduce(
        (sum: number, m: any) => sum + Number(m.total_amount || 0), 0
      );
      const surchargeTotal = (surcharges || []).reduce(
        (sum: number, s: any) => sum + Number(s.amount || 0), 0
      );
      const additionalRoomTotal = (additionalRooms || []).reduce(
        (sum: number, r: any) => sum + Number(r.room_price || 0), 0
      );
      const motorbikeDeposit = (motorbikes || []).reduce(
        (sum: number, m: any) => sum + Number(m.deposit || 0), 0
      );
      const totalDeposit = Number(bookingDetails?.deposit || 0) + motorbikeDeposit;

      const today = getTodayLocalString();
      const isEarlyCheckout = today < booking.check_out_date;
      let earlyCheckoutPrice = booking.room_price;
      let earlyAdditionalRoomsPrice = additionalRoomTotal;
      let earlyMotorbikeTotal = motorbikeTotal;

      if (isEarlyCheckout) {
        try {
          // Calculate original nights
          const originalNights = calculateRoomPrice(
            booking.check_in_date,
            booking.check_out_date,
            1 // dummy price to get nights count
          ).nights || 1;
          
          // Calculate actual nights stayed
          const actualNights = calculateRoomPrice(
            booking.check_in_date,
            today,
            1 // dummy price to get nights count
          ).nights || 1;
          
          // Calculate price per night from actual room_price (preserves custom price)
          const actualRoomPrice = Number(bookingDetails?.room_price) || Number(booking.room_price) || 0;
          const pricePerNight = actualRoomPrice / originalNights;
          
          if (pricePerNight > 0) {
            // Calculate new main room price based on actual nights stayed
            earlyCheckoutPrice = pricePerNight * actualNights;
          }
          
          // Calculate new additional rooms price
          if (additionalRooms.length > 0) {
            earlyAdditionalRoomsPrice = 0;
            additionalRooms.forEach((room: any) => {
              const roomPricePerNight = Number(room.room_price || 0) / originalNights;
              earlyAdditionalRoomsPrice += roomPricePerNight * actualNights;
            });
          }
          
          // Calculate motorbike rentals for early checkout
          if (motorbikes.length > 0) {
            earlyMotorbikeTotal = 0;
            motorbikes.forEach((mb: any) => {
              const startDate = mb.start_date;
              const endDate = mb.end_date;
              const pricePerDay = Number(mb.price_per_day || 0);
              
              // If checkout is before rental start date, no charge
              // If same day as start date, charge 1 day (minimum)
              if (today < startDate) {
                return;
              }
              
              // If checkout is after rental end date, full charge
              if (today >= endDate) {
                earlyMotorbikeTotal += Number(mb.total_amount || 0);
                return;
              }
              
              // Partial rental: calculate based on actual days
              const { days: actualDays } = calculateMotorbikePrice(startDate, today, 1);
              earlyMotorbikeTotal += pricePerDay * actualDays;
            });
          }
        } catch (err) {
          console.error('Error calculating early checkout price:', err);
        }
      }

      setCheckoutData({
        booking: { ...booking, room_price: bookingDetails?.room_price || booking.room_price },
        isEarlyCheckout,
        earlyCheckoutPrice,
        earlyAdditionalRoomsPrice,
        earlyMotorbikeTotal,
        additionalRoomTotal,
        motorbikeTotal,
        surchargeTotal,
        totalDeposit,
      });
      setIsCheckoutDialogOpen(true);
    } catch (error) {
      console.error('Error opening checkout dialog:', error);
      toast({ variant: 'destructive', title: 'Lỗi', description: 'Không thể tải thông tin booking' });
    }
  };

  const performCheckout = async (recalculatePrice = false) => {
    if (!checkoutData) return;

    try {
      // If early checkout with recalculation, update dates and price first
      if (recalculatePrice && checkoutData.isEarlyCheckout) {
        const today = getTodayLocalString();
        const updateResult = await bookingsApi.update(checkoutData.booking.id, {
          checkOutDate: today,
          roomPrice: checkoutData.earlyCheckoutPrice,
        });
        if (updateResult.error) throw updateResult.error;
      }

      const { error } = await bookingsApi.checkOut(checkoutData.booking.id);
      if (error) throw error;

      toast({ title: 'Thành công', description: 'Đã trả phòng' });
      setIsCheckoutDialogOpen(false);
      setCheckoutData(null);
      fetchData();
    } catch (error) {
      toast({ variant: 'destructive', title: 'Lỗi', description: 'Không thể trả phòng' });
    }
  };

  const getStatusBadgeVariant = (status: BookingStatus) => {
    switch (status) {
      case 'pending': return 'outline';
      case 'checked_in': return 'default';
      case 'checked_out': return 'secondary';
      case 'cancelled': return 'destructive';
      default: return 'outline';
    }
  };

  if (isLoading) {
    return (
      <div className="space-y-4 md:space-y-6">
        <h1 className="text-2xl md:text-3xl font-bold">Quản lý Booking</h1>
        <Skeleton className="h-[400px]" />
      </div>
    );
  }

  return (
    <div className="space-y-4 md:space-y-6">
      <div className="flex items-center justify-between gap-2">
        <h1 className="text-xl md:text-3xl font-bold">Quản lý Booking</h1>
        <Button asChild size="sm" className="text-xs md:text-sm">
          <Link to="/bookings/new">
            <Plus className="h-4 w-4 mr-1 md:mr-2" />
            <span className="hidden sm:inline">Tạo booking</span>
            <span className="sm:hidden">Tạo</span>
          </Link>
        </Button>
      </div>

      {/* Tabs */}
      <Tabs value={activeTab} onValueChange={setActiveTab} className="w-full">
        <TabsList className="grid w-full grid-cols-4 h-auto">
          <TabsTrigger value="active" className="flex items-center gap-1 py-2.5 text-xs md:text-sm">
            <Clock className="h-3.5 w-3.5 md:h-4 md:w-4" />
            <span className="hidden md:inline">Đang hoạt động</span>
            <span className="md:hidden">Hoạt động</span>
            {stats.active > 0 && (
              <Badge variant="secondary" className="ml-0.5 h-5 px-1.5 text-xs">{stats.active}</Badge>
            )}
          </TabsTrigger>
          <TabsTrigger value="upcoming" className="flex items-center gap-1 py-2.5 text-xs md:text-sm">
            <AlertTriangle className="h-3.5 w-3.5 md:h-4 md:w-4" />
            <span className="hidden md:inline">Sắp trả</span>
            <span className="md:hidden">Sắp trả</span>
            {stats.upcoming > 0 && (
              <Badge variant="destructive" className="ml-0.5 h-5 px-1.5 text-xs animate-pulse">{stats.upcoming}</Badge>
            )}
          </TabsTrigger>
          <TabsTrigger value="checkout" className="flex items-center gap-1 py-2.5 text-xs md:text-sm">
            <CheckCircle2 className="h-3.5 w-3.5 md:h-4 md:w-4" />
            <span className="hidden md:inline">Đã trả phòng</span>
            <span className="md:hidden">Đã trả</span>
            {stats.checkedOut > 0 && (
              <Badge variant="secondary" className="ml-0.5 h-5 px-1.5 text-xs">{stats.checkedOut}</Badge>
            )}
          </TabsTrigger>
          <TabsTrigger value="all" className="flex items-center gap-1 py-2.5 text-xs md:text-sm">
            <Calendar className="h-3.5 w-3.5 md:h-4 md:w-4" />
            <span>Tất cả</span>
            <Badge variant="secondary" className="ml-0.5 h-5 px-1.5 text-xs">{bookings.length}</Badge>
          </TabsTrigger>
        </TabsList>

        {/* Search */}
        <div className="mt-4">
          <div className="relative">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
            <Input 
              placeholder="Tìm tên, SĐT, phòng..." 
              className="pl-10 h-9 md:h-10 text-sm" 
              value={searchTerm} 
              onChange={(e) => setSearchTerm(e.target.value)} 
            />
          </div>
        </div>

        <TabsContent value={activeTab} className="mt-4">
          {sortedAndFilteredBookings.length === 0 ? (
            <Card>
              <CardContent className="py-8 md:py-12">
              <div className="text-center space-y-2">
                  {activeTab === 'active' && <Clock className="h-10 w-10 mx-auto text-muted-foreground/50" />}
                  {activeTab === 'upcoming' && <AlertTriangle className="h-10 w-10 mx-auto text-muted-foreground/50" />}
                  {activeTab === 'checkout' && <CheckCircle2 className="h-10 w-10 mx-auto text-muted-foreground/50" />}
                  {activeTab === 'all' && <Calendar className="h-10 w-10 mx-auto text-muted-foreground/50" />}
                  <p className="text-muted-foreground text-sm md:text-base">
                    {bookings.length === 0 
                      ? 'Chưa có booking nào' 
                      : activeTab === 'active'
                        ? 'Không có booking đang hoạt động'
                        : activeTab === 'upcoming'
                          ? 'Không có khách nào sắp checkout'
                          : activeTab === 'checkout'
                            ? 'Chưa có checkout nào'
                            : 'Không tìm thấy booking phù hợp'
                    }
                  </p>
                </div>
              </CardContent>
            </Card>
          ) : (
            <>
              {/* Mobile Card View */}
              <div className="md:hidden space-y-3">
                {sortedAndFilteredBookings.map((booking) => (
                  <Card key={booking.id} className="overflow-hidden">
                    <CardContent className="p-3">
                      <div className="flex items-start justify-between gap-2 mb-2">
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-1.5 flex-wrap">
                            <p className="font-semibold text-sm truncate">{booking.guest_name}</p>
                            <OtaBadge notes={booking.notes} />
                          </div>

                          <div className="flex items-center gap-1 text-xs text-muted-foreground mt-0.5">
                            <Phone className="h-3 w-3" /><span>{booking.guest_phone}</span>
                          </div>
                        </div>
                        <Badge variant={getStatusBadgeVariant(booking.status)} className="text-xs shrink-0">{bookingStatusLabels[booking.status]}</Badge>
                      </div>

                      <div className="grid grid-cols-2 gap-2 text-xs mb-3">
                        <div className="flex items-center gap-1.5 text-muted-foreground"><BedDouble className="h-3.5 w-3.5" /><span>P.{booking.room_number || '-'}</span></div>
                        <div className="text-right font-medium text-primary">{formatCurrency(booking.total_amount)}</div>
                        <div className="flex items-center gap-1.5 text-muted-foreground"><LogIn className="h-3.5 w-3.5" /><span>{formatDate(booking.check_in_date)}</span></div>
                        <div className="flex items-center gap-1.5 text-muted-foreground justify-end"><LogOut className="h-3.5 w-3.5" /><span>{formatDate(booking.check_out_date)}</span></div>
                      </div>

                      <div className="flex items-center justify-end gap-2 pt-2 border-t">
                        {booking.status === 'pending' && <Button size="sm" variant="outline" className="h-7 text-xs px-2" onClick={() => handleStatusChange(booking.id, 'checked_in')}><LogIn className="h-3.5 w-3.5 mr-1" />Check-in</Button>}
                        {booking.status === 'checked_in' && <Button size="sm" variant="outline" className="h-7 text-xs px-2" onClick={() => handleStatusChange(booking.id, 'checked_out')}><LogOut className="h-3.5 w-3.5 mr-1" />Check-out</Button>}
                        <Button size="sm" variant="default" className="h-7 text-xs px-2" asChild><Link to={`/bookings/${booking.id}`}><Eye className="h-3.5 w-3.5 mr-1" />Chi tiết</Link></Button>
                      </div>
                    </CardContent>
                  </Card>
                ))}
              </div>

              {/* Desktop Table View */}
              <Card className="hidden md:block">
                <CardContent className="p-0">
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead>Khách hàng</TableHead>
                        <TableHead>Phòng</TableHead>
                        <TableHead>Ngày nhận</TableHead>
                        <TableHead>Ngày trả</TableHead>
                        <TableHead>Tổng tiền</TableHead>
                        <TableHead>Trạng thái</TableHead>
                        <TableHead className="text-right">Thao tác</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {sortedAndFilteredBookings.map((booking) => (
                        <TableRow key={booking.id}>
                          <TableCell><div><div className="flex items-center gap-1.5 flex-wrap"><p className="font-medium">{booking.guest_name}</p><OtaBadge notes={booking.notes} /></div><p className="text-sm text-muted-foreground">{booking.guest_phone}</p></div></TableCell>
                          <TableCell>{booking.room_number || '-'}</TableCell>
                          <TableCell>{formatDate(booking.check_in_date)}</TableCell>
                          <TableCell>{formatDate(booking.check_out_date)}</TableCell>
                          <TableCell>{formatCurrency(booking.total_amount)}</TableCell>
                          <TableCell><Badge variant={getStatusBadgeVariant(booking.status)}>{bookingStatusLabels[booking.status]}</Badge></TableCell>
                          <TableCell className="text-right">
                            <div className="flex justify-end gap-2">
                              {booking.status === 'pending' && <Button size="sm" variant="ghost" onClick={() => handleStatusChange(booking.id, 'checked_in')}><LogIn className="h-4 w-4" /></Button>}
                              {booking.status === 'checked_in' && <Button size="sm" variant="ghost" onClick={() => handleStatusChange(booking.id, 'checked_out')}><LogOut className="h-4 w-4" /></Button>}
                              <Button size="sm" variant="ghost" asChild><Link to={`/bookings/${booking.id}`}><Eye className="h-4 w-4" /></Link></Button>
                            </div>
                          </TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </CardContent>
              </Card>
            </>
          )}
        </TabsContent>
      </Tabs>

      {/* Checkout Confirmation Dialog */}
      <AlertDialog open={isCheckoutDialogOpen} onOpenChange={(open) => {
        setIsCheckoutDialogOpen(open);
        if (!open) setCheckoutData(null);
      }}>
        <AlertDialogContent className="max-w-lg">
          <AlertDialogHeader>
            <AlertDialogTitle className="flex items-center gap-2 text-xl">
              {checkoutData?.isEarlyCheckout ? (
                <>
                  <div className="p-2 rounded-full bg-amber-100 text-amber-600">
                    <LogOut className="h-5 w-5" />
                  </div>
                  Trả phòng sớm
                </>
              ) : (
                <>
                  <div className="p-2 rounded-full bg-primary/10 text-primary">
                    <LogOut className="h-5 w-5" />
                  </div>
                  Xác nhận trả phòng
                </>
              )}
            </AlertDialogTitle>
            <AlertDialogDescription asChild>
              <div className="space-y-4 pt-2">
                {checkoutData && (
                  <>
                    {/* Guest & Room Info */}
                    <div className="flex items-center gap-3 p-3 bg-muted/50 rounded-lg">
                      <div className="p-2 bg-background rounded-full">
                        <BedDouble className="h-4 w-4 text-muted-foreground" />
                      </div>
                      <div>
                        <p className="font-medium">{checkoutData.booking.guest_name}</p>
                        <p className="text-sm text-muted-foreground">
                          Phòng {checkoutData.booking.room_number || 'Chưa chọn'}
                        </p>
                      </div>
                    </div>
                    
                    {checkoutData.isEarlyCheckout && (
                      <div className="flex items-start gap-2 p-3 bg-amber-50 border border-amber-200 rounded-lg text-amber-800">
                        <LogIn className="h-4 w-4 mt-0.5 shrink-0" />
                        <div className="text-sm">
                          <p className="font-medium">Khách trả phòng sớm</p>
                          <p className="text-amber-700">
                            Dự kiến: {formatDate(checkoutData.booking.check_out_date)} → Hôm nay
                          </p>
                        </div>
                      </div>
                    )}
                    
                    {/* Payment Summary */}
                    <div className="border rounded-lg overflow-hidden">
                      <div className="bg-muted/30 px-4 py-2 border-b">
                        <p className="font-medium text-sm">Chi tiết thanh toán</p>
                      </div>
                      <div className="p-4 space-y-3">
                        {/* Main room price */}
                        <div className="flex justify-between">
                          <span className="text-muted-foreground">Tiền phòng chính</span>
                          <span className="font-medium">
                            {formatCurrency(checkoutData.isEarlyCheckout ? checkoutData.earlyCheckoutPrice : checkoutData.booking.room_price)}
                          </span>
                        </div>
                        {checkoutData.isEarlyCheckout && checkoutData.earlyCheckoutPrice !== checkoutData.booking.room_price && (
                          <div className="flex justify-between text-sm">
                            <span className="text-muted-foreground pl-4">Giá ban đầu</span>
                            <span className="text-muted-foreground line-through">
                              {formatCurrency(checkoutData.booking.room_price)}
                            </span>
                          </div>
                        )}
                        
                        {/* Additional rooms */}
                        {checkoutData.additionalRoomTotal > 0 && (
                          <>
                            <div className="flex justify-between">
                              <span className="text-muted-foreground">Tiền phòng bổ sung</span>
                              <span className="font-medium">
                                {formatCurrency(checkoutData.isEarlyCheckout ? checkoutData.earlyAdditionalRoomsPrice : checkoutData.additionalRoomTotal)}
                              </span>
                            </div>
                            {checkoutData.isEarlyCheckout && checkoutData.earlyAdditionalRoomsPrice !== checkoutData.additionalRoomTotal && (
                              <div className="flex justify-between text-sm">
                                <span className="text-muted-foreground pl-4">Giá ban đầu</span>
                                <span className="text-muted-foreground line-through">
                                  {formatCurrency(checkoutData.additionalRoomTotal)}
                                </span>
                              </div>
                            )}
                          </>
                        )}
                        
                        {(checkoutData.motorbikeTotal > 0 || (checkoutData.isEarlyCheckout && checkoutData.earlyMotorbikeTotal > 0)) && (
                          <>
                            <div className="flex justify-between">
                              <span className="text-muted-foreground">Tiền xe máy</span>
                              <span className="font-medium">
                                {formatCurrency(checkoutData.isEarlyCheckout ? checkoutData.earlyMotorbikeTotal : checkoutData.motorbikeTotal)}
                              </span>
                            </div>
                            {checkoutData.isEarlyCheckout && checkoutData.earlyMotorbikeTotal !== checkoutData.motorbikeTotal && (
                              <div className="flex justify-between text-sm">
                                <span className="text-muted-foreground pl-4">Giá ban đầu</span>
                                <span className="text-muted-foreground line-through">
                                  {formatCurrency(checkoutData.motorbikeTotal)}
                                </span>
                              </div>
                            )}
                          </>
                        )}
                        {checkoutData.surchargeTotal > 0 && (
                          <div className="flex justify-between">
                            <span className="text-muted-foreground">Phụ thu</span>
                            <span className="font-medium">{formatCurrency(checkoutData.surchargeTotal)}</span>
                          </div>
                        )}
                        
                        <Separator />
                        
                        <div className="flex justify-between text-base font-medium">
                          <span>Tổng cộng</span>
                          <span>
                            {formatCurrency(
                              (checkoutData.isEarlyCheckout 
                                ? checkoutData.earlyCheckoutPrice + checkoutData.earlyAdditionalRoomsPrice + checkoutData.earlyMotorbikeTotal 
                                : checkoutData.booking.room_price + checkoutData.additionalRoomTotal + checkoutData.motorbikeTotal) + 
                              checkoutData.surchargeTotal
                            )}
                          </span>
                        </div>
                        <div className="flex justify-between text-green-600">
                          <span>Đã đặt cọc</span>
                          <span>- {formatCurrency(checkoutData.totalDeposit)}</span>
                        </div>
                        
                        <div className="pt-2 border-t">
                          <div className="flex justify-between items-center">
                            <span className="text-lg font-bold">Còn phải thu</span>
                            <span className={`text-xl font-bold ${
                              ((checkoutData.isEarlyCheckout 
                                ? checkoutData.earlyCheckoutPrice + checkoutData.earlyAdditionalRoomsPrice + checkoutData.earlyMotorbikeTotal 
                                : checkoutData.booking.room_price + checkoutData.additionalRoomTotal + checkoutData.motorbikeTotal) + 
                                checkoutData.surchargeTotal - checkoutData.totalDeposit) > 0 
                                ? 'text-destructive' 
                                : 'text-green-600'
                            }`}>
                              {formatCurrency(
                                (checkoutData.isEarlyCheckout 
                                  ? checkoutData.earlyCheckoutPrice + checkoutData.earlyAdditionalRoomsPrice + checkoutData.earlyMotorbikeTotal 
                                  : checkoutData.booking.room_price + checkoutData.additionalRoomTotal + checkoutData.motorbikeTotal) + 
                                checkoutData.surchargeTotal - 
                                checkoutData.totalDeposit
                              )}
                            </span>
                          </div>
                        </div>
                      </div>
                    </div>

                    {checkoutData.isEarlyCheckout && (
                      <p className="text-sm text-muted-foreground text-center">
                        Bạn muốn tính lại giá theo số ngày thực tế hay giữ nguyên giá ban đầu?
                      </p>
                    )}
                  </>
                )}
              </div>
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter className="flex-col sm:flex-row gap-2 mt-4">
            <AlertDialogCancel className="w-full sm:w-auto">Hủy</AlertDialogCancel>
            {checkoutData?.isEarlyCheckout ? (
              <>
                <Button
                  variant="outline"
                  className="w-full sm:w-auto"
                  onClick={() => performCheckout(false)}
                >
                  Giữ giá gốc
                </Button>
                <Button
                  className="w-full sm:w-auto"
                  onClick={() => performCheckout(true)}
                >
                  Tính lại ({formatCurrency(checkoutData.earlyCheckoutPrice + checkoutData.earlyAdditionalRoomsPrice + checkoutData.earlyMotorbikeTotal)})
                </Button>
              </>
            ) : (
              <Button className="w-full sm:w-auto" onClick={() => performCheckout(false)}>
                Xác nhận trả phòng
              </Button>
            )}
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
