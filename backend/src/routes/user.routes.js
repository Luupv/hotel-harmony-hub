const express = require('express');
const { body, param } = require('express-validator');
const userController = require('../controllers/user.controller');
const { validate } = require('../middleware/validate.middleware');
const { authenticate, requireAdmin } = require('../middleware/auth.middleware');

const router = express.Router();

// All routes require authentication
router.use(authenticate);

// GET /api/users - List all users (Admin only)
router.get('/', requireAdmin, userController.getAllUsers);

// POST /api/users - Create new user (Admin only)
router.post('/', requireAdmin, [
  body('username').trim().notEmpty().withMessage('Tên đăng nhập không được để trống')
    .isLength({ min: 3, max: 50 }).withMessage('Tên đăng nhập phải từ 3-50 ký tự'),
  body('password').isLength({ min: 6 }).withMessage('Mật khẩu phải ít nhất 6 ký tự'),
  body('fullName').trim().notEmpty().withMessage('Họ tên không được để trống'),
  body('role').isIn(['admin', 'staff', 'viewer', 'collaborator', 'housekeeping', 'roomtype_viewer']).withMessage('Role phải là admin, staff, viewer, collaborator , housekeeping hoặc roomtype_viewer'),
  validate
], userController.createUser);

// PUT /api/users/:id - Update user (Admin only)
router.put('/:id', requireAdmin, [
  param('id').isUUID().withMessage('ID không hợp lệ'),
  body('fullName').optional().trim().notEmpty().withMessage('Họ tên không được để trống'),
  body('isActive').optional().isBoolean().withMessage('isActive phải là boolean'),
  body('role').optional().isIn(['admin', 'staff', 'viewer', 'collaborator', 'housekeeping', 'roomtype_viewer']).withMessage('Role phải là admin, staff, viewer, collaborator , housekeeping hoặc roomtype_viewer'),
  validate
], userController.updateUser);

// DELETE /api/users/:id - Delete user (Admin only)
router.delete('/:id', requireAdmin, [
  param('id').isUUID().withMessage('ID không hợp lệ'),
  validate
], userController.deleteUser);

// POST /api/users/:id/reset-password - Reset password (Admin only)
router.post('/:id/reset-password', requireAdmin, [
  param('id').isUUID().withMessage('ID không hợp lệ'),
  body('newPassword').isLength({ min: 6 }).withMessage('Mật khẩu mới phải ít nhất 6 ký tự'),
  validate
], userController.resetPassword);

module.exports = router;
