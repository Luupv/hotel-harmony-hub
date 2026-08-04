/**
 * Database client abstraction - SELF-HOST ONLY
 * All calls go to the self-hosted Express.js/MySQL backend.
 */
import { roomsApi, roomTypesApi, bookingsApi, motorbikesApi, usersApi, dashboardApi, pricePresetsApi } from './db';
import { formatLocalDateString } from './pricing';

export { isSelfHosted, isSelfHostConfigured } from './db';

// Types
export interface QueryResult<T> {
  data: T | null;
  error: Error | null;
}

// ============ Rooms ============
export const rooms = {
  async getAll(): Promise<QueryResult<any[]>> {
    const { data, error } = await roomsApi.getAll();
    const mapped = (data || []).map((r: any) => ({
      ...r,
      room_types: r.room_type_name ? { name: r.room_type_name, base_price: r.base_price } : null,
    }));
    return { data: mapped, error };
  },

  async getAvailable(checkIn: string, checkOut: string, checkInTime = '14:00', checkOutTime = '12:00', mode: 'strict' | 'exact' = 'strict'): Promise<QueryResult<any[]>> {
    const { data, error } = await roomsApi.getAvailable(checkIn, checkOut, checkInTime, checkOutTime, mode);

    // Map room_type info same as getAll for consistency
    const mapped = (data || []).map((r: any) => ({
      ...r,
      room_types: r.room_type_name ? { name: r.room_type_name, base_price: r.base_price } : null,
    }));
    return { data: mapped, error };
  },

  async create(data: any): Promise<QueryResult<any>> {
    return roomsApi.create(data);
  },

  async update(id: string, data: any): Promise<QueryResult<any>> {
    return roomsApi.update(id, data);
  },

  async delete(id: string): Promise<QueryResult<void>> {
    return roomsApi.delete(id);
  },
};

// ============ Room Types ============
export const roomTypes = {
  async getAll(): Promise<QueryResult<any[]>> {
    return roomTypesApi.getAll();
  },

  async create(data: any): Promise<QueryResult<any>> {
    return roomTypesApi.create(data);
  },

  async update(id: string, data: any): Promise<QueryResult<any>> {
    return roomTypesApi.update(id, data);
  },

  async delete(id: string): Promise<QueryResult<void>> {
    return roomTypesApi.delete(id);
  },
};

// ============ Bookings ============
export const bookings = {
  async getAll(filters?: { status?: string }): Promise<QueryResult<any[]>> {
    const { data, error } = await bookingsApi.getAll(filters);
    const mapped = (data || []).map((b: any) => ({
      ...b,
      rooms: b.room_number ? { room_number: b.room_number } : null,
    }));
    return { data: mapped, error };
  },

  async getById(id: string): Promise<QueryResult<any>> {
    const { data, error } = await bookingsApi.getById(id);
    if (data) {
      return {
        data: {
          ...data,
          room: data.room_number ? { room_number: data.room_number, room_type: { name: data.room_type_name, base_price: data.base_price } } : null,
        },
        error,
      };
    }
    return { data, error };
  },

  async create(data: any): Promise<QueryResult<any>> {
    const mapped: any = {
      roomId: data.room_id,
      guestName: data.guest_name,
      guestPhone: data.guest_phone,
      checkInDate: data.check_in_date,
      checkOutDate: data.check_out_date,
      checkInTime: data.check_in_time,
      checkOutTime: data.check_out_time,
      roomPrice: data.room_price,
      deposit: data.deposit,
      notes: data.notes,
    };
    if (data.id) mapped.id = data.id;
    if (data.room_locked !== undefined) mapped.roomLocked = !!data.room_locked;
    if (data.linked_booking_id) mapped.linkedBookingId = data.linked_booking_id;
    return bookingsApi.create(mapped);
  },

  async createCombo(data: {
    guest_name: string;
    guest_phone: string;
    check_in_date: string;
    split_date: string;
    check_out_date: string;
    room_a_id: string;
    room_a_price: number;
    room_b_id: string;
    room_b_price: number;
    deposit?: number;
    notes?: string;
    room_locked?: boolean;
  }): Promise<QueryResult<any>> {
    return bookingsApi.createCombo({
      guestName: data.guest_name,
      guestPhone: data.guest_phone,
      checkInDate: data.check_in_date,
      splitDate: data.split_date,
      checkOutDate: data.check_out_date,
      roomAId: data.room_a_id,
      roomAPrice: data.room_a_price,
      roomBId: data.room_b_id,
      roomBPrice: data.room_b_price,
      deposit: data.deposit || 0,
      notes: data.notes || '',
      roomLocked: data.room_locked !== false, // default true
    });
  },

  async update(id: string, data: any): Promise<QueryResult<any>> {
    const mapped: any = {};
    if (data.room_id !== undefined) mapped.roomId = data.room_id;
    if (data.guest_name !== undefined) mapped.guestName = data.guest_name;
    if (data.guest_phone !== undefined) mapped.guestPhone = data.guest_phone;
    if (data.check_in_date !== undefined) mapped.checkInDate = data.check_in_date;
    if (data.check_out_date !== undefined) mapped.checkOutDate = data.check_out_date;
    if (data.check_in_time !== undefined) mapped.checkInTime = data.check_in_time;
    if (data.check_out_time !== undefined) mapped.checkOutTime = data.check_out_time;
    if (data.checkInTime !== undefined) mapped.checkInTime = data.checkInTime;
    if (data.checkOutTime !== undefined) mapped.checkOutTime = data.checkOutTime;

    if (data.room_price !== undefined) mapped.roomPrice = data.room_price;
    if (data.deposit !== undefined) mapped.deposit = data.deposit;
    if (data.status !== undefined) mapped.status = data.status;
    if (data.notes !== undefined) mapped.notes = data.notes;
    if (data.room_locked !== undefined) mapped.roomLocked = !!data.room_locked;
    return bookingsApi.update(id, mapped);
  },


  async updateStatus(id: string, status: string): Promise<QueryResult<any>> {
    if (status === 'checked_in') return bookingsApi.checkIn(id);
    if (status === 'checked_out') return bookingsApi.checkOut(id);
    return bookingsApi.update(id, { status });
  },

  async delete(id: string): Promise<QueryResult<void>> {
    return bookingsApi.delete(id);
  },

  async addSurcharge(bookingId: string, data: { description: string; amount: number }): Promise<QueryResult<any>> {
    return bookingsApi.addSurcharge(bookingId, data);
  },

  async removeSurcharge(bookingId: string, surchargeId: string): Promise<QueryResult<void>> {
    return bookingsApi.removeSurcharge(bookingId, surchargeId);
  },

  async addMotorbike(bookingId: string, data: any): Promise<QueryResult<any>> {
    const mapped = {
      motorbikeId: data.motorbike_id,
      startDate: data.start_date,
      endDate: data.end_date,
      pricePerDay: data.price_per_day,
      deposit: data.deposit || 0,
      totalAmount: data.total_amount,
    };
    return bookingsApi.addMotorbike(bookingId, mapped);
  },

  async removeMotorbike(bookingId: string, rentalId: string): Promise<QueryResult<void>> {
    return bookingsApi.removeMotorbike(bookingId, rentalId);
  },

  // Multi-room
  async getBookingRooms(bookingId: string): Promise<QueryResult<any[]>> {
    return bookingsApi.getBookingRooms(bookingId);
  },

  async addRoom(bookingId: string, data: { room_id: string; room_price: number }): Promise<QueryResult<any>> {
    const mapped = {
      roomId: data.room_id,
      roomPrice: data.room_price,
    };
    return bookingsApi.addRoom(bookingId, mapped);
  },

  async removeRoom(bookingId: string, roomRecordId: string): Promise<QueryResult<void>> {
    return bookingsApi.removeRoom(bookingId, roomRecordId);
  },
};

