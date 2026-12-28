/**
 * ENX Money — Razorpay Service
 * Handles order creation, payment verification, and refunds.
 * Falls back to simulator mode when RAZORPAY_KEY_ID is not set.
 */
const crypto = require('crypto');

function getKeyId() {
  return (process.env.RAZORPAY_KEY_ID || '').trim();
}

function getKeySecret() {
  return (process.env.RAZORPAY_KEY_SECRET || '').trim();
}

function getWebhookSecret() {
  return (process.env.RAZORPAY_WEBHOOK_SECRET || '').trim();
}

function isSimulator() {
  if (process.env.RAZORPAY_PROVIDER === 'simulator') {
    if (process.env.NODE_ENV === 'production') {
      throw new Error('Simulator prohibited in production');
    }
    return true;
  }
  return false;
}

let Razorpay = null;
try {
  Razorpay = require('razorpay');
} catch (e) {
  console.warn('[Razorpay] razorpay package not installed. Running in simulator mode.');
}

function getRazorpayInstance() {
  if (isSimulator()) return null;

  const keyId = getKeyId();
  const keySecret = getKeySecret();

  if (!Razorpay || !keyId || !keySecret) {
    throw new Error('Razorpay configuration missing');
  }

  return new Razorpay({
    key_id: keyId,
    key_secret: keySecret
  });
}

const KEY_ID = getKeyId();
const IS_SIMULATOR = isSimulator();

const { getSettlementMetadata, SETTLEMENT_CONFIG } = require('../config/settlement.config');

/**
 * Create a Razorpay order for subscription checkout.
 * @param {number} amountInPaise - Amount in smallest currency unit (paise)
 * @param {string} currency
 * @param {string} receiptId - Internal reference
 * @param {object} extraNotes - Additional order notes
 */
async function createOrder(amountInPaise, currency = 'INR', receiptId, extraNotes = {}) {
  const settlementNotes = getSettlementMetadata(extraNotes);
  const rzp = getRazorpayInstance();

  if (!rzp) {
    // Simulator: return a mock Razorpay order
    const orderId = `order_sim_${Date.now()}_${Math.random().toString(36).substring(2, 8)}`;
    console.log(`[Razorpay Simulator] Created order: ${orderId}, amount: ₹${amountInPaise / 100}, settlement: ${SETTLEMENT_CONFIG.BENEFICIARY_NAME} (${SETTLEMENT_CONFIG.BANK_NAME})`);
    return {
      id: orderId,
      entity: 'order',
      amount: amountInPaise,
      currency,
      receipt: receiptId,
      status: 'created',
      attempts: 0,
      notes: settlementNotes,
      settlement_destination: {
        beneficiary_name: SETTLEMENT_CONFIG.BENEFICIARY_NAME,
        bank_name: SETTLEMENT_CONFIG.BANK_NAME,
        account_number: SETTLEMENT_CONFIG.ACCOUNT_NUMBER,
        ifsc_code: SETTLEMENT_CONFIG.IFSC_CODE,
        urn_number: SETTLEMENT_CONFIG.URN_NUMBER,
      },
      created_at: Math.floor(Date.now() / 1000),
      _simulated: true,
    };
  }
  return rzp.orders.create({
    amount: amountInPaise,
    currency,
    receipt: receiptId,
    payment_capture: 1,
    notes: settlementNotes,
  });
}

/**
 * Verify Razorpay payment signature (HMAC-SHA256)
 */
function verifyHmac(body, signature, secret) {
  if (!secret || typeof signature !== 'string' ||
      !/^[a-fA-F0-9]{64}$/.test(signature)) {
    return false;
  }

  const expected = crypto
    .createHmac('sha256', secret)
    .update(body)
    .digest();

  const received = Buffer.from(signature, 'hex');
  return crypto.timingSafeEqual(expected, received);
}

function verifyPaymentSignature(orderId, paymentId, signature) {
  if (!orderId || !paymentId) return false;

  return verifyHmac(
    `${orderId}|${paymentId}`,
    signature,
    getKeySecret()
  );
}

function verifyWebhookSignature(rawBody, signature, webhookSecret) {
  if (!rawBody) return false;

  return verifyHmac(
    rawBody,
    signature,
    webhookSecret || getWebhookSecret()
  );
}

/**
 * Fetch a payment from Razorpay
 */
async function fetchPayment(paymentId) {
  const rzp = getRazorpayInstance();
  if (!rzp) {
    return { id: paymentId, status: 'captured', method: 'upi', _simulated: true };
  }
  return rzp.payments.fetch(paymentId);
}

/**
 * Initiate a refund
 */
async function refundPayment(paymentId, amountInPaise) {
  const rzp = getRazorpayInstance();
  if (!rzp) {
    return {
      id: `rfnd_sim_${Date.now()}`,
      payment_id: paymentId,
      amount: amountInPaise,
      status: 'processed',
      _simulated: true,
    };
  }
  return rzp.payments.refund(paymentId, { amount: amountInPaise });
}

module.exports = {
  createOrder,
  verifyPaymentSignature,
  verifyWebhookSignature,
  fetchPayment,
  refundPayment,
  getKeyId,
  getKeySecret,
  isSimulator,
  getRazorpayInstance,
  IS_SIMULATOR,
  KEY_ID,
  SETTLEMENT_CONFIG,
};
