const express = require('express');
const { body, param, query: queryValidator } = require('express-validator');
const icalController = require('../controllers/ical.controller');
const { validate } = require('../middleware/validate.middleware');
const { authenticate, requireAdmin, requireWriteAccess } = require('../middleware/auth.middleware');

const router = express.Router();

// PUBLIC: iCal export feed (no auth - OTAs need to access this)
// Chấp nhận cả /export/:roomId và /export/:roomId.ics (một số OTA yêu cầu đuôi .ics)
router.get('/export/:roomId', [
  (req, res, next) => {
    if (typeof req.params.roomId === 'string' && req.params.roomId.toLowerCase().endsWith('.ics')) {
      req.params.roomId = req.params.roomId.slice(0, -4);
    }
    next();
  },
  param('roomId').isUUID().withMessage('ID phòng không hợp lệ'),
  validate
], icalController.exportRoomCalendar);

// Protected routes below
router.use(authenticate);

// GET /api/ical/export-token/:roomId - returns HMAC token needed for /export/:roomId
router.get('/export-token/:roomId', [
  param('roomId').isUUID().withMessage('ID phòng không hợp lệ'),
  validate
], icalController.getExportToken);



// GET /api/ical/sources?roomId=...
router.get('/sources', icalController.getSources);

// POST /api/ical/sources (Admin only)
router.post('/sources', requireAdmin, [
  body('roomId').isUUID().withMessage('ID phòng không hợp lệ'),
  body('sourceName').trim().notEmpty().withMessage('Tên nguồn không được để trống'),
  body('icalUrl').trim().isURL({ protocols: ['http', 'https', 'webcal'], require_protocol: true }).withMessage('URL iCal không hợp lệ'),
  validate
], icalController.createSource);

// PUT /api/ical/sources/:id (Admin only) — dùng để chỉnh link khi OTA đổi URL / link chết
router.put('/sources/:id', requireAdmin, [
  param('id').isUUID().withMessage('ID không hợp lệ'),
  body('sourceName').optional().isString().trim().notEmpty().withMessage('Tên nguồn không hợp lệ'),
  body('icalUrl').optional().isString().trim().isURL({ protocols: ['http', 'https', 'webcal'], require_protocol: true }).withMessage('URL iCal không hợp lệ'),
  validate
], icalController.updateSource);

// DELETE /api/ical/sources/:id (Admin only)
router.delete('/sources/:id', requireAdmin, [
  param('id').isUUID().withMessage('ID không hợp lệ'),
  validate
], icalController.deleteSource);

// POST /api/ical/sync - Sync all sources
router.post('/sync', requireAdmin, icalController.syncAll);

// POST /api/ical/sync/:id - Sync single source
router.post('/sync/:id', requireAdmin, [
  param('id').isUUID().withMessage('ID không hợp lệ'),
  validate
], icalController.syncOne);

// POST /api/ical/preview/:id - kiểm tra link, xem feed trả về những gì (Admin)
router.post('/preview/:id', requireAdmin, [
  param('id').isUUID().withMessage('ID không hợp lệ'),
  validate
], icalController.previewSource);

// GET /api/ical/holiday-locks - xem trước các mốc lễ đang khóa trên OTA
router.get('/holiday-locks', icalController.getHolidayLocks);

// PUT /api/ical/holiday-locks/:key - bật/tắt chặn lễ (Admin)
router.put('/holiday-locks/:key', requireAdmin, icalController.setHolidayLock);

// GET /api/ical/external-bookings?roomId=...
router.get('/external-bookings', icalController.getExternalBookings);


// POST /api/ical/external-bookings/:id/attach - convert OTA block to editable booking
// Bug #2 fix: đây là hành động ghi (INSERT vào bookings) nên phải chặn viewer/collaborator.
router.post('/external-bookings/:id/attach', requireWriteAccess, [
  param('id').isUUID().withMessage('ID không hợp lệ'),
  validate
], icalController.attachBookingToExternal);

// DELETE /api/ical/external-bookings/:id - xóa hẳn block/booking OTA khỏi app
router.delete('/external-bookings/:id', requireWriteAccess, [
  param('id').isUUID().withMessage('ID không hợp lệ'),
  validate
], icalController.deleteExternalBooking);

module.exports = router;
