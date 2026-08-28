const express = require('express');
const { body, param, query: queryValidator } = require('express-validator');
const bookingController = require('../controllers/booking.controller');
const { validate } = require('../middleware/validate.middleware');
const { authenticate, requireAdmin, requireWriteAccess } = require('../middleware/auth.middleware');

const router = express.Router();

router.use(authenticate);

// GET /api/bookings
router.get('/', bookingController.getAll);

// GET /api/bookings/:id
router.get('/:id', [
  param('id').isUUID().withMessage('ID không hợp lệ'),
  validate
], bookingController.getById);

// POST /api/bookings
router.post('/', requireWriteAccess, [
  body('roomId').optional({ nullable: true }).isUUID().withMessage('ID phòng không hợp lệ'),
  body('guestName').trim().notEmpty().withMessage('Tên khách không được để trống'),
  body('guestPhone').trim().notEmpty().withMessage('Số điện thoại không được để trống'),
  body('checkInDate').isDate().withMessage('Ngày check-in không hợp lệ'),
  body('checkOutDate').isDate().withMessage('Ngày check-out không hợp lệ'),
  body('checkInTime').optional({ nullable: true }).matches(/^([01]\d|2[0-3]):[0-5]\d(:[0-5]\d)?$/).withMessage('Giờ nhận phòng không hợp lệ'),
  body('checkOutTime').optional({ nullable: true }).matches(/^([01]\d|2[0-3]):[0-5]\d(:[0-5]\d)?$/).withMessage('Giờ trả phòng không hợp lệ'),
  body('roomPrice').optional().isFloat({ min: 0 }).withMessage('Giá phòng phải là số dương'),
  body('deposit').optional().isFloat({ min: 0 }).withMessage('Tiền cọc phải là số dương'),
  body('notes').optional().trim(),
  validate
], bookingController.create);

// POST /api/bookings/combo — tạo 2 booking đổi phòng giữa kỳ
router.post('/combo', requireWriteAccess, [
  body('guestName').trim().notEmpty(),
  body('guestPhone').trim().notEmpty(),
  body('checkInDate').isDate(),
  body('splitDate').isDate(),
  body('checkOutDate').isDate(),
  body('roomAId').isUUID(),
  body('roomBId').isUUID(),
  validate
], bookingController.createCombo);

// PUT /api/bookings/:id
router.put('/:id', requireWriteAccess, [
  param('id').isUUID().withMessage('ID không hợp lệ'),
  body('roomId').optional({ nullable: true }).isUUID().withMessage('ID phòng không hợp lệ'),
  body('guestName').optional().trim().notEmpty().withMessage('Tên khách không được để trống'),
  body('guestPhone').optional().trim().notEmpty().withMessage('Số điện thoại không được để trống'),
  body('checkInDate').optional().isDate().withMessage('Ngày check-in không hợp lệ'),
  body('checkOutDate').optional().isDate().withMessage('Ngày check-out không hợp lệ'),
  body('checkInTime').optional({ nullable: true }).matches(/^([01]\d|2[0-3]):[0-5]\d(:[0-5]\d)?$/).withMessage('Giờ nhận phòng không hợp lệ'),
  body('checkOutTime').optional({ nullable: true }).matches(/^([01]\d|2[0-3]):[0-5]\d(:[0-5]\d)?$/).withMessage('Giờ trả phòng không hợp lệ'),

  body('roomPrice').optional().isFloat({ min: 0 }).withMessage('Giá phòng phải là số dương'),
  body('deposit').optional().isFloat({ min: 0 }).withMessage('Tiền cọc phải là số dương'),
  body('status').optional().isIn(['pending', 'checked_in', 'checked_out', 'cancelled']).withMessage('Trạng thái không hợp lệ'),
  body('notes').optional().trim(),
  validate
], bookingController.update);

// DELETE /api/bookings/:id (Admin only)
router.delete('/:id', requireAdmin, [
  param('id').isUUID().withMessage('ID không hợp lệ'),
  validate
], bookingController.delete);

// POST /api/bookings/:id/check-in
router.post('/:id/check-in', requireWriteAccess, [
  param('id').isUUID().withMessage('ID không hợp lệ'),
  validate
], bookingController.checkIn);

// POST /api/bookings/:id/check-out
router.post('/:id/check-out', requireWriteAccess, [
  param('id').isUUID().withMessage('ID không hợp lệ'),
  validate
], bookingController.checkOut);

// POST /api/bookings/:id/early-checkout (atomic)
router.post('/:id/early-checkout', requireWriteAccess, [
  param('id').isUUID().withMessage('ID không hợp lệ'),
  body('newCheckOutDate').isDate().withMessage('Ngày trả phòng không hợp lệ'),
  body('mainRoomPrice').isFloat({ min: 0 }).withMessage('Giá phòng chính phải là số dương'),
  body('additionalRoomPrices').optional().isArray(),
  body('motorbikeTotals').optional().isArray(),
  validate
], bookingController.earlyCheckout);

// === Motorbike rentals ===
// POST /api/bookings/:id/motorbikes
router.post('/:id/motorbikes', requireWriteAccess, [
  param('id').isUUID().withMessage('ID booking không hợp lệ'),
  body('motorbikeId').isUUID().withMessage('ID xe không hợp lệ'),
  body('startDate').isDate().withMessage('Ngày bắt đầu không hợp lệ'),
  body('endDate').isDate().withMessage('Ngày kết thúc không hợp lệ'),
  body('pricePerDay').isFloat({ min: 0 }).withMessage('Giá phải là số dương'),
  body('deposit').optional().isFloat({ min: 0 }).withMessage('Tiền cọc phải là số dương'),
  body('startTime').optional().matches(/^\d{2}:\d{2}(:\d{2})?$/).withMessage('Giờ nhận xe không hợp lệ'),
  body('endTime').optional().matches(/^\d{2}:\d{2}(:\d{2})?$/).withMessage('Giờ trả xe không hợp lệ'),
  validate
], bookingController.addMotorbike);

