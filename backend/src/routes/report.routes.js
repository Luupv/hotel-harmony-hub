const express = require('express');
const reportController = require('../controllers/report.controller');
const { authenticate, requireAdmin } = require('../middleware/auth.middleware');

const router = express.Router();

router.use(authenticate);
router.use(requireAdmin);

// GET /api/reports/revenue?period=week|month|year
router.get('/revenue', reportController.getRevenueReport);
router.get('/revenue-details', reportController.getRevenueDetails);

module.exports = router;
