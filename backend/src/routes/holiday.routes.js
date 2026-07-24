const express = require('express');
const { body, param } = require('express-validator');
const holidayController = require('../controllers/holiday.controller');
const { validate } = require('../middleware/validate.middleware');
const { authenticate, requireAdmin } = require('../middleware/auth.middleware');

const router = express.Router();

router.use(authenticate);

// === Room Holidays ===
// GET /api/holidays/rooms
router.get('/rooms', holidayController.getRoomHolidays);

// POST /api/holidays/rooms (Admin only)
router.post('/rooms', requireAdmin, [
  body('name').trim().notEmpty().withMessage('Tên ngày lễ không được để trống'),
  body('startDate').isDate().withMessage('Ngày bắt đầu không hợp lệ'),
  body('endDate').isDate().withMessage('Ngày kết thúc không hợp lệ'),
  body('roomPriceMultiplier').optional().isFloat({ min: 1 }).withMessage('Hệ số giá phải >= 1'),
  validate
], holidayController.createRoomHoliday);

// PUT /api/holidays/rooms/:id (Admin only)
router.put('/rooms/:id', requireAdmin, [
  param('id').isUUID().withMessage('ID không hợp lệ'),
  body('name').optional().trim().notEmpty().withMessage('Tên ngày lễ không được để trống'),
  body('startDate').optional().isDate().withMessage('Ngày bắt đầu không hợp lệ'),
  body('endDate').optional().isDate().withMessage('Ngày kết thúc không hợp lệ'),
  body('roomPriceMultiplier').optional().isFloat({ min: 1 }).withMessage('Hệ số giá phải >= 1'),
  validate
], holidayController.updateRoomHoliday);

// DELETE /api/holidays/rooms/:id (Admin only)
router.delete('/rooms/:id', requireAdmin, [
  param('id').isUUID().withMessage('ID không hợp lệ'),
  validate
], holidayController.deleteRoomHoliday);

// === Motorbike Holidays ===
// GET /api/holidays/motorbikes
router.get('/motorbikes', holidayController.getMotorbikeHolidays);

// POST /api/holidays/motorbikes (Admin only)
router.post('/motorbikes', requireAdmin, [
  body('name').trim().notEmpty().withMessage('Tên ngày lễ không được để trống'),
  body('startDate').isDate().withMessage('Ngày bắt đầu không hợp lệ'),
  body('endDate').isDate().withMessage('Ngày kết thúc không hợp lệ'),
  validate
], holidayController.createMotorbikeHoliday);

// PUT /api/holidays/motorbikes/:id (Admin only)
router.put('/motorbikes/:id', requireAdmin, [
  param('id').isUUID().withMessage('ID không hợp lệ'),
  body('name').optional().trim().notEmpty().withMessage('Tên ngày lễ không được để trống'),
  body('startDate').optional().isDate().withMessage('Ngày bắt đầu không hợp lệ'),
  body('endDate').optional().isDate().withMessage('Ngày kết thúc không hợp lệ'),
  validate
], holidayController.updateMotorbikeHoliday);

// DELETE /api/holidays/motorbikes/:id (Admin only)
router.delete('/motorbikes/:id', requireAdmin, [
  param('id').isUUID().withMessage('ID không hợp lệ'),
  validate
], holidayController.deleteMotorbikeHoliday);

module.exports = router;
