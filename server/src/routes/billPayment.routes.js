/**
 * ENX Money — Bill Payments & Recharge Routes
 */
const express = require('express');
const BillPaymentController = require('../controllers/billPayment.controller');
const { authenticateToken } = require('../middleware/auth.middleware');
const { apiRateLimiter } = require('../middleware/rateLimiter.middleware');

const router = express.Router();

// Provider webhook callback (verified via rawBody HMAC signature, not user JWT)
router.post('/webhook', apiRateLimiter, BillPaymentController.handleWebhook);

// Catalog & plan discovery endpoints
router.get('/categories', apiRateLimiter, BillPaymentController.getCategories);
router.get('/operators', apiRateLimiter, BillPaymentController.getOperators);
router.get('/billers', apiRateLimiter, BillPaymentController.getOperators);
router.get('/billers/:biller_id/metadata', apiRateLimiter, BillPaymentController.getBillerMetadata);
router.post('/detect-operator', apiRateLimiter, BillPaymentController.detectOperator);
router.get('/recharge/plans', apiRateLimiter, BillPaymentController.getRechargePlans);

// Authenticated customer operations
router.use(authenticateToken, apiRateLimiter);

router.post('/validate', BillPaymentController.validateAccount);
router.post('/customer/validate', BillPaymentController.validateAccount);
router.post('/fetch-bill', BillPaymentController.fetchBill);
router.post('/fetch', BillPaymentController.fetchBill);
router.post('/initiate', BillPaymentController.initiate);
router.post('/payment/initiate', BillPaymentController.initiate);
router.post('/payment/verify', BillPaymentController.verifyPayment);
router.post('/payment/sandbox-simulate', BillPaymentController.sandboxSimulatePayment);
router.post('/payment/cancel', BillPaymentController.cancelPayment);

router.get('/saved-billers', BillPaymentController.listSavedBillers);
router.post('/saved-billers', BillPaymentController.saveBiller);
router.delete('/saved-billers/:id', BillPaymentController.deleteSavedBiller);

router.get('/transactions', BillPaymentController.getTransactions);
router.get('/transactions/:transaction_id', BillPaymentController.getTransactionById);
router.get('/transactions/:transaction_id/receipt', BillPaymentController.getReceipt);
router.post('/transactions/:transaction_id/reconcile', BillPaymentController.reconcileTransaction);
router.post('/transactions/:transaction_id/refund', BillPaymentController.refundTransaction);

module.exports = router;
