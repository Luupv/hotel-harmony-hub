import { useState, useEffect, useMemo } from 'react';
import { useNavigate, Link, useSearchParams } from 'react-router-dom';
import { motorbikesApi, pricePresetsApi } from '@/lib/db';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Switch } from '@/components/ui/switch';
import { DatePicker } from '@/components/ui/date-picker';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { useToast } from '@/hooks/use-toast';
import { formatCurrency, DEFAULT_CHECK_IN_TIME, DEFAULT_CHECK_OUT_TIME } from '@/lib/constants';
import { ArrowLeft, Save, Plus, Trash2, Bike, CalendarDays, AlertCircle } from 'lucide-react';
import { differenceInDays, format } from 'date-fns';
import { calculateRoomPrice, calculateMotorbikePrice } from '@/lib/pricing';
import { Badge } from '@/components/ui/badge';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { rooms as roomsData, bookings as bookingsData } from '@/lib/data';
import { computeRoomSuggestions, computeFlexibleSuggestions } from '@/lib/roomSuggestions';

interface Room {
  id: string;
  room_number: string;
  room_types?: {
    name: string;
    base_price: number;
  } | null;
  room_type?: {
    name: string;
    base_price: number;
  } | null;
}

interface Booking {
  id: string;
  room_id: string;
  check_in_date: string;
  check_out_date: string;
  check_in_time?: string | null;
  check_out_time?: string | null;
  guest_name?: string | null;
  status: string;
  additional_room_ids?: string[]; // room IDs from booking_rooms
}

interface Motorbike {
  id: string;
  name: string;
  license_plate: string | null;
  price_per_day: number;
}

interface Surcharge {
  description: string;
  amount: number;
}

interface MotorbikeRental {
  id: string;
  motorbike_id: string;
  start_date: string;
  end_date: string;
  price_per_day: number;
  deposit: number;
  useCustomPrice: boolean;
  customPricePerDay: number;
  selectedPresetId?: string;
  availableBikes: Motorbike[]; // Danh sách xe trống cho khoảng thời gian này
  isLoadingBikes: boolean;
}

interface PricePreset {
  id: string;
  name: string;
  type: 'room' | 'motorbike';
  price: number;
  is_default: boolean;
}

interface SelectedRoom {
  id: string; // unique ID for this selection
  roomId: string;
  useCustomPrice: boolean;
  customPricePerNight: number;
  presetId: string;
  isLocked: boolean; // "phòng yêu cầu" — chặn đổi phòng tự động
}

