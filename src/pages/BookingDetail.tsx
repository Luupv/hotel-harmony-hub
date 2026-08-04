import { useEffect, useState } from 'react';
import { useParams, useNavigate, Link } from 'react-router-dom';
import { format, parseISO } from 'date-fns';
import { bookingsApi, roomsApi, motorbikesApi } from '@/lib/db';
import { useAuth } from '@/contexts/AuthContext';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Skeleton } from '@/components/ui/skeleton';
import { Separator } from '@/components/ui/separator';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Checkbox } from '@/components/ui/checkbox';
import { DatePicker } from '@/components/ui/date-picker';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
} from '@/components/ui/dialog';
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
import {
  ArrowLeft,
  User,
  Phone,
  Calendar,
  Home,
  Bike,
  FileText,
  DollarSign,
  LogIn,
  LogOut,
  X,
  Trash2,
  Pencil,
  Plus,
} from 'lucide-react';
import { useToast } from '@/hooks/use-toast';
import { formatCurrency, formatDate, bookingStatusLabels } from '@/lib/constants';
import { calculateRoomPrice, calculateMotorbikePrice, getTodayLocalString } from '@/lib/pricing';
import AdditionalRoomsCard from '@/components/booking/AdditionalRoomsCard';
import { EditGuestDialog } from '@/components/booking/EditGuestDialog';
import { EditRoomDialog } from '@/components/booking/EditRoomDialog';
import { EditDepositDialog } from '@/components/booking/EditDepositDialog';
import { EditNotesDialog } from '@/components/booking/EditNotesDialog';
import { ChangeRoomDialog } from '@/components/booking/ChangeRoomDialog';
import { OtaBadge } from '@/components/OtaBadge';


type BookingStatus = 'pending' | 'checked_in' | 'checked_out' | 'cancelled';

interface BookingData {
  id: string;
  guest_name: string;
  guest_phone: string;
  check_in_date: string;
  check_in_time: string;
  check_out_date: string;
  check_out_time: string;
  status: BookingStatus;
  room_id: string | null;
  room_price: number;
  deposit: number;
  total_amount: number;
  notes: string | null;
  created_at: string;
  base_price?: number; // From backend JOIN with room_types
  room_type_name?: string; // From backend JOIN
  room?: {
    room_number: string;
    room_type?: {
      name: string;
      base_price: number;
    } | null;
  } | null;
}

interface BookingMotorbike {
  id: string;
  motorbike_id?: string | null;
  start_date: string;
  end_date: string;
  price_per_day: number;
  deposit: number;
  total_amount: number;
  motorbike?: {
    name: string;
    license_plate: string | null;
  } | null;
}

interface Surcharge {
  id: string;
  description: string;
  amount: number;
}

interface Room {
  id: string;
  room_number: string;
  room_type?: {
    name: string;
    base_price: number;
  } | null;
}

interface AvailableMotorbike {
  id: string;
  name: string;
  license_plate: string | null;
  price_per_day: number;
}

interface AdditionalRoom {
  id: string;
  room_id: string;
  room_number?: string;
  room_type_name?: string;
  base_price?: number;
  room_price: number;
}

