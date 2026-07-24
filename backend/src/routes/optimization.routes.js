const express = require('express');
const optimizationController = require('../controllers/optimization.controller');
const { authenticate, requireAdmin } = require('../middleware/auth.middleware');

const router = express.Router();
router.use(authenticate, requireAdmin);

router.get('/suggestions', optimizationController.getSuggestions);
router.post('/apply', optimizationController.applyMove);

module.exports = router;
