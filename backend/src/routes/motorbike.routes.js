const express = require('express');
const { body, param, query: queryValidator } = require('express-validator');
const motorbikeController = require('../controllers/motorbike.controller');
const { validate } = require('../middleware/validate.middleware');
const { authenticate, requireAdmin } = require('../middleware/auth.middleware');

const router = express.Router();

router.use(authenticate);

// GET /api/motorbikes
router.get('/', motorbikeController.getAll);

// GET /api/motorbikes/available?startDate=...&endDate=...
router.get('/available', [
  queryValidator('startDate').isDate().withMessage('Ngày bắt đầu không hợp lệ'),
  queryValidator('endDate').isDate().withMessage('Ngày kết thúc không hợp lệ'),
  validate
], motorbikeController.getAvailable);

// GET /api/motorbikes/check-conflicts?motorbikeId=...&startDate=...&endDate=...&excludeBookingId=...
router.get('/check-conflicts', [
  queryValidator('motorbikeId').isUUID().withMessage('ID xe máy không hợp lệ'),
  queryValidator('startDate').isDate().withMessage('Ngày bắt đầu không hợp lệ'),
  queryValidator('endDate').isDate().withMessage('Ngày kết thúc không hợp lệ'),
  queryValidator('excludeBookingId').optional().isUUID().withMessage('ID booking không hợp lệ'),
  validate
], motorbikeController.checkConflicts);

router.get('/:id', [
  param('id').isUUID().withMessage('ID không hợp lệ'),
  validate
], motorbikeController.getById);

// POST /api/motorbikes (Admin only)
router.post('/', requireAdmin, [
  body('name').trim().notEmpty().withMessage('Tên xe không được để trống'),
  body('licensePlate').optional().trim(),
  body('pricePerDay').isFloat({ min: 0 }).withMessage('Giá phải là số dương'),
  body('holidayPricePerDay').optional().isFloat({ min: 0 }).withMessage('Giá lễ phải là số dương'),
  body('status').optional().isIn(['available', 'maintenance']).withMessage('Trạng thái không hợp lệ'),
  body('notes').optional().trim(),
  validate
], motorbikeController.create);

// PUT /api/motorbikes/:id (Admin only)
router.put('/:id', requireAdmin, [
  param('id').isUUID().withMessage('ID không hợp lệ'),
  body('name').optional().trim().notEmpty().withMessage('Tên xe không được để trống'),
  body('licensePlate').optional().trim(),
  body('pricePerDay').optional().isFloat({ min: 0 }).withMessage('Giá phải là số dương'),
  body('holidayPricePerDay').optional().isFloat({ min: 0 }).withMessage('Giá lễ phải là số dương'),
  body('status').optional().isIn(['available', 'maintenance']).withMessage('Trạng thái không hợp lệ'),
  body('notes').optional().trim(),
  validate
], motorbikeController.update);

// DELETE /api/motorbikes/:id (Admin only)
router.delete('/:id', requireAdmin, [
  param('id').isUUID().withMessage('ID không hợp lệ'),
  validate
], motorbikeController.delete);

module.exports = router;
