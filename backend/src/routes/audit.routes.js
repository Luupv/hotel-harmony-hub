const express = require('express');
const auditController = require('../controllers/audit.controller');
const { authenticate, requireAdmin } = require('../middleware/auth.middleware');

const router = express.Router();
router.use(authenticate, requireAdmin);

router.get('/', auditController.list);
router.get('/filters', auditController.filters);

module.exports = router;