export default function BookingNew() {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const { toast } = useToast();
  const [isLoading, setIsLoading] = useState(false);
  const [prefilledRoomId] = useState<string | null>(searchParams.get('room_id'));
  const [prefillApplied, setPrefillApplied] = useState(false);
  const [allRooms, setAllRooms] = useState<Room[]>([]);
  const [existingBookings, setExistingBookings] = useState<Booking[]>([]);
  const [isLoadingBookings, setIsLoadingBookings] = useState(false);
  const [bookingsReady, setBookingsReady] = useState(false);
  const [serverAvailableIds, setServerAvailableIds] = useState<Set<string> | null>(null);
  const [isCheckingAvailability, setIsCheckingAvailability] = useState(false);
  // Phòng trống nếu tính CHÍNH XÁC theo giờ (không đệm ngày cho nhận sớm/trả trễ)
  const [serverExactIds, setServerExactIds] = useState<Set<string> | null>(null);

  const [motorbikes, setMotorbikes] = useState<Motorbike[]>([]);
  const [roomPricePresets, setRoomPricePresets] = useState<PricePreset[]>([]);
  const [motorbikePricePresets, setMotorbikePricePresets] = useState<PricePreset[]>([]);

  // Multi-room selection state
  const [selectedRooms, setSelectedRooms] = useState<SelectedRoom[]>([]);

  const [formData, setFormData] = useState({
    guest_name: '',
    guest_phone: '',
    check_in_date: searchParams.get('check_in') || format(new Date(), 'yyyy-MM-dd'),
    check_in_time: DEFAULT_CHECK_IN_TIME,
    check_out_date: searchParams.get('check_out') || '',
    check_out_time: DEFAULT_CHECK_OUT_TIME,
    deposit: 0,
    notes: '',
  });

  const [surcharges, setSurcharges] = useState<Surcharge[]>([]);
  const [motorbikeRentals, setMotorbikeRentals] = useState<MotorbikeRental[]>([]);

  // Check room availability for selected dates
  const getRoomAvailability = useMemo(() => {
    if (!formData.check_in_date || !formData.check_out_date) {
      return [];
    }

    const checkInStr = formData.check_in_date;
    const checkOutStr = formData.check_out_date;
    const requestedStart = `${checkInStr} ${(formData.check_in_time || DEFAULT_CHECK_IN_TIME).slice(0, 5)}`;
    const requestedEnd = `${checkOutStr} ${(formData.check_out_time || DEFAULT_CHECK_OUT_TIME).slice(0, 5)}`;

    return allRooms.map(room => {
      // Check if room is already selected in this booking
      const isSelectedInBooking = selectedRooms.some(sr => sr.roomId === room.id);
      
      const conflictingBooking = existingBookings.find(booking => {
        // Check main room_id
        const isThisRoom = booking.room_id === room.id;
        // Check additional rooms
        const isAdditionalRoom = (booking.additional_room_ids || []).includes(room.id);
        
        if (!isThisRoom && !isAdditionalRoom) return false;
        if (booking.status === 'cancelled' || booking.status === 'checked_out') return false;
        
        const bookingCheckInStr = `${booking.check_in_date} ${(booking.check_in_time || DEFAULT_CHECK_IN_TIME).slice(0, 5)}`;
        const bookingCheckOutStr = `${booking.check_out_date} ${(booking.check_out_time || DEFAULT_CHECK_OUT_TIME).slice(0, 5)}`;
        
        return requestedStart < bookingCheckOutStr && requestedEnd > bookingCheckInStr;
      });

      // Server là nguồn chuẩn (đã tính giờ nhận/trả + block OTA). Chỉ dùng
      // kết quả tính tại chỗ khi chưa có phản hồi từ server.
      const serverSaysFree = serverAvailableIds ? serverAvailableIds.has(room.id) : !conflictingBooking;

      return {
        room,
        isAvailable: serverSaysFree && !isSelectedInBooking,
        hasConflict: !serverSaysFree,
        isSelectedInBooking,
      };
    });
  }, [allRooms, existingBookings, formData.check_in_date, formData.check_out_date, formData.check_in_time, formData.check_out_time, selectedRooms, serverAvailableIds]);


  // Gợi ý phòng phù hợp / tổ hợp 2 phòng
  const roomSuggestions = useMemo(() => {
    if (!formData.check_in_date || !formData.check_out_date) {
      return { singles: [], combos: [] };
    }
    return computeRoomSuggestions(
      allRooms as any,
      existingBookings as any,
      formData.check_in_date,
      formData.check_out_date,
      {
        excludeRoomIds: selectedRooms.map(sr => sr.roomId),
        maxCombos: 5,
        checkInTime: formData.check_in_time || DEFAULT_CHECK_IN_TIME,
        checkOutTime: formData.check_out_time || DEFAULT_CHECK_OUT_TIME,
      }
    );
  }, [allRooms, existingBookings, formData.check_in_date, formData.check_out_date, formData.check_in_time, formData.check_out_time, selectedRooms]);

  // Gợi ý theo giờ linh hoạt (khách trước trả sớm / khách sau nhận trễ)
  const flexibleSuggestions = useMemo(() => {
    if (!formData.check_in_date || !formData.check_out_date) return [];
    return computeFlexibleSuggestions(
      allRooms as any,
      existingBookings as any,
      formData.check_in_date,
      formData.check_out_date,
      formData.check_in_time || DEFAULT_CHECK_IN_TIME,
      formData.check_out_time || DEFAULT_CHECK_OUT_TIME,
      { excludeRoomIds: selectedRooms.map(sr => sr.roomId), max: 8 }
    );
  }, [
    allRooms,
    existingBookings,
    formData.check_in_date,
    formData.check_out_date,
    formData.check_in_time,
    formData.check_out_time,
    selectedRooms,
  ]);

  // Phòng chỉ vướng vì quy tắc đệm ngày (nhận sớm chặn đêm trước / trả trễ chặn
  // ngày sau) — vẫn dùng được nếu chấp nhận rủi ro OTA, nên đưa xuống mục linh hoạt.
  const bufferSuggestions = useMemo(() => {
    if (!serverExactIds || !serverAvailableIds) return [] as typeof flexibleSuggestions;
    const inT = (formData.check_in_time || DEFAULT_CHECK_IN_TIME).slice(0, 5);
    const outT = (formData.check_out_time || DEFAULT_CHECK_OUT_TIME).slice(0, 5);
    const selected = new Set(selectedRooms.map((sr) => sr.roomId));
    return allRooms
      .filter(
        (r) => serverExactIds.has(r.id) && !serverAvailableIds.has(r.id) && !selected.has(r.id)
      )
      .map((r) => {
        const reasons: string[] = [];
        if (inT < '14:00') reasons.push(`Nhận sớm ${inT} → hệ thống chặn thêm đêm hôm trước trên OTA.`);
        if (outT > '12:00') reasons.push(`Trả trễ ${outT} → hệ thống chặn thêm ngày hôm sau trên OTA.`);
        if (reasons.length === 0) reasons.push('Chỉ vướng ở ranh giới ngày liền kề.');
        return { room: r as any, reasons };
      });
  }, [allRooms, serverExactIds, serverAvailableIds, formData.check_in_time, formData.check_out_time, selectedRooms]);

  const allFlexSuggestions = useMemo(() => {
    const map = new Map<string, { room: any; reasons: string[] }>();
    for (const f of [...flexibleSuggestions, ...bufferSuggestions]) {
      const cur = map.get(f.room.id);
      if (cur) cur.reasons = Array.from(new Set([...cur.reasons, ...f.reasons]));
      else map.set(f.room.id, { room: f.room, reasons: [...f.reasons] });
    }
    return Array.from(map.values());
  }, [flexibleSuggestions, bufferSuggestions]);

  // Phòng cần "giờ linh hoạt" phải bị loại khỏi danh sách gợi ý chính
  const flexRoomIds = useMemo(
    () => new Set(allFlexSuggestions.map((f) => f.room.id)),
    [allFlexSuggestions]
  );
  const strictSingles = useMemo(
    () =>
      roomSuggestions.singles.filter(
        (r) => !flexRoomIds.has(r.id) && (!serverAvailableIds || serverAvailableIds.has(r.id))
      ),
    [roomSuggestions.singles, flexRoomIds, serverAvailableIds]
  );





  // Normalize room type access (API may return room_types or room_type)
  const getRoomType = (room: Room) => room.room_types || room.room_type;

  const nights =
    formData.check_in_date && formData.check_out_date
      ? Math.max(differenceInDays(new Date(formData.check_out_date), new Date(formData.check_in_date)), 1)
      : 0;

  // Calculate total rooms price
  const calculateRoomsTotal = useMemo(() => {
    return selectedRooms.reduce((total, sr) => {
      const room = allRooms.find(r => r.id === sr.roomId);
      if (!room) return total;
      
      const basePrice = getRoomType(room)?.base_price || 0;
      const pricePerNight = sr.useCustomPrice ? sr.customPricePerNight : basePrice;
      
      const breakdown = calculateRoomPrice(
        formData.check_in_date,
        formData.check_out_date,
        pricePerNight
      );
      
      return total + breakdown.totalRoomPrice;
    }, 0);
  }, [selectedRooms, allRooms, formData.check_in_date, formData.check_out_date]);

  const roomPrice = calculateRoomsTotal;
  const totalSurcharges = surcharges.reduce((sum, s) => sum + s.amount, 0);
  
  // Calculate motorbike rentals
  const totalMotorbikeRentals = motorbikeRentals.reduce((sum, rental) => {
    try {
      if (rental.start_date && rental.end_date && rental.motorbike_id) {
        const bike = rental.availableBikes.find(m => m.id === rental.motorbike_id);
        if (bike) {
          const pricePerDay = rental.useCustomPrice ? rental.customPricePerDay : bike.price_per_day;
          const { total } = calculateMotorbikePrice(
            rental.start_date,
            rental.end_date,
            pricePerDay
          );
          return sum + total;
        }
      }
    } catch (error) {
      console.error('Error calculating motorbike rental:', error);
    }
    return sum;
  }, 0);

  const totalAmount = roomPrice + totalSurcharges + totalMotorbikeRentals;

  // Fetch rooms, motorbikes, and price presets
  useEffect(() => {
    const fetchStaticData = async () => {
      try {
        const [roomsRes, motorbikesRes, presetsRes] = await Promise.all([
          roomsData.getAll(),
          motorbikesApi.getAll(),
          pricePresetsApi.getAll(),
        ]);
        
        const availableRooms = ((roomsRes.data as Room[]) || []).filter(
          (r: any) => r.status === 'available'
        );
        const availableBikes = ((motorbikesRes.data as Motorbike[]) || []).filter(
          (m: any) => m.status === 'available'
        );
        
        const allPresets = (presetsRes.data as PricePreset[]) || [];
        setRoomPricePresets(allPresets.filter(p => p.type === 'room').sort((a, b) => a.price - b.price));
        setMotorbikePricePresets(allPresets.filter(p => p.type === 'motorbike').sort((a, b) => a.price - b.price));
        
        setAllRooms(availableRooms);
        setMotorbikes(availableBikes);
      } catch (error) {
        console.error('Error fetching static data:', error);
        toast({
          variant: 'destructive',
          title: 'Lỗi kết nối',
          description: 'Không thể tải dữ liệu. Vui lòng kiểm tra kết nối mạng.',
        });
      }
    };
    fetchStaticData();
  }, []);


  // Auto-add prefilled room from URL (?room_id=...) once rooms are loaded
  useEffect(() => {
    if (prefillApplied || !prefilledRoomId || allRooms.length === 0) return;
    const room = allRooms.find(r => r.id === prefilledRoomId);
    if (!room) return;
    setSelectedRooms([{
      id: crypto.randomUUID(),
      roomId: prefilledRoomId,
      useCustomPrice: false,
      customPricePerNight: (room.room_types || room.room_type)?.base_price || 0,
      presetId: '',
      isLocked: false,
    }]);
    setPrefillApplied(true);
  }, [allRooms, prefilledRoomId, prefillApplied]);

  // Refetch bookings whenever dates change
  useEffect(() => {
    const fetchBookings = async () => {
      if (!formData.check_in_date || !formData.check_out_date) return;
      
      setIsLoadingBookings(true);
      setBookingsReady(false);
      try {
        const [pendingRes, checkedInRes] = await Promise.all([
          bookingsData.getAll({ status: 'pending' }),
          bookingsData.getAll({ status: 'checked_in' }),
        ]);

        if (pendingRes.error || checkedInRes.error) {
          throw pendingRes.error || checkedInRes.error || new Error('Không thể tải lịch phòng');
        }
        
        const allBookings = [
          ...(((pendingRes.data as Booking[]) || [])),
          ...(((checkedInRes.data as Booking[]) || []))
        ];

        // Fetch booking_rooms for each booking to know additional rooms
        const bookingsWithRooms = await Promise.all(
          allBookings.map(async (booking) => {
            try {
              const { data: rooms } = await bookingsData.getBookingRooms(booking.id);
              return {
                ...booking,
                additional_room_ids: (rooms || []).map((r: any) => r.room_id),
              };
            } catch {
              return { ...booking, additional_room_ids: [] };
            }
          })
        );

        setExistingBookings(bookingsWithRooms);
        setBookingsReady(true);
      } catch (error) {
        console.error('Error fetching bookings:', error);
        setExistingBookings([]);
        toast({
          variant: 'destructive',
          title: 'Không thể kiểm tra phòng trống',
          description: 'Lịch booking chưa tải được nên hệ thống tạm khóa danh sách chọn phòng. Vui lòng thử lại.',
        });
      } finally {
        setIsLoadingBookings(false);
      }
    };
    fetchBookings();
  }, [formData.check_in_date, formData.check_out_date]);

  // Realtime: mỗi khi đổi ngày HOẶC giờ nhận/trả → hỏi lại server danh sách phòng trống theo đúng giờ
  useEffect(() => {
    const { check_in_date, check_out_date, check_in_time, check_out_time } = formData;
    if (!check_in_date || !check_out_date || check_in_date >= check_out_date) {
      setServerAvailableIds(null);
      setServerExactIds(null);
      return;
    }
    let cancelled = false;
    setIsCheckingAvailability(true);
    const timer = setTimeout(async () => {
      try {
        const inT = (check_in_time || DEFAULT_CHECK_IN_TIME).slice(0, 5);
        const outT = (check_out_time || DEFAULT_CHECK_OUT_TIME).slice(0, 5);
        const [strictRes, exactRes] = await Promise.all([
          roomsData.getAvailable(check_in_date, check_out_date, inT, outT, 'strict'),
          roomsData.getAvailable(check_in_date, check_out_date, inT, outT, 'exact'),
        ]);
        if (cancelled) return;
        setServerAvailableIds(
          strictRes.error ? null : new Set(((strictRes.data as Room[]) || []).map((r) => r.id))
        );
        setServerExactIds(
          exactRes.error ? null : new Set(((exactRes.data as Room[]) || []).map((r) => r.id))
        );
      } catch {
        if (!cancelled) { setServerAvailableIds(null); setServerExactIds(null); }
      } finally {
        if (!cancelled) setIsCheckingAvailability(false);
      }
    }, 350);
    return () => {
      cancelled = true;
      clearTimeout(timer);
      setIsCheckingAvailability(false);
    };
  }, [
    formData.check_in_date,
    formData.check_out_date,
    formData.check_in_time,
    formData.check_out_time,
  ]);


  // Add a room to selection
  const addRoomSelection = (roomId: string) => {
    const room = allRooms.find(r => r.id === roomId);
    if (!room) return;
    
    setSelectedRooms([
      ...selectedRooms,
      {
        id: crypto.randomUUID(),
        roomId,
        useCustomPrice: false,
        customPricePerNight: getRoomType(room)?.base_price || 0,
        presetId: '',
        isLocked: false,
      },
    ]);
  };

  const removeRoomSelection = (id: string) => {
    setSelectedRooms(selectedRooms.filter(sr => sr.id !== id));
  };

  const updateRoomSelection = (id: string, updates: Partial<SelectedRoom>) => {
    setSelectedRooms(prev => prev.map(sr => 
      sr.id === id ? { ...sr, ...updates } : sr
    ));
  };

  const getRoomPriceForSelection = (sr: SelectedRoom) => {
    const room = allRooms.find(r => r.id === sr.roomId);
    if (!room) return 0;
    
    const basePrice = getRoomType(room)?.base_price || 0;
    const pricePerNight = sr.useCustomPrice ? sr.customPricePerNight : basePrice;
    
    const breakdown = calculateRoomPrice(
      formData.check_in_date,
      formData.check_out_date,
      pricePerNight
    );
    
    return breakdown.totalRoomPrice;
  };

  const addSurcharge = () => {
    setSurcharges([...surcharges, { description: '', amount: 0 }]);
  };

  const removeSurcharge = (index: number) => {
    setSurcharges(surcharges.filter((_, i) => i !== index));
  };

  const updateSurcharge = (index: number, field: keyof Surcharge, value: string | number) => {
    const updated = [...surcharges];
    updated[index] = { ...updated[index], [field]: value };
    setSurcharges(updated);
  };

  const addMotorbikeRental = async () => {
    const newRental: MotorbikeRental = {
      id: crypto.randomUUID(),
      motorbike_id: '',
      start_date: formData.check_in_date,
      end_date: formData.check_out_date,
      price_per_day: 0,
      deposit: 0,
      useCustomPrice: false,
      customPricePerDay: 0,
      selectedPresetId: '',
      availableBikes: [],
      isLoadingBikes: true,
    };
    
    setMotorbikeRentals([...motorbikeRentals, newRental]);
    
    // Fetch available bikes for this rental's date range
    try {
      const { data } = await motorbikesApi.getAvailable(
        formData.check_in_date,
        formData.check_out_date
      );
      setMotorbikeRentals(prev => prev.map(r => 
        r.id === newRental.id 
          ? { ...r, availableBikes: (data as Motorbike[]) || [], isLoadingBikes: false }
          : r
      ));
    } catch (error) {
      console.error('Error fetching available motorbikes:', error);
      setMotorbikeRentals(prev => prev.map(r => 
        r.id === newRental.id ? { ...r, isLoadingBikes: false } : r
      ));
    }
  };

  const removeMotorbikeRental = (id: string) => {
    setMotorbikeRentals(motorbikeRentals.filter((r) => r.id !== id));
  };

  const updateMotorbikeRental = async (id: string, field: keyof Omit<MotorbikeRental, 'id' | 'availableBikes' | 'isLoadingBikes'>, value: string | number | boolean) => {
    setMotorbikeRentals(prev => prev.map(rental => {
      if (rental.id !== id) return rental;
      
      const updated = { ...rental, [field]: value };
      
      // Auto-fill price when motorbike is selected
      if (field === 'motorbike_id') {
        const bike = rental.availableBikes.find((m) => m.id === value);
        if (bike) {
          updated.price_per_day = bike.price_per_day;
          updated.customPricePerDay = bike.price_per_day;
        }
      }
      
      return updated;
    }));
    
    // Re-fetch available bikes when dates change
    if (field === 'start_date' || field === 'end_date') {
      const rental = motorbikeRentals.find(r => r.id === id);
      if (!rental) return;
      
      const newStartDate = field === 'start_date' ? value as string : rental.start_date;
      const newEndDate = field === 'end_date' ? value as string : rental.end_date;
      
      if (newStartDate && newEndDate && newStartDate <= newEndDate) {
        setMotorbikeRentals(prev => prev.map(r => 
          r.id === id ? { ...r, isLoadingBikes: true, motorbike_id: '' } : r
        ));
        
        try {
          const { data } = await motorbikesApi.getAvailable(newStartDate, newEndDate);
          setMotorbikeRentals(prev => prev.map(r => 
            r.id === id 
              ? { ...r, availableBikes: (data as Motorbike[]) || [], isLoadingBikes: false }
              : r
          ));
        } catch (error) {
          console.error('Error fetching available motorbikes:', error);
          setMotorbikeRentals(prev => prev.map(r => 
            r.id === id ? { ...r, isLoadingBikes: false } : r
          ));
        }
      }
    }
  };

  const getMotorbikeRentalTotal = (rental: MotorbikeRental) => {
    try {
      if (rental.start_date && rental.end_date && rental.motorbike_id) {
        const bike = rental.availableBikes.find(m => m.id === rental.motorbike_id);
        if (bike) {
          const pricePerDay = rental.useCustomPrice ? rental.customPricePerDay : bike.price_per_day;
          const { total } = calculateMotorbikePrice(
            rental.start_date,
            rental.end_date,
            pricePerDay
          );
          return total;
        }
      }
    } catch (error) {
      console.error('Error calculating motorbike total:', error);
    }
    return 0;
  };

  const handleCreateCombo = async (combo: { roomA: any; roomB: any; splitDate: string }) => {
    if (!formData.guest_name || !formData.guest_phone) {
      toast({
        variant: 'destructive',
        title: 'Thiếu thông tin',
        description: 'Vui lòng nhập tên và số điện thoại khách trước khi tạo combo.',
      });
      return;
    }
    if (!formData.check_in_date || !formData.check_out_date) return;

    setIsLoading(true);
    try {
      const priceA = calculateRoomPrice(
        formData.check_in_date,
        combo.splitDate,
        combo.roomA.room_types?.base_price || combo.roomA.room_type?.base_price || 0
      ).totalRoomPrice;
      const priceB = calculateRoomPrice(
        combo.splitDate,
        formData.check_out_date,
        combo.roomB.room_types?.base_price || combo.roomB.room_type?.base_price || 0
      ).totalRoomPrice;

      const { error } = await bookingsData.createCombo({
        guest_name: formData.guest_name,
        guest_phone: formData.guest_phone,
        check_in_date: formData.check_in_date,
        split_date: combo.splitDate,
        check_out_date: formData.check_out_date,
        room_a_id: combo.roomA.id,
        room_a_price: priceA,
        room_b_id: combo.roomB.id,
        room_b_price: priceB,
        deposit: formData.deposit,
        notes: formData.notes,
        room_locked: true,
      });
      if (error) throw error;
      toast({
        title: 'Đã tạo combo',
        description: `2 booking liên tiếp: Phòng ${combo.roomA.room_number} → Phòng ${combo.roomB.room_number}`,
      });
      navigate('/bookings');
    } catch (error: any) {
      toast({
        variant: 'destructive',
        title: 'Lỗi tạo combo',
        description: error?.message || 'Không thể tạo combo booking',
      });
    } finally {
      setIsLoading(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();

    if (!formData.guest_name || !formData.guest_phone || selectedRooms.length === 0 || !formData.check_in_date || !formData.check_out_date) {
      toast({
        variant: 'destructive',
        title: 'Lỗi',
        description: 'Vui lòng điền đầy đủ thông tin bắt buộc (bao gồm ít nhất 1 phòng)',
      });
      return;
    }

    if (formData.check_out_date < formData.check_in_date) {
      toast({
        variant: 'destructive',
        title: 'Lỗi',
        description: 'Ngày trả phòng không được trước ngày nhận phòng',
      });
      return;
    }

    setIsLoading(true);
    try {
      const validSurcharges = surcharges.filter((s) => s.description && s.amount > 0);
      const validRentals = motorbikeRentals.filter((r) => r.motorbike_id && r.start_date && r.end_date);
      
      // Client-generated UUID để hỗ trợ tạo booking offline (queue chạy đúng thứ tự)
      const bookingId = crypto.randomUUID();
      const primaryRoom = selectedRooms[0];
      const primaryRoomPrice = getRoomPriceForSelection(primaryRoom);

      const { data: bookingData, error: bookingError } = await bookingsData.create({
        id: bookingId,
        guest_name: formData.guest_name,
        guest_phone: formData.guest_phone,
        room_id: primaryRoom.roomId,
        check_in_date: formData.check_in_date,
        check_out_date: formData.check_out_date,
        check_in_time: formData.check_in_time || DEFAULT_CHECK_IN_TIME,
        check_out_time: formData.check_out_time || DEFAULT_CHECK_OUT_TIME,
        room_price: primaryRoomPrice,
        deposit: formData.deposit,
        notes: formData.notes || '',
        room_locked: primaryRoom.isLocked || selectedRooms.some(sr => sr.isLocked),
      });

      if (bookingError) throw bookingError;

      if (bookingId) {
        // Thêm phòng bổ sung nếu có nhiều hơn 1 phòng
        const additionalRoomPromises = selectedRooms.slice(1).map(sr => {
          const roomPrice = getRoomPriceForSelection(sr);
          return bookingsData.addRoom(bookingId, {
            room_id: sr.roomId,
            room_price: roomPrice,
          });
        });

        const results = await Promise.all([
          ...additionalRoomPromises,
          ...validSurcharges.map((s) => bookingsData.addSurcharge(bookingId, { description: s.description, amount: s.amount })),
          ...validRentals.map((r) => {
            const bike = motorbikes.find(m => m.id === r.motorbike_id);
            const pricePerDay = r.useCustomPrice ? r.customPricePerDay : (bike?.price_per_day || 0);
            const rentalTotalAmount = calculateMotorbikePrice(r.start_date, r.end_date, pricePerDay).total;
            
            return bookingsData.addMotorbike(bookingId, {
              motorbike_id: r.motorbike_id,
              start_date: r.start_date,
              end_date: r.end_date,
              price_per_day: pricePerDay,
              deposit: r.deposit,
              total_amount: rentalTotalAmount,
            });
          }),
        ]);
        const failedRelatedItem = results.find((result) => result.error);
        if (failedRelatedItem?.error) throw failedRelatedItem.error;
      }

      toast({
        title: 'Thành công',
        description: 'Đã tạo booking mới',
      });
      navigate('/bookings');
    } catch (error: any) {
      console.error('Error creating booking:', error);
      toast({
        variant: 'destructive',
        title: 'Lỗi',
        description: error?.message || 'Không thể tạo booking',
      });
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex items-center gap-4">
        <Button variant="ghost" size="icon" onClick={() => navigate('/bookings')}>
          <ArrowLeft className="h-5 w-5" />
        </Button>
        <h1 className="text-3xl font-bold">Tạo Booking Mới</h1>
      </div>

      <form onSubmit={handleSubmit}>
        <div className="grid gap-6 md:grid-cols-2">
          {/* Guest Info */}
          <Card>
            <CardHeader>
              <CardTitle>Thông tin khách</CardTitle>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="space-y-2">
                <Label htmlFor="guest_name">Tên khách *</Label>
                <Input
                  id="guest_name"
                  value={formData.guest_name}
                  onChange={(e) => setFormData({ ...formData, guest_name: e.target.value })}
                  placeholder="Nguyễn Văn A"
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="guest_phone">Số điện thoại *</Label>
                <Input
                  id="guest_phone"
                  value={formData.guest_phone}
                  onChange={(e) => setFormData({ ...formData, guest_phone: e.target.value })}
                  placeholder="0901234567"
                />
              </div>
            </CardContent>
          </Card>

          {/* Room & Dates */}
          <Card>
            <CardHeader className="flex flex-row items-center justify-between">
              <CardTitle>Phòng & Thời gian</CardTitle>
              <Button variant="outline" size="sm" asChild>
                <Link to="/calendar">
                  <CalendarDays className="h-4 w-4 mr-1" />
                  Xem lịch phòng
                </Link>
              </Button>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="grid grid-cols-2 gap-4">
                <div className="space-y-2">
                  <Label>Ngày nhận phòng *</Label>
                  <DatePicker
                    id="check_in_date"
                    value={formData.check_in_date}
                    onChange={(value) => {
                      setFormData({ ...formData, check_in_date: value });
                      setSelectedRooms([]); // Reset rooms when dates change
                    }}
                  />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="check_in_time">Giờ nhận</Label>
                  <Input
                    id="check_in_time"
                    type="time"
                    value={formData.check_in_time}
                    onChange={(e) => setFormData({ ...formData, check_in_time: e.target.value })}
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-4">
                <div className="space-y-2">
                  <Label>Ngày trả phòng *</Label>
                  <DatePicker
                    id="check_out_date"
                    value={formData.check_out_date}
                    min={formData.check_in_date ? (() => {
                      const [year, month, day] = formData.check_in_date.split('-').map(Number);
                      const nextDay = new Date(year, month - 1, day + 1);
                      return format(nextDay, 'yyyy-MM-dd');
                    })() : undefined}
                    onChange={(value) => {
                      setFormData({ ...formData, check_out_date: value });
                      setSelectedRooms([]); // Reset rooms when dates change
                    }}
                  />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="check_out_time">Giờ trả</Label>
                  <Input
                    id="check_out_time"
                    type="time"
                    value={formData.check_out_time}
                    onChange={(e) => setFormData({ ...formData, check_out_time: e.target.value })}
                  />
                </div>
              </div>

              {/* Multi-room selection */}
              <div className="space-y-3">
                <div className="flex items-center justify-between">
                  <Label>Chọn phòng * ({selectedRooms.length} phòng)</Label>
                  {formData.check_in_date && formData.check_out_date && !isLoadingBookings && getRoomAvailability.some(r => r.isAvailable) && (
                    <Select
                      value=""
                      onValueChange={(value) => {
                        if (value) addRoomSelection(value);
                      }}
                    >
                      <SelectTrigger className="w-[200px]">
                        <Plus className="h-4 w-4 mr-1" />
                        <span>Thêm phòng</span>
                      </SelectTrigger>
                      <SelectContent>
                        {getRoomAvailability
                          .filter(({ isAvailable }) => isAvailable && bookingsReady)
                          .map(({ room }) => (
                            <SelectItem key={room.id} value={room.id}>
                              Phòng {room.room_number}
                              {getRoomType(room) && ` - ${getRoomType(room)?.name}`}
                            </SelectItem>
                          ))}
                      </SelectContent>
                    </Select>
                  )}
                  {(isLoadingBookings || isCheckingAvailability) && formData.check_in_date && formData.check_out_date && (
                    <span className="text-sm text-muted-foreground">Đang kiểm tra theo giờ...</span>
                  )}
                </div>

                {/* Kết quả kiểm tra realtime theo giờ nhận/trả */}
                {formData.check_in_date && formData.check_out_date && serverAvailableIds && !isCheckingAvailability && (
                  <p className="text-xs text-muted-foreground">
                    Theo giờ {(formData.check_in_time || DEFAULT_CHECK_IN_TIME).slice(0, 5)} →{' '}
                    {(formData.check_out_time || DEFAULT_CHECK_OUT_TIME).slice(0, 5)}:{' '}
                    <span className="font-medium text-foreground">
                      {getRoomAvailability.filter((r) => r.isAvailable).length} phòng trống
                    </span>
                    .
                  </p>
                )}


                {/* Gợi ý phòng phù hợp / tổ hợp 2 phòng */}
                {formData.check_in_date && formData.check_out_date && bookingsReady && !isLoadingBookings && (
                  (strictSingles.length > 0 || roomSuggestions.combos.length > 0) && (
                    <div className="rounded-lg border border-primary/30 bg-primary/5 p-3 space-y-2">
                      <div className="text-sm font-medium flex items-center gap-2">
                        <AlertCircle className="h-4 w-4 text-primary" />
                        Gợi ý phòng phù hợp
                      </div>

                      {strictSingles.length > 0 && (
                        <div className="space-y-1">
                          <div className="text-xs text-muted-foreground">
                            Phòng trống cả kỳ, nhận {formData.check_in_time || DEFAULT_CHECK_IN_TIME} → trả {formData.check_out_time || DEFAULT_CHECK_OUT_TIME} không vướng khách nào:
                          </div>
                          <div className="flex flex-wrap gap-2">
                            {strictSingles.slice(0, 8).map((r) => (
                              <Button
                                key={r.id}
                                type="button"
                                variant="outline"
                                size="sm"
                                onClick={() => addRoomSelection(r.id)}
                              >
                                <Plus className="h-3 w-3 mr-1" />
                                Phòng {r.room_number}
                                {(r.room_types || r.room_type) && (
                                  <span className="text-muted-foreground ml-1">
                                    ({(r.room_types || r.room_type)?.name})
                                  </span>
                                )}
                              </Button>
                            ))}
                          </div>
                        </div>
                      )}

                      {roomSuggestions.combos.length > 0 && (
                        <div className="space-y-1">
                          <div className="text-xs text-muted-foreground">
                            Không có phòng trống cả kỳ. Gợi ý đổi phòng giữa kỳ:
                          </div>
                          <div className="space-y-1">
                            {roomSuggestions.combos.map((c, i) => {
                              const splitDisplay = (() => {
                                const [y, m, d] = c.splitDate.split('-');
                                return `${d}/${m}/${y}`;
                              })();
                              return (
                                <div
                                  key={`${c.roomA.id}-${c.roomB.id}-${c.splitDate}-${i}`}
                                  className="flex flex-wrap items-center justify-between gap-2 rounded border bg-background px-2 py-1.5 text-sm"
                                >
                                  <span>
                                    <Badge variant="secondary">Phòng {c.roomA.room_number}</Badge>
                                    <span className="mx-1 text-muted-foreground">→ đến {splitDisplay} →</span>
                                    <Badge variant="secondary">Phòng {c.roomB.room_number}</Badge>
                                  </span>
                                  <Button
                                    type="button"
                                    size="sm"
                                    variant="default"
                                    disabled={isLoading || !formData.guest_name || !formData.guest_phone}
                                    onClick={() => handleCreateCombo(c)}
                                  >
                                    <Plus className="h-3 w-3 mr-1" />
                                    Tạo combo (2 booking)
                                  </Button>
                                </div>
                              );
                            })}
                          </div>
                          <p className="text-xs text-muted-foreground italic">
                            "Tạo combo" sẽ tự tạo 2 booking liên tiếp cùng khách. Cả 2 booking sẽ được khóa "phòng yêu cầu" để tránh bị đổi phòng nhầm.
                          </p>
                        </div>
                      )}
                    </div>
                  )
                )}

                {/* Gợi ý theo giờ linh hoạt */}
                {formData.check_in_date && formData.check_out_date && bookingsReady && !isLoadingBookings &&
                  allFlexSuggestions.length > 0 && (
                    <div className="rounded-lg border border-amber-500/40 bg-amber-500/5 p-3 space-y-2">
                      <div className="text-sm font-medium flex items-center gap-2">
                        <AlertCircle className="h-4 w-4 text-amber-600" />
                        Giờ linh hoạt (nhận sớm / trả trễ)
                      </div>
                      <div className="text-xs text-muted-foreground">
                        Giờ mong muốn {formData.check_in_time || DEFAULT_CHECK_IN_TIME} → {formData.check_out_time || DEFAULT_CHECK_OUT_TIME}.
                        {(formData.check_in_time || DEFAULT_CHECK_IN_TIME) < '12:00' &&
                          ' Nhận trước 12:00 được coi là nhận sớm — các phòng có khách trả cùng ngày bị chặn khỏi gợi ý chính và liệt kê bên dưới.'}
                        {' '}Chỉ dùng được nếu thỏa thuận giờ với khách liền kề:
                      </div>

                      <div className="space-y-1">
                        {allFlexSuggestions.map((f) => (
                          <div
                            key={f.room.id}
                            className="flex flex-wrap items-center justify-between gap-2 rounded border bg-background px-2 py-1.5 text-sm"
                          >
                            <div className="space-y-0.5">
                              <Badge variant="secondary">Phòng {f.room.room_number}</Badge>
                              {f.reasons.map((r, i) => (
                                <div key={i} className="text-xs text-muted-foreground">• {r}</div>
                              ))}
                            </div>
                            <Button
                              type="button"
                              size="sm"
                              variant="outline"
                              onClick={() => addRoomSelection(f.room.id)}
                            >
                              <Plus className="h-3 w-3 mr-1" />
                              Chọn phòng
                            </Button>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}

                {!formData.check_in_date || !formData.check_out_date ? (

                  <Alert>
                    <AlertCircle className="h-4 w-4" />
                    <AlertDescription>
                      Vui lòng chọn ngày nhận và trả phòng trước
                    </AlertDescription>
                  </Alert>
                ) : selectedRooms.length === 0 ? (
                  <Alert>
                    <AlertCircle className="h-4 w-4" />
                    <AlertDescription>
                      Chưa chọn phòng nào. Nhấn "Thêm phòng" để chọn.
                    </AlertDescription>
                  </Alert>
                ) : (
                  <div className="space-y-3">
                    {selectedRooms.map((sr, index) => {
                      const room = allRooms.find(r => r.id === sr.roomId);
                      if (!room) return null;
                      
                      const basePrice = getRoomType(room)?.base_price || 0;
                      const roomTotal = getRoomPriceForSelection(sr);
                      
                      return (
                        <div key={sr.id} className="border rounded-lg p-4 space-y-3">
                          <div className="flex justify-between items-center">
                            <div className="font-medium">
                              {index === 0 && <Badge variant="secondary" className="mr-2">Phòng chính</Badge>}
                              Phòng {room.room_number}
                              {getRoomType(room) && (
                                <span className="text-muted-foreground ml-2">
                                  ({getRoomType(room)?.name})
                                </span>
                              )}
                            </div>
                            <Button
                              type="button"
                              variant="ghost"
                              size="sm"
                              onClick={() => removeRoomSelection(sr.id)}
                            >
                              <Trash2 className="h-4 w-4 text-destructive" />
                            </Button>
                          </div>

                          <div className="flex items-center justify-between text-sm rounded-md bg-muted/40 px-2 py-1.5">
                            <Label className="text-xs cursor-pointer flex items-center gap-1.5">
                              🔒 Phòng yêu cầu (không cho đổi phòng)
                            </Label>
                            <Switch
                              checked={sr.isLocked}
                              onCheckedChange={(checked) => updateRoomSelection(sr.id, { isLocked: checked })}
                            />
                          </div>


                          <div className="flex items-center justify-between text-sm">
                            <span>Giá mặc định: {formatCurrency(basePrice)}/đêm</span>
                            <div className="flex items-center gap-2">
                              <Label className="text-xs">Giá tùy chọn</Label>
                              <Switch
                                checked={sr.useCustomPrice}
                                onCheckedChange={(checked) => {
                                  updateRoomSelection(sr.id, { 
                                    useCustomPrice: checked,
                                    customPricePerNight: checked ? sr.customPricePerNight : basePrice,
                                    presetId: checked ? sr.presetId : '',
                                  });
                                }}
                              />
                            </div>
                          </div>

                          {sr.useCustomPrice && (
                            <div className="space-y-2">
                              {roomPricePresets.length > 0 && (
                                <Select
                                  value={sr.presetId}
                                  onValueChange={(value) => {
                                    if (value === 'custom') {
                                      updateRoomSelection(sr.id, { presetId: 'custom' });
                                    } else {
                                      const preset = roomPricePresets.find(p => p.id === value);
                                      if (preset) {
                                        updateRoomSelection(sr.id, { 
                                          presetId: value, 
                                          customPricePerNight: preset.price 
                                        });
                                      }
                                    }
                                  }}
                                >
                                  <SelectTrigger>
                                    <SelectValue placeholder="Chọn mức giá..." />
                                  </SelectTrigger>
                                  <SelectContent>
                                    {roomPricePresets.map((preset) => (
                                      <SelectItem key={preset.id} value={preset.id}>
                                        {preset.name} - {formatCurrency(preset.price)}
                                      </SelectItem>
                                    ))}
                                    <SelectItem value="custom">Nhập giá khác...</SelectItem>
                                  </SelectContent>
                                </Select>
                              )}
                              {(sr.presetId === 'custom' || roomPricePresets.length === 0) && (
                                <Input
                                  type="number"
                                  value={sr.customPricePerNight}
                                  onChange={(e) => updateRoomSelection(sr.id, { 
                                    customPricePerNight: Number(e.target.value) 
                                  })}
                                  placeholder="Giá/đêm tùy chọn"
                                />
                              )}
                            </div>
                          )}

                          <div className="text-right text-sm">
                            Thành tiền: <span className="font-medium">{formatCurrency(roomTotal)}</span>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </CardContent>
          </Card>

          {/* Motorbikes */}
          <Card>
            <CardHeader className="flex flex-row items-center justify-between">
              <CardTitle className="flex items-center gap-2">
                <Bike className="h-5 w-5" />
                Thuê xe máy
              </CardTitle>
              <Button type="button" variant="outline" size="sm" onClick={addMotorbikeRental}>
                <Plus className="h-4 w-4 mr-1" />
                Thêm xe
              </Button>
            </CardHeader>
            <CardContent className="space-y-4">
              {motorbikeRentals.length === 0 ? (
                <p className="text-sm text-muted-foreground text-center py-4">
                  Chưa có xe máy nào được thêm
                </p>
              ) : (
                motorbikeRentals.map((rental, index) => {
                  const bike = rental.availableBikes.find(m => m.id === rental.motorbike_id);
                  // Filter out bikes already selected in other rentals
                  const availableBikesForSelect = rental.availableBikes.filter(b => 
                    !motorbikeRentals.some(r => r.id !== rental.id && r.motorbike_id === b.id)
                  );
                  
                  return (
                    <div key={rental.id} className="border rounded-lg p-4 space-y-3">
                      <div className="flex justify-between items-center">
                        <span className="font-medium text-sm">Xe {index + 1}</span>
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          onClick={() => removeMotorbikeRental(rental.id)}
                        >
                          <Trash2 className="h-4 w-4 text-destructive" />
                        </Button>
                      </div>

                      {/* Date pickers first */}
                      <div className="grid grid-cols-2 gap-3">
                        <div className="space-y-2">
                          <Label>Ngày bắt đầu</Label>
                          <DatePicker
                            value={rental.start_date}
                            onChange={(value) => updateMotorbikeRental(rental.id, 'start_date', value)}
                          />
                        </div>
                        <div className="space-y-2">
                          <Label>Ngày kết thúc</Label>
                          <DatePicker
                            value={rental.end_date}
                            onChange={(value) => updateMotorbikeRental(rental.id, 'end_date', value)}
                            min={rental.start_date}
                          />
                        </div>
                      </div>

                      {/* Motorbike select */}
                      <div className="space-y-2">
                        <Label>Chọn xe</Label>
                        {rental.isLoadingBikes ? (
                          <div className="text-sm text-muted-foreground py-2">Đang tải danh sách xe...</div>
                        ) : availableBikesForSelect.length === 0 ? (
                          <div className="text-sm text-orange-600 py-2">
                            Không có xe trống trong khoảng thời gian này
                          </div>
                        ) : (
                          <Select
                            value={rental.motorbike_id}
                            onValueChange={(value) => updateMotorbikeRental(rental.id, 'motorbike_id', value)}
                          >
                            <SelectTrigger>
                              <SelectValue placeholder="Chọn xe máy" />
                            </SelectTrigger>
                            <SelectContent>
                              {availableBikesForSelect.map((b) => (
                                <SelectItem key={b.id} value={b.id}>
                                  {b.name} - {b.license_plate} ({formatCurrency(b.price_per_day)}/ngày)
                                </SelectItem>
                              ))}
                            </SelectContent>
                          </Select>
                        )}
                      </div>


                      {/* Custom price toggle for motorbike */}
                      {bike && (
                        <div className="space-y-2 p-2 rounded bg-muted/30">
                          <div className="flex items-center justify-between">
                            <span className="text-sm">Giá mặc định: {formatCurrency(bike.price_per_day)}/ngày</span>
                            <div className="flex items-center gap-2">
                              <Label className="text-xs">Giá tùy chọn</Label>
                              <Switch
                                checked={rental.useCustomPrice}
                                onCheckedChange={(checked) => {
                                  updateMotorbikeRental(rental.id, 'useCustomPrice', checked);
                                  if (!checked) {
                                    updateMotorbikeRental(rental.id, 'selectedPresetId', '');
                                    updateMotorbikeRental(rental.id, 'customPricePerDay', bike.price_per_day);
                                  }
                                }}
                              />
                            </div>
                          </div>
                          {rental.useCustomPrice && (
                            <div className="space-y-2">
                              {motorbikePricePresets.length > 0 && (
                                <Select
                                  value={rental.selectedPresetId || ''}
                                  onValueChange={(value) => {
                                    updateMotorbikeRental(rental.id, 'selectedPresetId', value);
                                    if (value !== 'custom') {
                                      const preset = motorbikePricePresets.find(p => p.id === value);
                                      if (preset) {
                                        updateMotorbikeRental(rental.id, 'customPricePerDay', preset.price);
                                      }
                                    }
                                  }}
                                >
                                  <SelectTrigger>
                                    <SelectValue placeholder="Chọn mức giá..." />
                                  </SelectTrigger>
                                  <SelectContent>
                                    {motorbikePricePresets.map((preset) => (
                                      <SelectItem key={preset.id} value={preset.id}>
                                        {preset.name} - {formatCurrency(preset.price)}
                                      </SelectItem>
                                    ))}
                                    <SelectItem value="custom">Nhập giá khác...</SelectItem>
                                  </SelectContent>
                                </Select>
                              )}
                              {(rental.selectedPresetId === 'custom' || motorbikePricePresets.length === 0) && (
                                <Input
                                  type="number"
                                  value={rental.customPricePerDay}
                                  onChange={(e) => updateMotorbikeRental(rental.id, 'customPricePerDay', Number(e.target.value))}
                                  placeholder="Giá/ngày tùy chọn"
                                />
                              )}
                              {rental.selectedPresetId && rental.selectedPresetId !== 'custom' && (
                                <p className="text-xs text-muted-foreground">
                                  Giá áp dụng: {formatCurrency(rental.customPricePerDay)}/ngày
                                </p>
                              )}
                            </div>
                          )}
                        </div>
                      )}

                      <div className="space-y-2">
                        <Label>Đặt cọc xe</Label>
                        <Input
                          type="number"
                          value={rental.deposit}
                          onChange={(e) => updateMotorbikeRental(rental.id, 'deposit', Number(e.target.value))}
                        />
                      </div>

                      <div className="text-right text-sm text-muted-foreground">
                        Thành tiền: <span className="font-medium text-foreground">{formatCurrency(getMotorbikeRentalTotal(rental))}</span>
                      </div>
                    </div>
                  );
                })
              )}
            </CardContent>
          </Card>

          {/* Surcharges */}
          <Card>
            <CardHeader className="flex flex-row items-center justify-between">
              <CardTitle>Phụ thu</CardTitle>
              <Button type="button" variant="outline" size="sm" onClick={addSurcharge}>
                <Plus className="h-4 w-4 mr-1" />
                Thêm phụ thu
              </Button>
            </CardHeader>
            <CardContent className="space-y-4">
              {surcharges.length === 0 ? (
                <p className="text-sm text-muted-foreground text-center py-4">
                  Chưa có phụ thu nào
                </p>
              ) : (
                surcharges.map((surcharge, index) => (
                  <div key={index} className="flex gap-3 items-start">
                    <div className="flex-1 space-y-2">
                      <Input
                        placeholder="Mô tả phụ thu"
                        value={surcharge.description}
                        onChange={(e) => updateSurcharge(index, 'description', e.target.value)}
                      />
                    </div>
                    <div className="w-32 space-y-2">
                      <Input
                        type="number"
                        placeholder="Số tiền"
                        value={surcharge.amount}
                        onChange={(e) => updateSurcharge(index, 'amount', Number(e.target.value))}
                      />
                    </div>
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      onClick={() => removeSurcharge(index)}
                    >
                      <Trash2 className="h-4 w-4 text-destructive" />
                    </Button>
                  </div>
                ))
              )}
            </CardContent>
          </Card>

          {/* Payment */}
          <Card>
            <CardHeader>
              <CardTitle>Thanh toán</CardTitle>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="space-y-2">
                <Label htmlFor="deposit">Đặt cọc phòng</Label>
                <Input
                  id="deposit"
                  type="number"
                  value={formData.deposit}
                  onChange={(e) => setFormData({ ...formData, deposit: Number(e.target.value) })}
                />
              </div>

              <div className="rounded-lg bg-muted p-4 space-y-2">
                <div className="flex justify-between text-sm">
                  <span>Tiền phòng ({selectedRooms.length} phòng, {nights} đêm):</span>
                  <span>{formatCurrency(roomPrice)}</span>
                </div>
                {selectedRooms.some(sr => sr.useCustomPrice) && (
                  <div className="text-xs text-orange-600 dark:text-orange-400">
                    Một số phòng dùng giá tùy chọn
                  </div>
                )}
                {totalMotorbikeRentals > 0 && (
                  <div className="flex justify-between text-sm">
                    <span>Tiền thuê xe:</span>
                    <span>{formatCurrency(totalMotorbikeRentals)}</span>
                  </div>
                )}
                {totalSurcharges > 0 && (
                  <div className="flex justify-between text-sm">
                    <span>Phụ thu:</span>
                    <span>{formatCurrency(totalSurcharges)}</span>
                  </div>
                )}
                <div className="border-t pt-2 flex justify-between font-semibold">
                  <span>Tổng cộng:</span>
                  <span>{formatCurrency(totalAmount)}</span>
                </div>
                <div className="flex justify-between text-sm">
                  <span>Đặt cọc phòng:</span>
                  <span>-{formatCurrency(formData.deposit)}</span>
                </div>
                <div className="flex justify-between text-sm text-muted-foreground">
                  <span>Còn lại:</span>
                  <span>{formatCurrency(Math.max(totalAmount - formData.deposit, 0))}</span>
                </div>
              </div>
            </CardContent>
          </Card>

          {/* Notes */}
          <Card>
            <CardHeader>
              <CardTitle>Ghi chú</CardTitle>
            </CardHeader>
            <CardContent>
              <Textarea
                placeholder="Ghi chú thêm..."
                value={formData.notes}
                onChange={(e) => setFormData({ ...formData, notes: e.target.value })}
                rows={5}
              />
            </CardContent>
          </Card>
        </div>

        <div className="mt-6 flex justify-end gap-4">
          <Button type="button" variant="outline" onClick={() => navigate('/bookings')}>
            Hủy
          </Button>
          <Button type="submit" disabled={isLoading}>
            <Save className="h-4 w-4 mr-2" />
            {isLoading ? 'Đang lưu...' : 'Tạo booking'}
          </Button>
        </div>
      </form>
    </div>
  );
}