export default function BookingDetail() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const { toast } = useToast();
  const { isAdmin } = useAuth();

  const [booking, setBooking] = useState<BookingData | null>(null);
  const [motorbikes, setMotorbikes] = useState<BookingMotorbike[]>([]);
  const [surcharges, setSurcharges] = useState<Surcharge[]>([]);
  const [additionalRooms, setAdditionalRooms] = useState<AdditionalRoom[]>([]);
  const [rooms, setRooms] = useState<Room[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [isDeleteDialogOpen, setIsDeleteDialogOpen] = useState(false);

  // Individual edit dialogs state
  const [isEditGuestOpen, setIsEditGuestOpen] = useState(false);
  const [isEditRoomOpen, setIsEditRoomOpen] = useState(false);
  const [isEditDepositOpen, setIsEditDepositOpen] = useState(false);
  const [isEditNotesOpen, setIsEditNotesOpen] = useState(false);
  const [isChangeRoomOpen, setIsChangeRoomOpen] = useState(false);
  const [isEditPhoneOpen, setIsEditPhoneOpen] = useState(false);
  const [phoneValue, setPhoneValue] = useState('');

  // Surcharge dialog state
  const [isSurchargeDialogOpen, setIsSurchargeDialogOpen] = useState(false);
  const [surchargeForm, setSurchargeForm] = useState({
    description: '',
    amount: '',
  });
  const [deletingSurcharge, setDeletingSurcharge] = useState<Surcharge | null>(null);

  // Motorbike dialog state
  const [isMotorbikeDialogOpen, setIsMotorbikeDialogOpen] = useState(false);
  const [availableMotorbikes, setAvailableMotorbikes] = useState<AvailableMotorbike[]>([]);
  const [motorbikePresets, setMotorbikePresets] = useState<any[]>([]);
  const [motorbikeForm, setMotorbikeForm] = useState({
    motorbike_id: '',
    start_date: '',
    end_date: '',
    price_per_day: '',
  });
  const [useMotorbikeCustomPrice, setUseMotorbikeCustomPrice] = useState(false);
  const [motorbikeCustomTotal, setMotorbikeCustomTotal] = useState('');
  const [calculatedMotorbikePrice, setCalculatedMotorbikePrice] = useState(0);
  const [deletingMotorbike, setDeletingMotorbike] = useState<BookingMotorbike | null>(null);

  // Checkout dialog state
  const [isCheckoutDialogOpen, setIsCheckoutDialogOpen] = useState(false);
  const [isEarlyCheckout, setIsEarlyCheckout] = useState(false);
  const [earlyCheckoutPrice, setEarlyCheckoutPrice] = useState(0); // Main room price when early checkout
  const [earlyAdditionalRoomsPrice, setEarlyAdditionalRoomsPrice] = useState(0); // Additional rooms price when early checkout
  const [earlyAdditionalRoomsPrices, setEarlyAdditionalRoomsPrices] = useState<{id: string; roomPrice: number}[]>([]); // Individual room prices for update
  const [earlyMotorbikeTotal, setEarlyMotorbikeTotal] = useState(0); // Motorbike total when early checkout
  const [isCalculatingEarlyPrice, setIsCalculatingEarlyPrice] = useState(false);

  const fetchData = async () => {
    if (!id) return;

    try {
      // Fetch booking with details
      const { data: bookingData, error: bookingError } = await bookingsApi.getById(id);

      if (bookingError) throw bookingError;
      if (!bookingData) {
        toast({
          variant: 'destructive',
          title: 'Lỗi',
          description: 'Không tìm thấy booking',
        });
        navigate('/bookings');
        return;
      }

      // Normalize data structure from API
      // Backend MySQL trả về room_number, room_type_name ở root level
      const normalizedBooking: BookingData = {
        ...bookingData,
        room: bookingData.room || (bookingData.room_number ? {
          room_number: bookingData.room_number,
          room_type: bookingData.room_type_name ? {
            name: bookingData.room_type_name,
            base_price: bookingData.base_price || 0,
          } : null,
        } : null),
      };

      setBooking(normalizedBooking);
      const rawMotorbikes = bookingData.motorbikes || bookingData.booking_motorbikes || [];
      // Backend trả về motorbike_name/license_plate ở root; normalize để UI luôn hiển thị đúng.
      const normalizedMotorbikes: BookingMotorbike[] = (rawMotorbikes as any[]).map((mb: any) => ({
        ...mb,
        motorbike:
          mb.motorbike ??
          (mb.motorbike_name || mb.license_plate
            ? {
                name: mb.motorbike_name || 'Xe',
                license_plate: mb.license_plate ?? null,
              }
            : null),
      }));

      setMotorbikes(normalizedMotorbikes);
      setSurcharges(bookingData.surcharges || []);
      setAdditionalRooms(bookingData.additional_rooms || []);

      // Fetch available rooms
      const { data: roomsData } = await roomsApi.getAll();
      const availableRooms = ((roomsData as Room[]) || []).filter(
        (r: any) => r.status === 'available'
      );
      setRooms(availableRooms);
    } catch (error) {
      console.error('Error fetching booking:', error);
      toast({
        variant: 'destructive',
        title: 'Lỗi',
        description: 'Không thể tải thông tin booking',
      });
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    fetchData();
  }, [id]);


  const handleStatusChange = async (newStatus: BookingStatus) => {
    if (!booking) return;

    // Show checkout confirmation dialog
    if (newStatus === 'checked_out') {
      const today = getTodayLocalString();
      const originalCheckoutDate = booking.check_out_date;
      
      if (today < originalCheckoutDate) {
        // Early checkout - calculate new price
        setIsEarlyCheckout(true);
        setIsCalculatingEarlyPrice(true);
        try {
          // Calculate original nights
          const originalNights = calculateRoomPrice(
            booking.check_in_date,
            originalCheckoutDate,
            1 // dummy price to get nights count
          ).nights || 1;
          
          // Calculate actual nights stayed
          const actualNights = calculateRoomPrice(
            booking.check_in_date,
            today,
            1 // dummy price to get nights count
          ).nights || 1;
          
          // Calculate price per night from actual room_price (preserves custom price)
          const mainRoomPricePerNight = booking.room_price / originalNights;
          
          // Calculate new main room price based on actual nights stayed
          const newMainRoomPrice = Math.round(mainRoomPricePerNight * actualNights);
          setEarlyCheckoutPrice(newMainRoomPrice);
          
          // Calculate new additional rooms price
          let newAdditionalRoomsPrice = 0;
          const individualRoomPrices: {id: string; roomPrice: number}[] = [];
          if (additionalRooms.length > 0) {
            additionalRooms.forEach(room => {
              const roomPricePerNight = Number(room.room_price || 0) / originalNights;
              const newRoomPrice = Math.round(roomPricePerNight * actualNights);
              newAdditionalRoomsPrice += newRoomPrice;
              individualRoomPrices.push({ id: room.id, roomPrice: newRoomPrice });
            });
          }
          setEarlyAdditionalRoomsPrice(newAdditionalRoomsPrice);
          setEarlyAdditionalRoomsPrices(individualRoomPrices);
          
          // Calculate motorbike rentals for early checkout
          let newMotorbikeTotal = 0;
          if (motorbikes.length > 0) {
            motorbikes.forEach(mb => {
              const startDate = mb.start_date;
              const endDate = mb.end_date;
              const pricePerDay = Number(mb.price_per_day || 0);
              
              // If checkout is before rental start date, no charge
              // If same day as start date, charge 1 day (minimum)
              if (today < startDate) {
                // No charge for this motorbike - checkout before rental starts
                return;
              }
              
              // If checkout is after rental end date, full charge
              if (today >= endDate) {
                newMotorbikeTotal += Number(mb.total_amount || 0);
                return;
              }
              
              // Partial rental: calculate based on actual days
              const { days: actualDays } = calculateMotorbikePrice(startDate, today, 1);
              newMotorbikeTotal += pricePerDay * actualDays;
            });
          }
          setEarlyMotorbikeTotal(newMotorbikeTotal);
        } catch (error) {
          console.error('Error calculating early checkout price:', error);
          setEarlyCheckoutPrice(booking.room_price);
          setEarlyAdditionalRoomsPrice(additionalRoomTotal);
          setEarlyMotorbikeTotal(motorbikeTotal);
        } finally {
          setIsCalculatingEarlyPrice(false);
        }
      } else {
        // Normal or late checkout
        setIsEarlyCheckout(false);
        setEarlyCheckoutPrice(booking.room_price);
        setEarlyAdditionalRoomsPrice(additionalRoomTotal);
        setEarlyMotorbikeTotal(motorbikeTotal);
      }
      setIsCheckoutDialogOpen(true);
      return;
    }

    await performCheckout(newStatus);
  };

  const performCheckout = async (newStatus: BookingStatus, recalculatePrice = false) => {
    if (!booking) return;

    try {
      let error = null;

      if (newStatus === 'checked_in') {
        const result = await bookingsApi.checkIn(booking.id);
        error = result.error;
      } else if (newStatus === 'checked_out') {
        if (recalculatePrice) {
          // Atomic early-checkout: 1 request, transaction bên backend
          const today = getTodayLocalString();
          const motorbikeTotals = motorbikes.map(mb => {
            const startDate = mb.start_date;
            const endDate = mb.end_date;
            const pricePerDay = Number(mb.price_per_day || 0);
            let total = Number(mb.total_amount || 0);
            if (today < startDate) {
              total = 0;
            } else if (today < endDate) {
              const { days } = calculateMotorbikePrice(startDate, today, 1);
              total = Math.round(pricePerDay * days);
            }
            return { id: mb.id, totalAmount: total };
          });

          const result = await bookingsApi.earlyCheckout(booking.id, {
            newCheckOutDate: today,
            mainRoomPrice: earlyCheckoutPrice,
            additionalRoomPrices: earlyAdditionalRoomsPrices,
            motorbikeTotals,
          });
          error = result.error;
        } else {
          const result = await bookingsApi.checkOut(booking.id);
          error = result.error;
        }
      } else {
        const result = await bookingsApi.update(booking.id, { status: newStatus });
        error = result.error;
      }

      if (error) throw error;

      toast({
        title: 'Thành công',
        description: `Đã cập nhật trạng thái thành "${bookingStatusLabels[newStatus]}"`,
      });

      setIsCheckoutDialogOpen(false);
      fetchData();
    } catch (error) {
      toast({
        variant: 'destructive',
        title: 'Lỗi',
        description: 'Không thể cập nhật trạng thái',
      });
    }
  };

  const handleAddSurcharge = async () => {
    const amount = parseFloat(surchargeForm.amount);
    if (!booking || !surchargeForm.description.trim() || !surchargeForm.amount || isNaN(amount) || amount <= 0) {
      toast({
        variant: 'destructive',
        title: 'Lỗi',
        description: 'Vui lòng điền đầy đủ thông tin phụ thu (số tiền phải lớn hơn 0)',
      });
      return;
    }

    try {
      const { error } = await bookingsApi.addSurcharge(booking.id, {
        description: surchargeForm.description.trim(),
        amount: amount,
      });

      if (error) throw error;

      toast({
        title: 'Thành công',
        description: 'Đã thêm phụ thu',
      });

      setSurchargeForm({ description: '', amount: '' });
      setIsSurchargeDialogOpen(false);
      fetchData();
    } catch (error: any) {
      toast({
        variant: 'destructive',
        title: 'Lỗi',
        description: error.message || 'Không thể thêm phụ thu',
      });
    }
  };

  const handleDeleteSurcharge = async () => {
    if (!deletingSurcharge || !booking) return;

    try {
      const { error } = await bookingsApi.removeSurcharge(booking.id, deletingSurcharge.id);

      if (error) throw error;

      toast({
        title: 'Thành công',
        description: 'Đã xóa phụ thu',
      });

      setDeletingSurcharge(null);
      fetchData();
    } catch (error) {
      toast({
        variant: 'destructive',
        title: 'Lỗi',
        description: 'Không thể xóa phụ thu',
      });
    }
  };

  const handleUpdateGuestPhone = async () => {
    if (!booking || !phoneValue.trim()) {
      toast({
        variant: 'destructive',
        title: 'Lỗi',
        description: 'Vui lòng nhập số điện thoại',
      });
      return;
    }

    try {
      const { error } = await bookingsApi.updateGuestPhone(booking.id, phoneValue.trim());

      if (error) throw error;

      toast({
        title: 'Thành công',
        description: 'Cập nhật số điện thoại thành công',
      });

      setIsEditPhoneOpen(false);
      setPhoneValue('');
      fetchData();
    } catch (error: any) {
      toast({
        variant: 'destructive',
        title: 'Lỗi',
        description: error.message || 'Không thể cập nhật số điện thoại',
      });
    }
  };

  // Motorbike handlers
  const openMotorbikeDialog = async () => {
    if (!booking) return;
    
    try {
      // Determine default dates based on booking status and current date
      const today = getTodayLocalString();
      const checkInDate = booking.check_in_date;
      const checkOutDate = booking.check_out_date;
      
      let defaultStartDate: string;
      
      // If today is >= check-in date (already checked in or on check-in day), use today
      // If today < check-in date (booking in future), use check-in date
      if (today >= checkInDate) {
        defaultStartDate = today;
      } else {
        defaultStartDate = checkInDate;
      }
      
      const defaultEndDate = checkOutDate;
      
      // Initialize form with dates but NO motorbike selected yet
      setMotorbikeForm({
        motorbike_id: '',
        start_date: defaultStartDate,
        end_date: defaultEndDate,
        price_per_day: '',
      });
      setAvailableMotorbikes([]); // Clear until dates are confirmed
      setUseMotorbikeCustomPrice(false);
      setMotorbikeCustomTotal('');
      setCalculatedMotorbikePrice(0);
      setIsMotorbikeDialogOpen(true);
      
      // Fetch available motorbikes for the default dates
      await fetchAvailableMotorbikes(defaultStartDate, defaultEndDate);
    } catch (error) {
      toast({
        variant: 'destructive',
        title: 'Lỗi',
        description: 'Không thể tải danh sách xe máy',
      });
    }
  };
  
  // Fetch available motorbikes for given date range
  // Exclude motorbikes already added to this booking
  const fetchAvailableMotorbikes = async (startDate: string, endDate: string) => {
    if (!startDate || !endDate) {
      setAvailableMotorbikes([]);
      return;
    }
    
    try {
      const { data } = await motorbikesApi.getAvailable(startDate, endDate);
      
      // Get IDs of motorbikes already added to this booking
      const addedMotorbikeIds = motorbikes
        .map(mb => mb.motorbike_id)
        .filter(Boolean);
      
      // Filter out motorbikes already in this booking
      const filteredData = (data || []).filter(
        (m: AvailableMotorbike) => !addedMotorbikeIds.includes(m.id)
      );
      
      setAvailableMotorbikes(filteredData as AvailableMotorbike[]);
    } catch (error) {
      console.error('Error fetching motorbikes:', error);
      setAvailableMotorbikes([]);
    }
  };

  // Calculate motorbike price when form changes
  const updateMotorbikePrice = () => {
    if (!motorbikeForm.start_date || !motorbikeForm.end_date || !motorbikeForm.price_per_day) {
      setCalculatedMotorbikePrice(0);
      return;
    }
    const { total } = calculateMotorbikePrice(
      motorbikeForm.start_date,
      motorbikeForm.end_date,
      parseFloat(motorbikeForm.price_per_day) || 0
    );
    setCalculatedMotorbikePrice(total);
  };

  const handleMotorbikeFormChange = async (field: string, value: string) => {
    const newForm = { ...motorbikeForm, [field]: value };
    
    // When dates change, clear motorbike selection and refetch available list
    if (field === 'start_date' || field === 'end_date') {
      newForm.motorbike_id = '';
      newForm.price_per_day = '';
      setMotorbikeForm(newForm);
      setCalculatedMotorbikePrice(0);
      
      // Fetch available motorbikes for new date range
      const startDate = field === 'start_date' ? value : motorbikeForm.start_date;
      const endDate = field === 'end_date' ? value : motorbikeForm.end_date;
      await fetchAvailableMotorbikes(startDate, endDate);
      return;
    }
    
    // Auto-fill price when selecting motorbike
    if (field === 'motorbike_id' && value) {
      const selected = availableMotorbikes.find(m => m.id === value);
      if (selected) {
        newForm.price_per_day = selected.price_per_day.toString();
      }
    }
    
    setMotorbikeForm(newForm);
    
    // Calculate price
    if (newForm.start_date && newForm.end_date && newForm.price_per_day) {
      const { total } = calculateMotorbikePrice(
        newForm.start_date,
        newForm.end_date,
        parseFloat(newForm.price_per_day) || 0
      );
      setCalculatedMotorbikePrice(total);
    }
  };

  const handleAddMotorbike = async () => {
    if (!booking || !motorbikeForm.motorbike_id) {
      toast({
        variant: 'destructive',
        title: 'Lỗi',
        description: 'Vui lòng chọn xe máy',
      });
      return;
    }

    try {
      const { error } = await bookingsApi.addMotorbike(booking.id, {
        motorbikeId: motorbikeForm.motorbike_id,
        startDate: motorbikeForm.start_date,
        endDate: motorbikeForm.end_date,
        pricePerDay: parseFloat(motorbikeForm.price_per_day) || 0,
        deposit: 0, // Deposit is managed separately in booking
        totalAmount: useMotorbikeCustomPrice ? parseFloat(motorbikeCustomTotal) || 0 : calculatedMotorbikePrice,
      });

      if (error) throw error;

      toast({
        title: 'Thành công',
        description: 'Đã thêm xe máy thuê',
      });

      setIsMotorbikeDialogOpen(false);
      fetchData();
    } catch (error: any) {
      toast({
        variant: 'destructive',
        title: 'Lỗi',
        description: error.message || 'Không thể thêm xe máy',
      });
    }
  };

  const handleDeleteMotorbike = async () => {
    if (!deletingMotorbike || !booking) return;

    try {
      const { error } = await bookingsApi.removeMotorbike(booking.id, deletingMotorbike.id);

      if (error) throw error;

      toast({
        title: 'Thành công',
        description: 'Đã xóa xe máy thuê',
      });

      setDeletingMotorbike(null);
      fetchData();
    } catch (error) {
      toast({
        variant: 'destructive',
        title: 'Lỗi',
        description: 'Không thể xóa xe máy',
      });
    }
  };

  const handleDelete = async () => {
    if (!booking) return;

    try {
      const { error } = await bookingsApi.delete(booking.id);

      if (error) throw error;

      toast({
        title: 'Thành công',
        description: 'Đã xóa booking',
      });

      navigate('/bookings');
    } catch (error) {
      toast({
        variant: 'destructive',
        title: 'Lỗi',
        description: 'Không thể xóa booking',
      });
    }
  };

  const getStatusBadgeVariant = (status: BookingStatus) => {
    switch (status) {
      case 'pending':
        return 'outline';
      case 'checked_in':
        return 'default';
      case 'checked_out':
        return 'secondary';
      case 'cancelled':
        return 'destructive';
      default:
        return 'outline';
    }
  };

  if (isLoading) {
    return (
      <div className="space-y-6">
        <Skeleton className="h-10 w-48" />
        <Skeleton className="h-[400px]" />
      </div>
    );
  }

  if (!booking) {
    return null;
  }

  const motorbikeTotal = motorbikes.reduce((sum, m) => sum + Number(m.total_amount || 0), 0);
  const surchargeTotal = surcharges.reduce((sum, s) => sum + Number(s.amount || 0), 0);
  const additionalRoomTotal = additionalRooms.reduce((sum, r) => sum + Number(r.room_price || 0), 0);
  const totalDeposit = Number(booking.deposit || 0) + motorbikes.reduce((sum, m) => sum + Number(m.deposit || 0), 0);
  const grandTotal = Number(booking.room_price || 0) + additionalRoomTotal + motorbikeTotal + surchargeTotal;
  const remainingAmount = grandTotal - totalDeposit;

  // Include current room in the list if not already there
  const availableRooms = booking.room_id && !rooms.find((r) => r.id === booking.room_id)
    ? [...rooms, { id: booking.room_id, room_number: booking.room?.room_number || '', room_type: booking.room?.room_type || null }]
    : rooms;

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex items-center justify-between flex-wrap gap-4">
        <div className="flex items-center gap-4 flex-wrap">
          <Button variant="ghost" size="sm" asChild>
            <Link to="/bookings">
              <ArrowLeft className="h-4 w-4 mr-2" />
              Quay lại
            </Link>
          </Button>
          <h1 className="text-3xl font-bold">Chi tiết Booking</h1>
          <Badge variant={getStatusBadgeVariant(booking.status)}>
            {bookingStatusLabels[booking.status]}
          </Badge>
        </div>

        <div className="flex gap-2 flex-wrap">
          {booking.status === 'pending' && (
            <>
              <Button onClick={() => handleStatusChange('checked_in')}>
                <LogIn className="h-4 w-4 mr-2" />
                Nhận phòng
              </Button>
              <Button
                variant="outline"
                onClick={() => handleStatusChange('cancelled')}
              >
                <X className="h-4 w-4 mr-2" />
                Hủy booking
              </Button>
            </>
          )}
          {booking.status === 'checked_in' && (
            <Button onClick={() => handleStatusChange('checked_out')}>
              <LogOut className="h-4 w-4 mr-2" />
              Trả phòng
            </Button>
          )}
          {isAdmin && (
            <Button
              variant="destructive"
              onClick={() => setIsDeleteDialogOpen(true)}
            >
              <Trash2 className="h-4 w-4 mr-2" />
              Xóa
            </Button>
          )}
        </div>
      </div>

      <div className="grid gap-6 md:grid-cols-2">
        {/* Guest Info */}
        <Card>
          <CardHeader className="flex flex-row items-center justify-between">
            <CardTitle className="flex items-center gap-2">
              <User className="h-5 w-5" />
              Thông tin khách
            </CardTitle>
            {(booking.status === 'pending' || booking.status === 'checked_in') && (
              <Button
                size="sm"
                variant="ghost"
                onClick={() => setIsEditGuestOpen(true)}
              >
                <Pencil className="h-4 w-4" />
              </Button>
            )}
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="flex items-center gap-3">
              <User className="h-4 w-4 text-muted-foreground" />
              <span className="font-medium">{booking.guest_name}</span>
              <OtaBadge notes={booking.notes} size="md" />
            </div>
            <div className="flex items-center justify-between">

              <div className="flex items-center gap-3">
                <Phone className="h-4 w-4 text-muted-foreground" />
                <span>{booking.guest_phone}</span>
              </div>
              {isAdmin && (
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={() => {
                    setPhoneValue(booking.guest_phone);
                    setIsEditPhoneOpen(true);
                  }}
                >
                  <Pencil className="h-3 w-3" />
                </Button>
              )}
            </div>
          </CardContent>
        </Card>

        {/* Room Info */}
        <Card>
          <CardHeader className="flex flex-row items-center justify-between">
            <CardTitle className="flex items-center gap-2">
              <Home className="h-5 w-5" />
              Thông tin phòng
            </CardTitle>
            {(booking.status === 'pending' || booking.status === 'checked_in') && (
              <div className="flex gap-1">
                {booking.room_id && (
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => setIsChangeRoomOpen(true)}
                  >
                    Đổi phòng
                  </Button>
                )}
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={() => setIsEditRoomOpen(true)}
                >
                  <Pencil className="h-4 w-4" />
                </Button>
              </div>
            )}
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="flex items-center justify-between">
              <span className="text-muted-foreground">Phòng</span>
              <span className="font-medium">
                {booking.room?.room_number || '-'}
                {booking.room?.room_type && ` (${booking.room.room_type.name})`}
              </span>
            </div>
            <div className="flex items-center justify-between">
              <span className="text-muted-foreground flex items-center gap-2">
                <Calendar className="h-4 w-4" />
                Check-in
              </span>
              <span>
                {formatDate(booking.check_in_date)} {booking.check_in_time.slice(0, 5)}
              </span>
            </div>
            <div className="flex items-center justify-between">
              <span className="text-muted-foreground flex items-center gap-2">
                <Calendar className="h-4 w-4" />
                Check-out
              </span>
              <span>
                {formatDate(booking.check_out_date)} {booking.check_out_time.slice(0, 5)}
              </span>
            </div>
            <Separator />
            <div className="flex items-center justify-between">
              <span className="text-muted-foreground">Tiền phòng</span>
              <span className="font-medium">{formatCurrency(booking.room_price)}</span>
            </div>
          </CardContent>
        </Card>

        {/* Additional Rooms */}
        <AdditionalRoomsCard
          bookingId={booking.id}
          checkInDate={booking.check_in_date}
           checkInTime={booking.check_in_time || '14:00'}
          checkOutDate={booking.check_out_date}
           checkOutTime={booking.check_out_time || '11:00'}
          status={booking.status}
          additionalRooms={additionalRooms}
          mainRoomId={booking.room_id}
          onRefresh={fetchData}
        />

        {/* Motorbikes */}
        <Card>
          <CardHeader className="flex flex-row items-center justify-between">
            <CardTitle className="flex items-center gap-2">
              <Bike className="h-5 w-5" />
              Xe máy thuê
            </CardTitle>
            {(booking.status === 'pending' || booking.status === 'checked_in') && (
              <Button
                size="sm"
                variant="outline"
                onClick={openMotorbikeDialog}
              >
                <Plus className="h-4 w-4 mr-1" />
                Thuê xe
              </Button>
            )}
          </CardHeader>
          <CardContent className="space-y-4">
            {motorbikes.length === 0 ? (
              <p className="text-sm text-muted-foreground text-center py-4">
                Chưa thuê xe máy
              </p>
            ) : (
              <>
                {motorbikes.map((mb) => (
                  <div key={mb.id} className="space-y-2 p-3 bg-muted/50 rounded-lg">
                    <div className="flex justify-between items-start">
                      <div>
                        <span className="font-medium">
                          {mb.motorbike?.name || 'Xe không xác định'}
                        </span>
                        {mb.motorbike?.license_plate && (
                          <span className="text-sm text-muted-foreground ml-2">
                            ({mb.motorbike.license_plate})
                          </span>
                        )}
                      </div>
                      {(booking.status === 'pending' || booking.status === 'checked_in') && (
                        <Button
                          size="sm"
                          variant="ghost"
                          className="h-6 w-6 p-0 text-destructive hover:text-destructive"
                          onClick={() => setDeletingMotorbike(mb)}
                        >
                          <Trash2 className="h-3 w-3" />
                        </Button>
                      )}
                    </div>
                    <div className="text-sm text-muted-foreground">
                      {formatDate(mb.start_date)} - {formatDate(mb.end_date)}
                    </div>
                    <div className="flex justify-between text-sm">
                      <span>{formatCurrency(mb.price_per_day)}/ngày</span>
                      <span className="font-medium">{formatCurrency(mb.total_amount)}</span>
                    </div>
                  </div>
                ))}
                <Separator />
                <div className="flex justify-between font-medium">
                  <span>Tổng tiền xe</span>
                  <span>{formatCurrency(motorbikeTotal)}</span>
                </div>
              </>
            )}
          </CardContent>
        </Card>

        {/* Surcharges */}
        <Card>
          <CardHeader className="flex flex-row items-center justify-between">
            <CardTitle className="flex items-center gap-2">
              <DollarSign className="h-5 w-5" />
              Phụ thu
            </CardTitle>
            {(booking.status === 'pending' || booking.status === 'checked_in') && (
              <Button
                size="sm"
                variant="outline"
                onClick={() => setIsSurchargeDialogOpen(true)}
              >
                <Plus className="h-4 w-4 mr-1" />
                Thêm
              </Button>
            )}
          </CardHeader>
          <CardContent className="space-y-4">
            {surcharges.length === 0 ? (
              <p className="text-sm text-muted-foreground text-center py-4">
                Chưa có phụ thu
              </p>
            ) : (
              <>
                {surcharges.map((s) => (
                  <div key={s.id} className="flex justify-between items-center">
                    <span className="text-muted-foreground">{s.description}</span>
                    <div className="flex items-center gap-2">
                      <span>{formatCurrency(s.amount)}</span>
                      {(booking.status === 'pending' || booking.status === 'checked_in') && (
                        <Button
                          size="sm"
                          variant="ghost"
                          className="h-6 w-6 p-0 text-destructive hover:text-destructive"
                          onClick={() => setDeletingSurcharge(s)}
                        >
                          <Trash2 className="h-3 w-3" />
                        </Button>
                      )}
                    </div>
                  </div>
                ))}
                <Separator />
                <div className="flex justify-between font-medium">
                  <span>Tổng phụ thu</span>
                  <span>{formatCurrency(surchargeTotal)}</span>
                </div>
              </>
            )}
          </CardContent>
        </Card>

        {/* Notes Card */}
        <Card>
          <CardHeader className="flex flex-row items-center justify-between">
            <CardTitle className="flex items-center gap-2">
              <FileText className="h-5 w-5" />
              Ghi chú
            </CardTitle>
            {(booking.status === 'pending' || booking.status === 'checked_in') && (
              <Button
                size="sm"
                variant="ghost"
                onClick={() => setIsEditNotesOpen(true)}
              >
                <Pencil className="h-4 w-4" />
              </Button>
            )}
          </CardHeader>
          <CardContent>
            {booking.notes ? (
              <p className="text-muted-foreground whitespace-pre-wrap">{booking.notes}</p>
            ) : (
              <p className="text-sm text-muted-foreground text-center py-4">
                Chưa có ghi chú
              </p>
            )}
          </CardContent>
        </Card>
      </div>

      {/* Payment Summary */}
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <DollarSign className="h-5 w-5" />
            Tổng kết thanh toán
          </CardTitle>
        </CardHeader>
        <CardContent>
          <div className="space-y-3">
            <div className="flex justify-between">
              <span className="text-muted-foreground">Tiền phòng chính</span>
              <span>{formatCurrency(booking.room_price)}</span>
            </div>
            {additionalRoomTotal > 0 && (
              <div className="flex justify-between">
                <span className="text-muted-foreground">Tiền phòng bổ sung ({additionalRooms.length})</span>
                <span>{formatCurrency(additionalRoomTotal)}</span>
              </div>
            )}
            {motorbikeTotal > 0 && (
              <div className="flex justify-between">
                <span className="text-muted-foreground">Tiền xe máy</span>
                <span>{formatCurrency(motorbikeTotal)}</span>
              </div>
            )}
            {surchargeTotal > 0 && (
              <div className="flex justify-between">
                <span className="text-muted-foreground">Phụ thu</span>
                <span>{formatCurrency(surchargeTotal)}</span>
              </div>
            )}
            <Separator />
            <div className="flex justify-between text-lg font-medium">
              <span>Tổng cộng</span>
              <span>{formatCurrency(grandTotal)}</span>
            </div>
            <div className="flex justify-between text-green-600">
              <div className="flex items-center gap-2">
                <span>Đã cọc</span>
                {(booking.status === 'pending' || booking.status === 'checked_in') && (
                  <Button
                    size="sm"
                    variant="ghost"
                    className="h-6 w-6 p-0"
                    onClick={() => setIsEditDepositOpen(true)}
                  >
                    <Pencil className="h-3 w-3" />
                  </Button>
                )}
              </div>
              <span>-{formatCurrency(totalDeposit)}</span>
            </div>
            <Separator />
            <div className="flex justify-between text-xl font-bold">
              <span>Còn lại</span>
              <span className={remainingAmount > 0 ? 'text-destructive' : 'text-green-600'}>
                {formatCurrency(remainingAmount)}
              </span>
            </div>
          </div>
        </CardContent>
      </Card>

      {/* Edit Guest Dialog */}
      <EditGuestDialog
        open={isEditGuestOpen}
        onOpenChange={setIsEditGuestOpen}
        bookingId={booking.id}
        initialData={{
          guest_name: booking.guest_name,
          guest_phone: booking.guest_phone,
        }}
        onSuccess={fetchData}
      />

      {/* Edit Notes Dialog */}
      <EditNotesDialog
        open={isEditNotesOpen}
        onOpenChange={setIsEditNotesOpen}
        bookingId={booking.id}
        initialNotes={booking.notes}
        onSuccess={fetchData}
      />

      {/* Edit Room Dialog */}
      <EditRoomDialog
        open={isEditRoomOpen}
        onOpenChange={setIsEditRoomOpen}
        bookingId={booking.id}
        initialData={{
          room_id: booking.room_id,
          check_in_date: booking.check_in_date,
          check_in_time: booking.check_in_time,
          check_out_date: booking.check_out_date,
          check_out_time: booking.check_out_time,
          room_price: booking.room_price,
          current_room: booking.room,
        }}
        onSuccess={fetchData}
      />

      {/* Edit Deposit Dialog */}
      <EditDepositDialog
        open={isEditDepositOpen}
        onOpenChange={setIsEditDepositOpen}
        bookingId={booking.id}
        initialDeposit={booking.deposit}
        totalAmount={grandTotal}
        onSuccess={fetchData}
      />

      {/* Add Motorbike Dialog */}
      <Dialog open={isMotorbikeDialogOpen} onOpenChange={setIsMotorbikeDialogOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Thuê xe máy</DialogTitle>
          </DialogHeader>
          <div className="space-y-4">
            {/* Date selection FIRST */}
            <div className="grid grid-cols-2 gap-4">
              <div className="space-y-2">
                <Label>Ngày bắt đầu *</Label>
                <DatePicker
                  id="motorbike_start"
                  value={motorbikeForm.start_date}
                  onChange={(value) => handleMotorbikeFormChange('start_date', value)}
                />
              </div>
              <div className="space-y-2">
                <Label>Ngày kết thúc *</Label>
                <DatePicker
                  id="motorbike_end"
                  value={motorbikeForm.end_date}
                  onChange={(value) => handleMotorbikeFormChange('end_date', value)}
                  min={motorbikeForm.start_date}
                />
              </div>
            </div>
            
            {/* Motorbike selection - only after dates are selected */}
            <div className="space-y-2">
              <Label htmlFor="motorbike_id">Xe máy *</Label>
              <Select
                value={motorbikeForm.motorbike_id}
                onValueChange={(v) => handleMotorbikeFormChange('motorbike_id', v)}
                disabled={!motorbikeForm.start_date || !motorbikeForm.end_date}
              >
                <SelectTrigger>
                  <SelectValue placeholder={
                    !motorbikeForm.start_date || !motorbikeForm.end_date 
                      ? "Chọn ngày trước" 
                      : "Chọn xe máy"
                  } />
                </SelectTrigger>
                <SelectContent>
                  {availableMotorbikes.map((m) => (
                    <SelectItem key={m.id} value={m.id}>
                      {m.name} {m.license_plate && `(${m.license_plate})`} - {formatCurrency(m.price_per_day)}/ngày
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              {motorbikeForm.start_date && motorbikeForm.end_date && availableMotorbikes.length === 0 && (
                <p className="text-sm text-muted-foreground">Không có xe máy trống trong thời gian này</p>
              )}
            </div>
            
            <div className="space-y-2">
              <Label htmlFor="motorbike_price">Giá/ngày</Label>
              <Input
                id="motorbike_price"
                type="number"
                value={motorbikeForm.price_per_day}
                onChange={(e) => handleMotorbikeFormChange('price_per_day', e.target.value)}
                disabled={!motorbikeForm.motorbike_id}
              />
            </div>

            {/* Custom Price Toggle */}
            <div className="flex items-center space-x-2">
              <Checkbox
                id="use_motorbike_custom_price"
                checked={useMotorbikeCustomPrice}
                onCheckedChange={(checked) => {
                  setUseMotorbikeCustomPrice(checked as boolean);
                  if (!checked) {
                    setMotorbikeCustomTotal('');
                  }
                }}
                disabled={!motorbikeForm.motorbike_id}
              />
              <Label htmlFor="use_motorbike_custom_price" className="text-sm font-normal cursor-pointer">
                Sử dụng giá tùy chỉnh
              </Label>
            </div>

            {useMotorbikeCustomPrice && (
              <div className="space-y-2">
                <Label htmlFor="motorbike_custom_total">Tổng tiền thuê xe</Label>
                <Input
                  id="motorbike_custom_total"
                  type="number"
                  value={motorbikeCustomTotal}
                  onChange={(e) => setMotorbikeCustomTotal(e.target.value)}
                  placeholder="Nhập tổng tiền"
                />
              </div>
            )}

            <div className="p-3 bg-muted rounded-lg">
              <div className="flex justify-between">
                <span className="text-muted-foreground">Tổng tiền thuê xe</span>
                <span className="font-semibold">
                  {formatCurrency(useMotorbikeCustomPrice ? (parseFloat(motorbikeCustomTotal) || 0) : calculatedMotorbikePrice)}
                </span>
              </div>
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setIsMotorbikeDialogOpen(false)}>
              Hủy
            </Button>
            <Button 
              onClick={handleAddMotorbike} 
              disabled={!motorbikeForm.motorbike_id || !motorbikeForm.start_date || !motorbikeForm.end_date}
            >
              Thêm
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Delete Motorbike Confirmation */}
      <AlertDialog open={!!deletingMotorbike} onOpenChange={() => setDeletingMotorbike(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Xóa xe máy thuê?</AlertDialogTitle>
            <AlertDialogDescription>
              Bạn có chắc muốn xóa xe "{deletingMotorbike?.motorbike?.name || 'này'}"?
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Hủy</AlertDialogCancel>
            <AlertDialogAction
              onClick={handleDeleteMotorbike}
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
            >
              Xóa
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* Add Surcharge Dialog */}
      <Dialog open={isSurchargeDialogOpen} onOpenChange={setIsSurchargeDialogOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Thêm phụ thu</DialogTitle>
          </DialogHeader>
          <div className="space-y-4">
            <div className="space-y-2">
              <Label htmlFor="surcharge_description">Mô tả *</Label>
              <Input
                id="surcharge_description"
                placeholder="VD: Giặt ủi, minibar..."
                value={surchargeForm.description}
                onChange={(e) =>
                  setSurchargeForm({ ...surchargeForm, description: e.target.value })
                }
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="surcharge_amount">Số tiền *</Label>
              <Input
                id="surcharge_amount"
                type="number"
                placeholder="0"
                value={surchargeForm.amount}
                onChange={(e) =>
                  setSurchargeForm({ ...surchargeForm, amount: e.target.value })
                }
              />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setIsSurchargeDialogOpen(false)}>
              Hủy
            </Button>
            <Button onClick={handleAddSurcharge}>Thêm</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Delete Surcharge Confirmation */}
      <AlertDialog open={!!deletingSurcharge} onOpenChange={() => setDeletingSurcharge(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Xóa phụ thu?</AlertDialogTitle>
            <AlertDialogDescription>
              Bạn có chắc muốn xóa phụ thu "{deletingSurcharge?.description}"?
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Hủy</AlertDialogCancel>
            <AlertDialogAction
              onClick={handleDeleteSurcharge}
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
            >
              Xóa
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* Delete Booking Confirmation */}
      <AlertDialog open={isDeleteDialogOpen} onOpenChange={setIsDeleteDialogOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Xác nhận xóa booking?</AlertDialogTitle>
            <AlertDialogDescription>
              Bạn có chắc muốn xóa booking của "{booking.guest_name}"? Hành động này
              sẽ xóa cả thông tin thuê xe và phụ thu liên quan.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Hủy</AlertDialogCancel>
            <AlertDialogAction
              onClick={handleDelete}
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
            >
              Xóa
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* Checkout Confirmation Dialog */}
      <AlertDialog open={isCheckoutDialogOpen} onOpenChange={setIsCheckoutDialogOpen}>
        <AlertDialogContent className="max-w-lg">
          <AlertDialogHeader>
            <AlertDialogTitle className="flex items-center gap-2 text-xl">
              {isEarlyCheckout ? (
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
                {/* Guest & Room Info */}
                <div className="flex items-center gap-3 p-3 bg-muted/50 rounded-lg">
                  <div className="p-2 bg-background rounded-full">
                    <User className="h-4 w-4 text-muted-foreground" />
                  </div>
                  <div>
                    <p className="font-medium">{booking.guest_name}</p>
                    <p className="text-sm text-muted-foreground">
                      Phòng {booking.room?.room_number || 'Chưa chọn'}
                    </p>
                  </div>
                </div>

                {isEarlyCheckout && (
                  <div className="flex items-start gap-2 p-3 bg-amber-50 border border-amber-200 rounded-lg text-amber-800">
                    <Calendar className="h-4 w-4 mt-0.5 shrink-0" />
                    <div className="text-sm">
                      <p className="font-medium">Khách trả phòng sớm</p>
                      <p className="text-amber-700">
                        Dự kiến: {formatDate(booking.check_out_date)} → Hôm nay: {formatDate(getTodayLocalString())}
                      </p>
                    </div>
                  </div>
                )}
                
                {/* Payment Summary */}
                <div className="border rounded-lg overflow-hidden">
                  <div className="bg-muted/30 px-4 py-2 border-b">
                    <p className="font-medium text-sm flex items-center gap-2">
                      <DollarSign className="h-4 w-4" />
                      Chi tiết thanh toán
                    </p>
                  </div>
                  <div className="p-4 space-y-3">
                    {/* Main room price */}
                    <div className="flex justify-between">
                      <span className="text-muted-foreground">Tiền phòng chính</span>
                      <span className="font-medium">
                        {formatCurrency(isEarlyCheckout ? Math.round(earlyCheckoutPrice) : booking.room_price)}
                      </span>
                    </div>
                    {isEarlyCheckout && Math.round(earlyCheckoutPrice) !== Math.round(booking.room_price) && (
                      <div className="flex justify-between text-sm">
                        <span className="text-muted-foreground pl-4">Giá ban đầu</span>
                        <span className="text-muted-foreground line-through">
                          {formatCurrency(booking.room_price)}
                        </span>
                      </div>
                    )}
                    
                    {/* Additional rooms */}
                    {additionalRooms.length > 0 && (
                      <>
                        <div className="flex justify-between">
                          <span className="text-muted-foreground">Tiền phòng bổ sung ({additionalRooms.length})</span>
                          <span className="font-medium">
                            {formatCurrency(isEarlyCheckout ? Math.round(earlyAdditionalRoomsPrice) : additionalRoomTotal)}
                          </span>
                        </div>
                        {isEarlyCheckout && Math.round(earlyAdditionalRoomsPrice) !== Math.round(additionalRoomTotal) && (
                          <div className="flex justify-between text-sm">
                            <span className="text-muted-foreground pl-4">Giá ban đầu</span>
                            <span className="text-muted-foreground line-through">
                              {formatCurrency(additionalRoomTotal)}
                            </span>
                          </div>
                        )}
                      </>
                    )}
                    
                    {(motorbikeTotal > 0 || (isEarlyCheckout && earlyMotorbikeTotal > 0)) && (
                      <>
                        <div className="flex justify-between">
                          <span className="text-muted-foreground flex items-center gap-1">
                            <Bike className="h-3.5 w-3.5" />
                            Tiền xe máy
                          </span>
                          <span className="font-medium">
                            {formatCurrency(isEarlyCheckout ? earlyMotorbikeTotal : motorbikeTotal)}
                          </span>
                        </div>
                        {isEarlyCheckout && earlyMotorbikeTotal !== motorbikeTotal && (
                          <div className="flex justify-between text-sm">
                            <span className="text-muted-foreground pl-4">Giá ban đầu</span>
                            <span className="text-muted-foreground line-through">
                              {formatCurrency(motorbikeTotal)}
                            </span>
                          </div>
                        )}
                      </>
                    )}
                    {surchargeTotal > 0 && (
                      <div className="flex justify-between">
                        <span className="text-muted-foreground">Phụ thu</span>
                        <span className="font-medium">{formatCurrency(surchargeTotal)}</span>
                      </div>
                    )}
                    
                    <Separator />
                    
                    <div className="flex justify-between text-base font-medium">
                      <span>Tổng cộng</span>
                      <span>
                        {formatCurrency(
                          (isEarlyCheckout 
                            ? earlyCheckoutPrice + earlyAdditionalRoomsPrice + earlyMotorbikeTotal 
                            : booking.room_price + additionalRoomTotal + motorbikeTotal) + 
                          surchargeTotal
                        )}
                      </span>
                    </div>
                    <div className="flex justify-between text-green-600">
                      <span>Đã đặt cọc</span>
                      <span>- {formatCurrency(totalDeposit)}</span>
                    </div>
                    
                    <div className="pt-2 border-t">
                      <div className="flex justify-between items-center">
                        <span className="text-lg font-bold">Còn phải thu</span>
                        <span className={`text-xl font-bold ${
                          ((isEarlyCheckout 
                            ? earlyCheckoutPrice + earlyAdditionalRoomsPrice + earlyMotorbikeTotal 
                            : booking.room_price + additionalRoomTotal + motorbikeTotal) + 
                            surchargeTotal - totalDeposit) > 0 
                            ? 'text-destructive' 
                            : 'text-green-600'
                        }`}>
                          {formatCurrency(
                            (isEarlyCheckout 
                              ? earlyCheckoutPrice + earlyAdditionalRoomsPrice + earlyMotorbikeTotal 
                              : booking.room_price + additionalRoomTotal + motorbikeTotal) + 
                            surchargeTotal - 
                            totalDeposit
                          )}
                        </span>
                      </div>
                    </div>
                  </div>
                </div>

                {isEarlyCheckout && (
                  <p className="text-sm text-muted-foreground text-center">
                    Bạn muốn tính lại giá theo số ngày thực tế hay giữ nguyên giá ban đầu?
                  </p>
                )}
              </div>
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter className="flex-col sm:flex-row gap-2 mt-4">
            <AlertDialogCancel className="w-full sm:w-auto">Hủy</AlertDialogCancel>
            {isEarlyCheckout ? (
              <>
                <Button
                  variant="outline"
                  className="w-full sm:w-auto"
                  onClick={() => performCheckout('checked_out', false)}
                >
                  Giữ giá gốc
                </Button>
                <Button
                  className="w-full sm:w-auto"
                  onClick={() => performCheckout('checked_out', true)}
                >
                  Tính lại ({formatCurrency(earlyCheckoutPrice + earlyAdditionalRoomsPrice + earlyMotorbikeTotal)})
                </Button>
              </>
            ) : (
              <Button className="w-full sm:w-auto" onClick={() => performCheckout('checked_out', false)}>
                Xác nhận trả phòng
              </Button>
            )}
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* Change Room Dialog */}
      {booking.room_id && (
        <ChangeRoomDialog
          open={isChangeRoomOpen}
          onOpenChange={setIsChangeRoomOpen}
          bookingId={booking.id}
          currentRoom={{
            id: booking.room_id,
            room_number: booking.room?.room_number || '',
            room_type_name: booking.room?.room_type?.name,
          }}
          checkInDate={booking.check_in_date}
          checkOutDate={booking.check_out_date}
          currentRoomPrice={booking.room_price}
          isLocked={Number((booking as any).room_locked) === 1}
          onSuccess={fetchData}
        />
      )}

      {/* Edit Guest Phone Dialog (Admin only) */}
      <Dialog open={isEditPhoneOpen} onOpenChange={setIsEditPhoneOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Cập nhật số điện thoại khách</DialogTitle>
          </DialogHeader>
          <div className="space-y-4">
            <div>
              <label className="text-sm font-medium">Số điện thoại</label>
              <input
                type="tel"
                value={phoneValue}
                onChange={(e) => setPhoneValue(e.target.value)}
                placeholder="Nhập số điện thoại mới"
                className="w-full px-3 py-2 border border-input rounded-md bg-background text-foreground placeholder-muted-foreground focus:outline-none focus:ring-2 focus:ring-primary mt-1"
              />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setIsEditPhoneOpen(false)}>
              Hủy
            </Button>
            <Button onClick={handleUpdateGuestPhone}>
              Cập nhật
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