// PUT /api/bookings/:id/motorbikes/:motorbikeRentalId (sửa ngày/giờ/giá thuê xe)
router.put('/:id/motorbikes/:motorbikeRentalId', requireWriteAccess, [
  param('id').isUUID().withMessage('ID booking không hợp lệ'),
  param('motorbikeRentalId').isUUID().withMessage('ID thuê xe không hợp lệ'),
  body('startDate').optional().isDate().withMessage('Ngày bắt đầu không hợp lệ'),
  body('endDate').optional().isDate().withMessage('Ngày kết thúc không hợp lệ'),
  body('startTime').optional().matches(/^\d{2}:\d{2}(:\d{2})?$/).withMessage('Giờ nhận xe không hợp lệ'),
  body('endTime').optional().matches(/^\d{2}:\d{2}(:\d{2})?$/).withMessage('Giờ trả xe không hợp lệ'),
  body('pricePerDay').optional().isFloat({ min: 0 }).withMessage('Giá phải là số dương'),
  body('totalAmount').optional().isFloat({ min: 0 }).withMessage('Tổng tiền phải là số dương'),
  validate
], bookingController.updateMotorbike);

// DELETE /api/bookings/:id/motorbikes/:motorbikeRentalId
router.delete('/:id/motorbikes/:motorbikeRentalId', requireWriteAccess, [
  param('id').isUUID().withMessage('ID booking không hợp lệ'),
  param('motorbikeRentalId').isUUID().withMessage('ID thuê xe không hợp lệ'),
  validate
], bookingController.removeMotorbike);

// === Surcharges ===
// POST /api/bookings/:id/surcharges
router.post('/:id/surcharges', requireWriteAccess, [
  param('id').isUUID().withMessage('ID booking không hợp lệ'),
  body('description').trim().notEmpty().withMessage('Mô tả không được để trống'),
  body('amount').isFloat({ gt: 0 }).withMessage('Số tiền phải lớn hơn 0'),
  validate
], bookingController.addSurcharge);

// DELETE /api/bookings/:id/surcharges/:surchargeId
router.delete('/:id/surcharges/:surchargeId', requireWriteAccess, [
  param('id').isUUID().withMessage('ID booking không hợp lệ'),
  param('surchargeId').isUUID().withMessage('ID phụ thu không hợp lệ'),
  validate
], bookingController.removeSurcharge);

// === Multi-room ===
// GET /api/bookings/:id/rooms
router.get('/:id/rooms', [
  param('id').isUUID().withMessage('ID booking không hợp lệ'),
  validate
], bookingController.getBookingRooms);

// POST /api/bookings/:id/rooms
router.post('/:id/rooms', requireWriteAccess, [
  param('id').isUUID().withMessage('ID booking không hợp lệ'),
  body('roomId').isUUID().withMessage('ID phòng không hợp lệ'),
  body('roomPrice').optional().isFloat({ min: 0 }).withMessage('Giá phòng phải là số dương'),
  body('checkInDate').optional().isDate().withMessage('Ngày nhận phòng không hợp lệ'),
  body('checkOutDate').optional().isDate().withMessage('Ngày trả phòng không hợp lệ'),
  body('checkInTime').optional().matches(/^\d{2}:\d{2}(:\d{2})?$/).withMessage('Giờ nhận phòng không hợp lệ'),
  body('checkOutTime').optional().matches(/^\d{2}:\d{2}(:\d{2})?$/).withMessage('Giờ trả phòng không hợp lệ'),
  validate
], bookingController.addRoom);

// DELETE /api/bookings/:id/rooms/:roomId
router.delete('/:id/rooms/:roomId', requireWriteAccess, [
  param('id').isUUID().withMessage('ID booking không hợp lệ'),
  param('roomId').isUUID().withMessage('ID phòng không hợp lệ'),
  validate
], bookingController.removeRoom);

// PUT /api/bookings/:id/rooms/:roomId (Update room price - for early checkout)
router.put('/:id/rooms/:roomId', requireWriteAccess, [
  param('id').isUUID().withMessage('ID booking không hợp lệ'),
  param('roomId').isUUID().withMessage('ID phòng không hợp lệ'),
  body('roomPrice').optional().isFloat({ min: 0 }).withMessage('Giá phòng phải là số dương'),
  body('checkInDate').optional().isDate().withMessage('Ngày nhận phòng không hợp lệ'),
  body('checkOutDate').optional().isDate().withMessage('Ngày trả phòng không hợp lệ'),
  body('checkInTime').optional().matches(/^\d{2}:\d{2}(:\d{2})?$/).withMessage('Giờ nhận phòng không hợp lệ'),
  body('checkOutTime').optional().matches(/^\d{2}:\d{2}(:\d{2})?$/).withMessage('Giờ trả phòng không hợp lệ'),
  validate
], bookingController.updateRoomPrice);

// === Guest Information ===
// PUT /api/bookings/:id/guest-phone (Admin only)
router.put('/:id/guest-phone', requireAdmin, [
  param('id').isUUID().withMessage('ID booking không hợp lệ'),
  body('guestPhone').trim().notEmpty().withMessage('Số điện thoại không được để trống'),
  validate
], bookingController.updateGuestPhone);

module.exports = router;
