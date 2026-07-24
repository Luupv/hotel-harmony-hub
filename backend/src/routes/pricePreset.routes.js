const express = require('express');
const { body, param, query } = require('express-validator');
const pricePresetController = require('../controllers/pricePreset.controller');
const { validate } = require('../middleware/validate.middleware');
const { authenticate, requireAdmin } = require('../middleware/auth.middleware');

const router = express.Router();

router.use(authenticate);

// GET /api/price-presets
router.get('/', [
  query('type').optional().isIn(['room', 'motorbike']).withMessage('Type phải là room hoặc motorbike'),
  validate
], pricePresetController.getAll);

// GET /api/price-presets/:id
router.get('/:id', [
  param('id').isUUID().withMessage('ID không hợp lệ'),
  validate
], pricePresetController.getById);

// POST /api/price-presets (Admin only)
router.post('/', requireAdmin, [
  body('name').trim().notEmpty().withMessage('Tên mức giá không được để trống'),
  body('type').isIn(['room', 'motorbike']).withMessage('Type phải là room hoặc motorbike'),
  body('price').isFloat({ min: 0 }).withMessage('Giá phải là số dương'),
  body('is_default').optional().isBoolean(),
  body('sort_order').optional().isInt({ min: 0 }),
  validate
], pricePresetController.create);

// PUT /api/price-presets/:id (Admin only)
router.put('/:id', requireAdmin, [
  param('id').isUUID().withMessage('ID không hợp lệ'),
  body('name').optional().trim().notEmpty().withMessage('Tên mức giá không được để trống'),
  body('price').optional().isFloat({ min: 0 }).withMessage('Giá phải là số dương'),
  body('is_default').optional().isBoolean(),
  body('sort_order').optional().isInt({ min: 0 }),
  validate
], pricePresetController.update);

// DELETE /api/price-presets/:id (Admin only)
router.delete('/:id', requireAdmin, [
  param('id').isUUID().withMessage('ID không hợp lệ'),
  validate
], pricePresetController.delete);

module.exports = router;
