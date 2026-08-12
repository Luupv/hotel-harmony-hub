const express = require('express');
const { body, param } = require('express-validator');
const roomTypeController = require('../controllers/roomType.controller');
const { validate } = require('../middleware/validate.middleware');
const { authenticate, requireAdmin } = require('../middleware/auth.middleware');

const router = express.Router();

router.use(authenticate);

// GET /api/room-types
router.get('/', roomTypeController.getAll);

// GET /api/room-types/availability?date=YYYY-MM-DD
router.get('/availability', roomTypeController.getAvailability);

// GET /api/room-types/availability-range?start=YYYY-MM-DD&days=30
router.get('/availability-range', roomTypeController.getAvailabilityRange);


// GET /api/room-types/:id
router.get('/:id', [
  param('id').isUUID().withMessage('ID không hợp lệ'),
  validate
], roomTypeController.getById);

// POST /api/room-types (Admin only)
router.post('/', requireAdmin, [
  body('name').trim().notEmpty().withMessage('Tên loại phòng không được để trống'),
  body('basePrice').isFloat({ min: 0 }).withMessage('Giá phải là số dương'),
  body('description').optional().trim(),
  validate
], roomTypeController.create);

// PUT /api/room-types/:id (Admin only)
router.put('/:id', requireAdmin, [
  param('id').isUUID().withMessage('ID không hợp lệ'),
  body('name').optional().trim().notEmpty().withMessage('Tên loại phòng không được để trống'),
  body('basePrice').optional().isFloat({ min: 0 }).withMessage('Giá phải là số dương'),
  body('description').optional().trim(),
  validate
], roomTypeController.update);

// DELETE /api/room-types/:id (Admin only)
router.delete('/:id', requireAdmin, [
  param('id').isUUID().withMessage('ID không hợp lệ'),
  validate
], roomTypeController.delete);

module.exports = router;
