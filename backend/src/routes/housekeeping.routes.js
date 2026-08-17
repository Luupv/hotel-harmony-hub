const express = require('express');
const { param, body } = require('express-validator');
const ctrl = require('../controllers/housekeeping.controller');
const { validate } = require('../middleware/validate.middleware');
const { authenticate, requireAdmin } = require('../middleware/auth.middleware');

const router = express.Router();

router.use(authenticate);

// Ai được thao tác buồng phòng: admin, staff, housekeeping
function requireHousekeepingAccess(req, res, next) {
  const role = req.user?.role;
  if (!['admin', 'staff', 'housekeeping'].includes(role)) {
    return res.status(403).json({ error: 'Bạn không có quyền cập nhật tình trạng phòng' });
  }
  next();
}

router.get('/', ctrl.getRoomStatus);
router.get('/upcoming', ctrl.getUpcoming);

// Giá dịch vụ dọn phòng + báo cáo (chỉ admin)
router.get('/rates', requireAdmin, ctrl.getRates);
router.put('/rates/:roomTypeId', requireAdmin, [
  param('roomTypeId').isUUID().withMessage('ID loại phòng không hợp lệ'),
  body('price').isFloat({ min: 0 }).withMessage('Giá phải là số dương'),
  body('kind').optional().isIn(['single', 'double']).withMessage('Loại phòng không hợp lệ'),
  validate
], ctrl.updateRate);
router.get('/report', requireAdmin, ctrl.getRateReport);
router.get('/history', requireAdmin, ctrl.getHistory);




router.post('/assignments', requireHousekeepingAccess, [
  body('roomId').isUUID().withMessage('ID phòng không hợp lệ'),
  body('date').matches(/^\d{4}-\d{2}-\d{2}$/).withMessage('Ngày không hợp lệ'),
  body('bookingId').optional({ nullable: true }).isString(),
  validate
], ctrl.claimAssignment);

router.delete('/assignments', requireHousekeepingAccess, ctrl.releaseAssignment);

router.post('/rooms/:roomId/clean', requireHousekeepingAccess, [
  param('roomId').isUUID().withMessage('ID phòng không hợp lệ'),
  body('note').optional({ nullable: true }).trim(),
  validate
], ctrl.markClean);

router.post('/rooms/:roomId/dirty', requireHousekeepingAccess, [
  param('roomId').isUUID().withMessage('ID phòng không hợp lệ'),
  body('note').optional({ nullable: true }).trim(),
  validate
], ctrl.markDirty);

module.exports = router;
