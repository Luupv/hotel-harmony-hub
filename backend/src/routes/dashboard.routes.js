const express = require('express');
const dashboardController = require('../controllers/dashboard.controller');
const { authenticate } = require('../middleware/auth.middleware');

const router = express.Router();

router.use(authenticate);

// GET /api/dashboard/stats
router.get('/stats', dashboardController.getStats);

// GET /api/dashboard/today
router.get('/today', dashboardController.getTodayActivity);

// GET /api/dashboard/calendar?month=YYYY-MM
router.get('/calendar', dashboardController.getCalendarData);

// GET /api/dashboard/motorbike-demand
router.get('/motorbike-demand', dashboardController.getMotorbikeDemand);

module.exports = router;
