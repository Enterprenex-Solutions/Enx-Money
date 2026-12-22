const express = require('express');
const { authenticateToken } = require('../middleware/auth.middleware');

const router = express.Router();

router.use(authenticateToken);

function providerUnavailable(req, res) {
  return res.status(501).json({
    success: false,
    message: 'Bank linking requires verified payment provider integration.',
  });
}

router.post('/initiate-consent', providerUnavailable);
router.post('/complete-consent', providerUnavailable);
router.get('/setu-webview', providerUnavailable);
router.post('/send-otp', providerUnavailable);
router.post('/verify-otp', providerUnavailable);

module.exports = router;