// ============ Motorbikes ============
export const motorbikes = {
  async getAll(): Promise<QueryResult<any[]>> {
    return motorbikesApi.getAll();
  },

  async getAvailable(startDate: string, endDate: string): Promise<QueryResult<any[]>> {
    return motorbikesApi.getAvailable(startDate, endDate);
  },

  async create(data: any): Promise<QueryResult<any>> {
    return motorbikesApi.create(data);
  },

  async update(id: string, data: any): Promise<QueryResult<any>> {
    return motorbikesApi.update(id, data);
  },

  async delete(id: string): Promise<QueryResult<void>> {
    return motorbikesApi.delete(id);
  },
};

// ============ Staff/Users ============
export const users = {
  async getAll(): Promise<QueryResult<any[]>> {
    return usersApi.getAll();
  },
};

// ============ Dashboard Stats ============
export const dashboard = {
  async getStats(): Promise<QueryResult<any>> {
    return dashboardApi.getStats();
  },

  async getTodayBookings(): Promise<{ checkIns: any[]; checkOuts: any[] }> {
    const { data } = await dashboardApi.getToday();
    return { checkIns: data?.checkIns || [], checkOuts: data?.checkOuts || [] };
  },

  async getRoomAvailability(date: Date): Promise<any[]> {
    const dateStr = formatLocalDateString(date);
    const { data: roomsData } = await roomsApi.getAll();
    const { data: bookingsData } = await bookingsApi.getAll();
    
    const bookedRoomData = new Map<string, { guest: string; checkIn: string; checkOut: string }>();
    (bookingsData || []).forEach((b: any) => {
      if (b.room_id && ['pending', 'checked_in'].includes(b.status)) {
        if (dateStr >= b.check_in_date && dateStr < b.check_out_date) {
          bookedRoomData.set(b.room_id, {
            guest: b.guest_name,
            checkIn: b.check_in_date,
            checkOut: b.check_out_date,
          });
        }
      }
    });
    
    return (roomsData || []).map((room: any) => {
      const bookingData = bookedRoomData.get(room.id);
      return {
        id: room.id,
        room_number: room.room_number,
        room_type_id: room.room_type_id,
        room_type_name: room.room_type_name,
        status: room.status,
        isBooked: !!bookingData,
        bookingGuest: bookingData?.guest,
        checkInDate: bookingData?.checkIn,
        checkOutDate: bookingData?.checkOut,
      };
    });
  },
};

// ============ Price Presets ============
export const pricePresets = {
  async getAll(): Promise<QueryResult<any[]>> {
    return pricePresetsApi.getAll();
  },

  async getByType(type: 'room' | 'motorbike'): Promise<QueryResult<any[]>> {
    return pricePresetsApi.getByType(type);
  },
};

// ============ Realtime (self-host: polling) ============
export function subscribeToChanges(
  _table: string,
  callback: () => void
): { unsubscribe: () => void } {
  const interval = setInterval(callback, 30000);
  return { unsubscribe: () => clearInterval(interval) };
}
