const express = require('express');
const { body, param, query: queryValidator } = require('express-validator');
const roomController = require('../controllers/room.controller');
const { validate } = require('../middleware/validate.middleware');
const { authenticate, requireAdmin } = require('../middleware/auth.middleware');

const router = express.Router();

router.use(authenticate);

// GET /api/rooms
router.get('/', roomController.getAll);

// GET /api/rooms/available?checkIn=...&checkOut=...
router.get('/available', [
  queryValidator('checkIn').isDate().withMessage('Ngày check-in không hợp lệ'),
  queryValidator('checkOut').isDate().withMessage('Ngày check-out không hợp lệ'),
  queryValidator('checkInTime').optional().matches(/^([01]\d|2[0-3]):[0-5]\d(?::[0-5]\d)?$/).withMessage('Giờ check-in không hợp lệ'),
  queryValidator('checkOutTime').optional().matches(/^([01]\d|2[0-3]):[0-5]\d(?::[0-5]\d)?$/).withMessage('Giờ check-out không hợp lệ'),
  queryValidator('mode').optional().isIn(['strict', 'exact']).withMessage('Chế độ không hợp lệ'),
  validate
], roomController.getAvailable);

// GET /api/rooms/check-conflicts?roomId=...&checkIn=...&checkOut=...&excludeBookingId=...
router.get('/check-conflicts', [
  queryValidator('roomId').isUUID().withMessage('ID phòng không hợp lệ'),
  queryValidator('checkIn').isDate().withMessage('Ngày check-in không hợp lệ'),
  queryValidator('checkOut').isDate().withMessage('Ngày check-out không hợp lệ'),
  queryValidator('checkInTime').optional().matches(/^([01]\d|2[0-3]):[0-5]\d(?::[0-5]\d)?$/).withMessage('Giờ check-in không hợp lệ'),
  queryValidator('checkOutTime').optional().matches(/^([01]\d|2[0-3]):[0-5]\d(?::[0-5]\d)?$/).withMessage('Giờ check-out không hợp lệ'),
  queryValidator('excludeBookingId').optional().isUUID().withMessage('ID booking không hợp lệ'),
  validate
], roomController.checkConflicts);

router.get('/:id', [
  param('id').isUUID().withMessage('ID không hợp lệ'),
  validate
], roomController.getById);

// POST /api/rooms (Admin only)
router.post('/', requireAdmin, [
  body('roomNumber').trim().notEmpty().withMessage('Số phòng không được để trống'),
  body('roomTypeId').optional().isUUID().withMessage('ID loại phòng không hợp lệ'),
  body('status').optional().isIn(['available', 'maintenance']).withMessage('Trạng thái không hợp lệ'),
  body('notes').optional().trim(),
  validate
], roomController.create);

// PUT /api/rooms/:id (Admin only)
router.put('/:id', requireAdmin, [
  param('id').isUUID().withMessage('ID không hợp lệ'),
  body('roomNumber').optional().trim().notEmpty().withMessage('Số phòng không được để trống'),
  body('roomTypeId').optional({ nullable: true }).isUUID().withMessage('ID loại phòng không hợp lệ'),
  body('status').optional().isIn(['available', 'maintenance']).withMessage('Trạng thái không hợp lệ'),
  body('notes').optional().trim(),
  validate
], roomController.update);

// DELETE /api/rooms/:id (Admin only)
router.delete('/:id', requireAdmin, [
  param('id').isUUID().withMessage('ID không hợp lệ'),
  validate
], roomController.delete);

module.exports = router;
