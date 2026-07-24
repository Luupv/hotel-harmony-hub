const express = require('express');
const { authenticate, requireAdmin } = require('../middleware/auth.middleware');
const ctrl = require('../controllers/webhook.controller');

const router = express.Router();

router.get('/settings', authenticate, requireAdmin, ctrl.getWebhookSettings);
router.put('/settings', authenticate, requireAdmin, ctrl.updateWebhookSettings);
router.post('/sync', authenticate, requireAdmin, ctrl.triggerWebhookSync);

module.exports = router;
