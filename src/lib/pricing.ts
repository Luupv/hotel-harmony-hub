/**
 * Pricing utilities - Simple calculation without holiday logic
 */
import { addDays, format, parseISO } from 'date-fns';

export interface PriceBreakdown {
  totalRoomPrice: number;
  nights: number;
  pricePerNight: number;
}

/**
 * Format a Date object to YYYY-MM-DD string in LOCAL timezone
 * Avoids UTC conversion issues with toISOString()
 */
export function formatLocalDateString(date: Date): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

/**
 * Get today's date as YYYY-MM-DD string in LOCAL timezone
 */
export function getTodayLocalString(): string {
  return formatLocalDateString(new Date());
}

// Calculate room price based on base price and nights
export function calculateRoomPrice(
  checkInDate: string,
  checkOutDate: string,
  pricePerNight: number
): PriceBreakdown {
  if (!checkInDate || !checkOutDate || !pricePerNight) {
    return { totalRoomPrice: 0, nights: 0, pricePerNight: 0 };
  }

  try {
    const startDate = parseISO(checkInDate);
    const endDate = parseISO(checkOutDate);

    // Validate parsed dates
    if (isNaN(startDate.getTime()) || isNaN(endDate.getTime())) {
      console.error('Invalid date format:', { checkInDate, checkOutDate });
      return { totalRoomPrice: 0, nights: 0, pricePerNight: 0 };
    }

    // Calculate number of nights (minimum 1)
    let nights = 0;
    let currentDate = new Date(startDate);
    let maxIterations = 365;

    while (currentDate < endDate && maxIterations > 0) {
      maxIterations--;
      nights++;
      currentDate = addDays(currentDate, 1);
    }

    // Minimum 1 night
    if (nights === 0) nights = 1;

    const totalRoomPrice = pricePerNight * nights;

    return { totalRoomPrice, nights, pricePerNight };
  } catch (error) {
    console.error('Error calculating room price:', error);
    return { totalRoomPrice: 0, nights: 0, pricePerNight: 0 };
  }
}

// Calculate motorbike rental price
export function calculateMotorbikePrice(
  startDate: string,
  endDate: string,
  pricePerDay: number
): { total: number; days: number } {
  if (!startDate || !endDate || !pricePerDay) {
    return { total: 0, days: 0 };
  }

  try {
    const start = parseISO(startDate);
    const end = parseISO(endDate);

    // Validate parsed dates
    if (isNaN(start.getTime()) || isNaN(end.getTime())) {
      console.error('Invalid date format:', { startDate, endDate });
      return { total: pricePerDay || 0, days: 1 };
    }

    let days = 0;
    let currentDate = new Date(start);
    let maxIterations = 365;

    while (currentDate < end && maxIterations > 0) {
      maxIterations--;
      days++;
      currentDate = addDays(currentDate, 1);
    }

    // Minimum 1 day
    if (days === 0) days = 1;

    const total = pricePerDay * days;

    return { total, days };
  } catch (error) {
    console.error('Error calculating motorbike price:', error);
    return { total: pricePerDay || 0, days: 1 };
  }
}
