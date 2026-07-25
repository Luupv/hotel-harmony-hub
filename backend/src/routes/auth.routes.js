const express = require('express');
const { body } = require('express-validator');
const authController = require('../controllers/auth.controller');
const { validate } = require('../middleware/validate.middleware');
const { authenticate } = require('../middleware/auth.middleware');
const { rateLimit } = require('../middleware/rateLimit.middleware');

const router = express.Router();

// Chống brute force: tối đa 8 lần thử/phút cho mỗi IP+username.
const loginLimiter = rateLimit({
  windowMs: 60_000,
  max: 8,
  keyGenerator: (req) => `login:${req.ip}:${(req.body && req.body.username) || ''}`.toLowerCase(),
  message: 'Bạn thử đăng nhập quá nhiều lần. Vui lòng đợi 1 phút rồi thử lại.',
});

// POST /api/auth/login
router.post('/login', loginLimiter, [
  body('username').trim().notEmpty().withMessage('Tên đăng nhập không được để trống'),
  body('password').notEmpty().withMessage('Mật khẩu không được để trống'),
  validate
], authController.login);

// POST /api/auth/setup-admin (Bootstrap first admin)
router.post('/setup-admin', [
  body('username').trim().notEmpty().withMessage('Tên đăng nhập không được để trống')
    .isLength({ min: 3, max: 50 }).withMessage('Tên đăng nhập phải từ 3-50 ký tự'),
  body('password').isLength({ min: 6 }).withMessage('Mật khẩu phải ít nhất 6 ký tự'),
  body('fullName').trim().notEmpty().withMessage('Họ tên không được để trống'),
  validate
], authController.setupAdmin);

// GET /api/auth/me (Get current user)
router.get('/me', authenticate, authController.getCurrentUser);

// POST /api/auth/change-password
router.post('/change-password', authenticate, [
  body('currentPassword').notEmpty().withMessage('Mật khẩu hiện tại không được để trống'),
  body('newPassword').isLength({ min: 6 }).withMessage('Mật khẩu mới phải ít nhất 6 ký tự'),
  validate
], authController.changePassword);

module.exports = router;
