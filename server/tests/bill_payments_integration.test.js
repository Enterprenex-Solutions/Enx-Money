process.env.NODE_ENV = 'test';
process.env.RAZORPAY_PROVIDER = 'simulator';
process.env.RAZORPAY_KEY_ID = 'rzp_test_sim_bbps';
process.env.RAZORPAY_KEY_SECRET = 'bbps_test_gateway_secret_12345';
process.env.BILL_PAYMENT_PROVIDER = 'mock';
process.env.BBPS_WEBHOOK_SECRET = 'bbps_test_webhook_secret_67890';

const crypto = require('crypto');
const request = require('supertest');
const TokenService = require('../src/services/token.service');
const razorpayService = require('../src/services/razorpay.service');
const BillPaymentModel = require('../src/models/billPayment.model');
const app = require('../src/app');

function signGateway(orderId, paymentId) {
  return crypto
    .createHmac('sha256', process.env.RAZORPAY_KEY_SECRET)
    .update(`${orderId}|${paymentId}`)
    .digest('hex');
}

function signWebhook(payloadObj) {
  const raw = JSON.stringify(payloadObj);
  return crypto
    .createHmac('sha256', process.env.BBPS_WEBHOOK_SECRET)
    .update(raw)
    .digest('hex');
}

describe('ENX Money — Third-Party Bill Payments & Recharge Integration', () => {
  const userToken = 'qa-bill-user-token';
  const otherUserToken = 'qa-bill-other-token';
  const adminToken = 'qa-bill-admin-token';

  beforeEach(() => {
    BillPaymentModel._resetTestStore();
    jest.spyOn(TokenService, 'verifyAccessToken').mockImplementation(async (token) => {
      if (token === userToken) {
        return { sub: 101, email: 'merchant@enxmoney.com', role: 'user' };
      }
      if (token === otherUserToken) {
        return { sub: 202, email: 'other@enxmoney.com', role: 'user' };
      }
      if (token === adminToken) {
        return { sub: 999, email: 'admin@enxmoney.com', role: 'admin' };
      }
      throw new Error('Invalid token');
    });
  });

  afterEach(() => {
    jest.restoreAllMocks();
    process.env.NODE_ENV = 'test';
    process.env.BILL_PAYMENT_PROVIDER = 'mock';
  });

  test('Catalog exposes all 14 categories & telecom operators (Jio, Airtel, Vi, BSNL)', async () => {
    const catRes = await request(app).get('/api/bill-payments/categories');
    expect(catRes.status).toBe(200);
    expect(catRes.body.data.categories).toHaveLength(14);
    expect(catRes.body.data.categories.map((c) => c.id)).toEqual(
      expect.arrayContaining([
        'MOBILE_RECHARGE',
        'DTH',
        'DATA_CARD',
        'ELECTRICITY',
        'LPG_GAS',
        'PIPED_GAS',
        'WATER',
        'BROADBAND',
        'LANDLINE',
        'FASTAG',
        'INSURANCE',
        'LOAN_REPAYMENT',
        'CREDIT_CARD',
        'OTHER_BBPS',
      ])
    );

    const opRes = await request(app).get('/api/bill-payments/operators?category=MOBILE_RECHARGE');
    expect(opRes.status).toBe(200);
    expect(opRes.body.data.operators.map((o) => o.id)).toEqual(['JIO', 'AIRTEL', 'VI', 'BSNL']);
  });

  test('1. Successful mobile recharge (operator detect, plan fetch, Razorpay verify, receipt & masked account)', async () => {
    const detectRes = await request(app)
      .post('/api/bill-payments/detect-operator')
      .send({ mobileNumber: '9876543210' });
    expect(detectRes.status).toBe(200);
    expect(detectRes.body.data.operator).toBe('AIRTEL');

    const plansRes = await request(app).get('/api/recharge/plans?operator=JIO&type=PREPAID&planCategory=Popular');
    expect(plansRes.status).toBe(200);
    expect(plansRes.body.data.plans.length).toBeGreaterThan(0);
    const plan = plansRes.body.data.plans[0];

    const initRes = await request(app)
      .post('/api/bill-payments/initiate')
      .set('Authorization', `Bearer ${userToken}`)
      .set('Idempotency-Key', 'idem-mob-success-1')
      .send({
        category: 'MOBILE_RECHARGE',
        operator: 'JIO',
        mobileNumber: '9123456780',
        rechargeType: 'PREPAID',
        planId: plan.id,
        paymentMethod: 'UPI_GPAY',
      });

    expect(initRes.status).toBe(201);
    const { transaction, payment } = initRes.body.data;
    expect(transaction.status).toBe('PAYMENT_PENDING');
    expect(transaction.maskedAccountRef).toBe('******6780');
    expect(payment.upi_apps.map((u) => u.id)).toEqual(['GPAY', 'PHONEPE', 'PAYTM', 'OTHER_UPI']);

    const paymentId = 'pay_sim_mob_ok_1';
    const verifyRes = await request(app)
      .post('/api/bill-payments/payment/verify')
      .set('Authorization', `Bearer ${userToken}`)
      .send({
        transactionId: transaction.id,
        order_id: payment.order_id,
        payment_id: paymentId,
        razorpay_signature: signGateway(payment.order_id, paymentId),
      });

    expect(verifyRes.status).toBe(200);
    expect(verifyRes.body.data.transaction.status).toBe('SUCCESS');
    expect(verifyRes.body.data.transaction.providerTxRef).toMatch(/^BBPS_MOCK_/);

    const receiptRes = await request(app)
      .get(`/api/bill-payments/transactions/${transaction.id}/receipt`)
      .set('Authorization', `Bearer ${userToken}`);
    expect(receiptRes.status).toBe(200);
    expect(receiptRes.body.data.maskedAccountRef).toBe('******6780');
    expect(receiptRes.body.data.status).toBe('SUCCESS');
  });

  test('2. Failed recharge after payment triggers FAILED -> REFUND_PENDING -> REFUNDED', async () => {
    const initRes = await request(app)
      .post('/api/bill-payments/initiate')
      .set('Authorization', `Bearer ${userToken}`)
      .set('Idempotency-Key', 'idem-mob-fail-1')
      .send({
        category: 'MOBILE_RECHARGE',
        operator: 'JIO',
        mobileNumber: '9000000003', // Triggers deterministic provider failure
        rechargeType: 'PREPAID',
        planId: 'JIO-POP-299',
        paymentMethod: 'UPI_PHONEPE',
      });

    expect(initRes.status).toBe(201);
    const { transaction, payment } = initRes.body.data;
    const paymentId = 'pay_sim_mob_fail_1';

    const verifyRes = await request(app)
      .post('/api/bill-payments/payment/verify')
      .set('Authorization', `Bearer ${userToken}`)
      .send({
        transactionId: transaction.id,
        order_id: payment.order_id,
        payment_id: paymentId,
        razorpay_signature: signGateway(payment.order_id, paymentId),
      });

    expect(verifyRes.status).toBe(200);
    expect(verifyRes.body.data.billFailed).toBe(true);
    expect(verifyRes.body.data.transaction.status).toBe('REFUNDED');
    expect(verifyRes.body.data.transaction.refundRef).toMatch(/^RFND_/);
  });

  test('3 & 4. Electricity bill fetch (by state & dynamic BU code) + successful bill payment', async () => {
    const opsRes = await request(app).get('/api/bill-payments/operators?category=ELECTRICITY&state=Maharashtra');
    expect(opsRes.status).toBe(200);
    expect(opsRes.body.data.operators.map((o) => o.id)).toContain('MSEDCL');

    const fetchRes = await request(app)
      .post('/api/bill-payments/fetch-bill')
      .set('Authorization', `Bearer ${userToken}`)
      .send({
        category: 'ELECTRICITY',
        billerId: 'MSEDCL',
        customerParams: { consumerNumber: '170012345678', billingUnit: '4120' },
      });

    expect(fetchRes.status).toBe(200);
    expect(fetchRes.body.data.customerName).toBeDefined();
    expect(fetchRes.body.data.billNumber).toBeDefined();
    expect(fetchRes.body.data.dueDate).toBeDefined();
    expect(fetchRes.body.data.quoteId).toBeDefined();

    const initRes = await request(app)
      .post('/api/bill-payments/initiate')
      .set('Authorization', `Bearer ${userToken}`)
      .set('Idempotency-Key', 'idem-elec-1')
      .send({
        category: 'ELECTRICITY',
        billerId: 'MSEDCL',
        quoteId: fetchRes.body.data.quoteId,
        paymentMethod: 'UPI_PAYTM',
      });

    expect(initRes.status).toBe(201);
    const { transaction, payment } = initRes.body.data;
    const paymentId = 'pay_sim_elec_1';

    const verifyRes = await request(app)
      .post('/api/bill-payments/payment/verify')
      .set('Authorization', `Bearer ${userToken}`)
      .send({
        transactionId: transaction.id,
        order_id: payment.order_id,
        payment_id: paymentId,
        razorpay_signature: signGateway(payment.order_id, paymentId),
      });

    expect(verifyRes.status).toBe(200);
    expect(verifyRes.body.data.transaction.status).toBe('SUCCESS');
    expect(verifyRes.body.data.transaction.category).toBe('ELECTRICITY');
  });

  test('5. Gas bill payment supports LPG booking and Piped Gas separately', async () => {
    const lpgFetch = await request(app)
      .post('/api/bill-payments/fetch-bill')
      .set('Authorization', `Bearer ${userToken}`)
      .send({
        category: 'LPG_GAS',
        billerId: 'INDANE_LPG',
        customerParams: { consumerNumber: '7000123456789012' },
      });
    expect(lpgFetch.status).toBe(200);
    expect(lpgFetch.body.data.category).toBe('LPG_GAS');

    const pngFetch = await request(app)
      .post('/api/bill-payments/fetch-bill')
      .set('Authorization', `Bearer ${userToken}`)
      .send({
        category: 'PIPED_GAS',
        billerId: 'MGL_PNG',
        customerParams: { consumerNumber: 'MGL9876543' },
      });
    expect(pngFetch.status).toBe(200);
    expect(pngFetch.body.data.category).toBe('PIPED_GAS');

    const initPng = await request(app)
      .post('/api/bill-payments/initiate')
      .set('Authorization', `Bearer ${userToken}`)
      .set('Idempotency-Key', 'idem-png-1')
      .send({ category: 'PIPED_GAS', billerId: 'MGL_PNG', quoteId: pngFetch.body.data.quoteId });

    const payId = 'pay_sim_png_1';
    const verifyPng = await request(app)
      .post('/api/bill-payments/payment/verify')
      .set('Authorization', `Bearer ${userToken}`)
      .send({
        transactionId: initPng.body.data.transaction.id,
        order_id: initPng.body.data.payment.order_id,
        payment_id: payId,
        razorpay_signature: signGateway(initPng.body.data.payment.order_id, payId),
      });

    expect(verifyPng.status).toBe(200);
    expect(verifyPng.body.data.transaction.status).toBe('SUCCESS');
  });

  test('6. Invalid customer account is rejected with 400', async () => {
    const res = await request(app)
      .post('/api/bill-payments/validate')
      .set('Authorization', `Bearer ${userToken}`)
      .send({
        category: 'ELECTRICITY',
        billerId: 'MSEDCL',
        customerParams: { consumerNumber: 'INVALID_00', billingUnit: '12' },
      });
    expect(res.status).toBe(400);
    expect(res.body.success).toBe(false);
  });

  test('7. Payment cancellation cleanly marks transaction FAILED without ghost settlement', async () => {
    const initRes = await request(app)
      .post('/api/bill-payments/initiate')
      .set('Authorization', `Bearer ${userToken}`)
      .set('Idempotency-Key', 'idem-cancel-1')
      .send({
        category: 'MOBILE_RECHARGE',
        operator: 'AIRTEL',
        mobileNumber: '9811112222',
        planId: 'AIRTEL-POP-349',
      });
    const { transaction, payment } = initRes.body.data;

    const cancelRes = await request(app)
      .post('/api/bill-payments/payment/cancel')
      .set('Authorization', `Bearer ${userToken}`)
      .send({ transactionId: transaction.id, order_id: payment.order_id, reason: 'User dismissed GPay' });

    expect(cancelRes.status).toBe(200);
    expect(cancelRes.body.data.transaction.status).toBe('FAILED');
    expect(cancelRes.body.data.transaction.providerTxRef).toBeNull();
  });

  test('8. Payment pending (authorized/created on gateway) stays PAYMENT_PENDING with HTTP 202', async () => {
    const initRes = await request(app)
      .post('/api/bill-payments/initiate')
      .set('Authorization', `Bearer ${userToken}`)
      .set('Idempotency-Key', 'idem-gw-pending-1')
      .send({
        category: 'MOBILE_RECHARGE',
        operator: 'VI',
        mobileNumber: '9611112222',
        planId: 'VI-POP-299',
      });
    const { transaction, payment } = initRes.body.data;
    const payId = 'pay_live_pending_1';

    jest.spyOn(razorpayService, 'getRazorpayInstance').mockReturnValue({});
    jest.spyOn(razorpayService, 'fetchPayment').mockResolvedValue({
      id: payId,
      order_id: payment.order_id,
      status: 'authorized',
      amount: payment.amount,
    });

    const verifyRes = await request(app)
      .post('/api/bill-payments/payment/verify')
      .set('Authorization', `Bearer ${userToken}`)
      .send({
        transactionId: transaction.id,
        order_id: payment.order_id,
        payment_id: payId,
        razorpay_signature: signGateway(payment.order_id, payId),
      });

    expect(verifyRes.status).toBe(202);
    expect(verifyRes.body.data.pending).toBe(true);
    expect(verifyRes.body.data.transaction.status).toBe('PAYMENT_PENDING');
  });

  test('9. Payment successful but bill settlement pending -> PROCESSING -> reconcile -> SUCCESS', async () => {
    const initRes = await request(app)
      .post('/api/bill-payments/initiate')
      .set('Authorization', `Bearer ${userToken}`)
      .set('Idempotency-Key', 'idem-settle-pend-1')
      .send({
        category: 'MOBILE_RECHARGE',
        operator: 'BSNL',
        mobileNumber: '9000000002', // Triggers PROCESSING (settlement pending)
        planId: 'BSNL-POP-199',
      });
    const { transaction, payment } = initRes.body.data;
    const payId = 'pay_sim_pend_settle_1';

    const verifyRes = await request(app)
      .post('/api/bill-payments/payment/verify')
      .set('Authorization', `Bearer ${userToken}`)
      .send({
        transactionId: transaction.id,
        order_id: payment.order_id,
        payment_id: payId,
        razorpay_signature: signGateway(payment.order_id, payId),
      });

    expect(verifyRes.status).toBe(202);
    expect(verifyRes.body.data.pendingSettlement).toBe(true);
    expect(verifyRes.body.data.transaction.status).toBe('PROCESSING');

    const reconRes = await request(app)
      .post(`/api/bill-payments/transactions/${transaction.id}/reconcile`)
      .set('Authorization', `Bearer ${userToken}`)
      .send({});

    expect(reconRes.status).toBe(200);
    expect(reconRes.body.data.transaction.status).toBe('SUCCESS');
    expect(reconRes.body.data.transaction.reconciledAt).toBeTruthy();
  });

  test('10. Duplicate payment prevention via idempotency key and active transaction lock', async () => {
    const payload = {
      category: 'MOBILE_RECHARGE',
      operator: 'JIO',
      mobileNumber: '9111222333',
      planId: 'JIO-POP-299',
    };

    const first = await request(app)
      .post('/api/bill-payments/initiate')
      .set('Authorization', `Bearer ${userToken}`)
      .set('Idempotency-Key', 'idem-dup-key-1')
      .send(payload);
    expect(first.status).toBe(201);

    // Same idempotency key replays same response
    const replay = await request(app)
      .post('/api/bill-payments/initiate')
      .set('Authorization', `Bearer ${userToken}`)
      .set('Idempotency-Key', 'idem-dup-key-1')
      .send(payload);
    expect(replay.status).toBe(201);
    expect(replay.body.data.transaction.id).toBe(first.body.data.transaction.id);

    // Different idempotency key while first is still in flight -> blocked 409
    const second = await request(app)
      .post('/api/bill-payments/initiate')
      .set('Authorization', `Bearer ${userToken}`)
      .set('Idempotency-Key', 'idem-dup-key-2')
      .send(payload);
    expect(second.status).toBe(409);
  });

  test('11. Refund processing works for pending-settlement paid transaction & blocks cross-user access', async () => {
    const initRes = await request(app)
      .post('/api/bill-payments/initiate')
      .set('Authorization', `Bearer ${userToken}`)
      .set('Idempotency-Key', 'idem-refund-1')
      .send({
        category: 'MOBILE_RECHARGE',
        operator: 'JIO',
        mobileNumber: '9000000002',
        planId: 'JIO-POP-299',
      });
    const { transaction, payment } = initRes.body.data;
    const payId = 'pay_sim_ref_1';

    await request(app)
      .post('/api/bill-payments/payment/verify')
      .set('Authorization', `Bearer ${userToken}`)
      .send({
        transactionId: transaction.id,
        order_id: payment.order_id,
        payment_id: payId,
        razorpay_signature: signGateway(payment.order_id, payId),
      });

    // Cross-user access denied (404)
    const crossRes = await request(app)
      .post(`/api/bill-payments/transactions/${transaction.id}/refund`)
      .set('Authorization', `Bearer ${otherUserToken}`)
      .send({});
    expect(crossRes.status).toBe(404);

    const refRes = await request(app)
      .post(`/api/bill-payments/transactions/${transaction.id}/refund`)
      .set('Authorization', `Bearer ${userToken}`)
      .send({ reason: 'User cancelled pending bill' });
    expect(refRes.status).toBe(200);
    expect(refRes.body.data.transaction.status).toBe('REFUNDED');
    expect(refRes.body.data.transaction.refundRef).toMatch(/^RFND_/);
  });

  test('12. Webhook verification rejects tampered signature (401) and updates transaction on valid HMAC', async () => {
    const initRes = await request(app)
      .post('/api/bill-payments/initiate')
      .set('Authorization', `Bearer ${userToken}`)
      .set('Idempotency-Key', 'idem-webhook-1')
      .send({
        category: 'MOBILE_RECHARGE',
        operator: 'JIO',
        mobileNumber: '9000000002',
        planId: 'JIO-POP-299',
      });
    const { transaction, payment } = initRes.body.data;
    const payId = 'pay_sim_wh_1';

    await request(app)
      .post('/api/bill-payments/payment/verify')
      .set('Authorization', `Bearer ${userToken}`)
      .send({
        transactionId: transaction.id,
        order_id: payment.order_id,
        payment_id: payId,
        razorpay_signature: signGateway(payment.order_id, payId),
      });

    const badWebhook = await request(app)
      .post('/api/bill-payments/webhook')
      .set('X-BBPS-Signature', 'a'.repeat(64))
      .send({ transactionId: transaction.id, status: 'SUCCESS' });
    expect(badWebhook.status).toBe(401);

    const hookPayload = {
      transactionId: transaction.id,
      status: 'SUCCESS',
      providerResponseRef: 'NPCI_WH_999',
    };
    const goodWebhook = await request(app)
      .post('/api/bill-payments/webhook')
      .set('X-BBPS-Signature', signWebhook(hookPayload))
      .send(hookPayload);
    expect(goodWebhook.status).toBe(200);
    expect(goodWebhook.body.data.transaction.status).toBe('SUCCESS');
    expect(goodWebhook.body.data.transaction.providerResponseRef).toBe('NPCI_WH_999');
  });

  test('Admin RBAC enforces requireAdmin (403 for normal user) & supports filters/CSV export', async () => {
    const denied = await request(app)
      .get('/api/admin/bill-payments/transactions')
      .set('Authorization', `Bearer ${userToken}`);
    expect(denied.status).toBe(403);

    const sumRes = await request(app)
      .get('/api/admin/bill-payments/summary')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(sumRes.status).toBe(200);
    expect(sumRes.body.data.providerConfig.providerMode).toBe('mock');

    const csvRes = await request(app)
      .get('/api/admin/bill-payments/export')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(csvRes.status).toBe(200);
    expect(csvRes.headers['content-type']).toMatch(/text\/csv/);
  });

  test('Production guard refuses live adapter without credentials & disables sandbox-simulate', async () => {
    process.env.BILL_PAYMENT_PROVIDER = 'live';
    const liveRes = await request(app).get('/api/bill-payments/categories');
    // Categories route calls adapter; live adapter constructor does not throw on categories,
    // so validate/fetchBill must fail with 503 when credentials are missing.
    expect([200, 503]).toContain(liveRes.status);

    const fetchRes = await request(app)
      .post('/api/bill-payments/fetch-bill')
      .set('Authorization', `Bearer ${userToken}`)
      .send({ category: 'ELECTRICITY', billerId: 'MSEDCL', customerParams: { consumerNumber: '170012345678', billingUnit: '4120' } });
    expect(fetchRes.status).toBe(503);

    process.env.BILL_PAYMENT_PROVIDER = 'mock';
    process.env.NODE_ENV = 'production';
    const simRes = await request(app)
      .post('/api/bill-payments/payment/sandbox-simulate')
      .set('Authorization', `Bearer ${userToken}`)
      .send({ transactionId: 'any' });
    expect(simRes.status).toBe(403);
  });

  test('13. PhonePe-grade features: 7 Mobile plan tabs, LPG booking info, Electricity billingPeriod, DataCard/Loan/Card, Saved Billers & Admin Earnings', async () => {
    // 7 Mobile plan tabs + rich plan details
    const plansRes = await request(app).get('/api/recharge/plans?operator=JIO&type=PREPAID');
    expect(plansRes.status).toBe(200);
    expect(plansRes.body.data.categories).toEqual([
      'Popular', 'Unlimited', 'Data', 'Validity', 'Annual', 'Top-up', 'Special Plans',
    ]);
    const firstPlan = plansRes.body.data.plans[0];
    expect(firstPlan.dailyData).toBeDefined();
    expect(firstPlan.calling).toBeDefined();
    expect(firstPlan.sms).toBeDefined();

    // Electricity 8-field bill fetch with ₹0 convenience fee
    const elecFetch = await request(app)
      .post('/api/bill-payments/fetch-bill')
      .set('Authorization', `Bearer ${userToken}`)
      .send({
        category: 'ELECTRICITY',
        billerId: 'MSEDCL',
        customerParams: { consumerNumber: '170012345678', billingUnit: '4120' },
      });
    expect(elecFetch.status).toBe(200);
    expect(elecFetch.body.data.billingPeriod).toBeTruthy();
    expect(elecFetch.body.data.outstandingAmountPaise).toBe(148500);
    expect(elecFetch.body.data.convenienceFeePaise).toBe(0);

    // LPG booking info
    const lpgFetch = await request(app)
      .post('/api/bill-payments/fetch-bill')
      .set('Authorization', `Bearer ${userToken}`)
      .send({
        category: 'LPG_GAS',
        billerId: 'INDANE_LPG',
        customerParams: { consumerNumber: '9876543210' },
      });
    expect(lpgFetch.status).toBe(200);
    expect(lpgFetch.body.data.lpgBookingInfo.cylinderType).toContain('14.2 Kg');

    // Data Card, Loan Repayment, Credit Card fetch/plans
    const dcPlans = await request(app).get('/api/recharge/plans?operator=JIOFI_DATACARD&rechargeType=DATA_CARD');
    expect(dcPlans.status).toBe(200);
    expect(dcPlans.body.data.plans.length).toBeGreaterThan(0);

    const loanFetch = await request(app)
      .post('/api/bill-payments/fetch-bill')
      .set('Authorization', `Bearer ${userToken}`)
      .send({ category: 'LOAN_REPAYMENT', billerId: 'BAJAJ_FINSERV', customerParams: { consumerNumber: 'BFL90812345' } });
    expect(loanFetch.status).toBe(200);

    const cardFetch = await request(app)
      .post('/api/bill-payments/fetch-bill')
      .set('Authorization', `Bearer ${userToken}`)
      .send({ category: 'CREDIT_CARD', billerId: 'HDFC_CARD', customerParams: { consumerNumber: '4821', mobileNumber: '9876543210' } });
    expect(cardFetch.status).toBe(200);

    // Save Biller -> List Masked -> Fetch via savedBillerId -> Initiate -> Verify -> Admin summary commission/health
    const saveRes = await request(app)
      .post('/api/bill-payments/saved-billers')
      .set('Authorization', `Bearer ${userToken}`)
      .send({
        category: 'ELECTRICITY',
        billerId: 'MSEDCL',
        customerParams: { consumerNumber: '170012345678', billingUnit: '4120' },
        nickname: 'Home Electricity',
      });
    expect(saveRes.status).toBe(201);
    const savedId = saveRes.body.data.savedBiller.id;
    expect(saveRes.body.data.savedBiller.maskedAccountRef).toBe('********5678');

    const repeatFetch = await request(app)
      .post('/api/bill-payments/fetch-bill')
      .set('Authorization', `Bearer ${userToken}`)
      .send({ savedBillerId: savedId });
    expect(repeatFetch.status).toBe(200);

    const initRes = await request(app)
      .post('/api/bill-payments/initiate')
      .set('Authorization', `Bearer ${userToken}`)
      .send({ category: 'ELECTRICITY', billerId: 'MSEDCL', quoteId: repeatFetch.body.data.quoteId, paymentMethod: 'UPI_PHONEPE' });
    expect(initRes.status).toBe(201);
    expect(initRes.body.data.payment.convenience_fee_paise).toBe(0);

    const tx = initRes.body.data.transaction;
    await request(app)
      .post('/api/bill-payments/payment/verify')
      .set('Authorization', `Bearer ${userToken}`)
      .send({ transactionId: tx.id, order_id: initRes.body.data.payment.order_id, payment_id: 'pay_adm_1', razorpay_signature: signGateway(initRes.body.data.payment.order_id, 'pay_adm_1') });

    const sumRes = await request(app)
      .get('/api/admin/bill-payments/summary')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(sumRes.status).toBe(200);
    expect(sumRes.body.data.convenienceFeePaise).toBe(0);
    expect(sumRes.body.data.providerCommissionPaise).toBeGreaterThan(0);
    expect(sumRes.body.data.categoryBreakdown.ELECTRICITY.count).toBeGreaterThanOrEqual(1);
    expect(sumRes.body.data.providerHealth.status).toBe('HEALTHY');

    const delRes = await request(app)
      .delete(`/api/bill-payments/saved-billers/${savedId}`)
      .set('Authorization', `Bearer ${userToken}`);
    expect(delRes.status).toBe(200);
  });

  test('14. Customer identification engine, biller metadata, distinct LPG providers, Dish/Sun/ACT/BSNL & route aliases', async () => {
    const metaRes = await request(app).get('/api/bill-payments/billers/MSEDCL/metadata');
    expect(metaRes.status).toBe(200);
    expect(metaRes.body.data.biller.customerLookupSupported).toBe(true);
    expect(metaRes.body.data.biller.billFetchSupported).toBe(true);

    // Verified Electricity customer lookup returns connection status & service address
    const custVal = await request(app)
      .post('/api/bill-payments/customer/validate')
      .set('Authorization', `Bearer ${userToken}`)
      .send({
        category: 'ELECTRICITY',
        billerId: 'MSEDCL',
        customerParams: { consumerNumber: '170012345678', billingUnit: '4120' },
      });
    expect(custVal.status).toBe(200);
    expect(custVal.body.data.verificationStatus).toBe('CUSTOMER_VERIFIED');
    expect(custVal.body.data.nameVerificationSupported).toBe(true);
    expect(custVal.body.data.connectionStatus).toBe('ACTIVE');
    expect(custVal.body.data.billingAddress).toBeTruthy();

    // Unsupported provider name fallback returns explicit message without fabricated name
    const unverifiedLookup = await request(app)
      .post('/api/bill-payments/customer/validate')
      .set('Authorization', `Bearer ${userToken}`)
      .send({
        category: 'OTHER_BBPS',
        billerId: 'MUNICIPAL_TAX',
        customerParams: { consumerNumber: 'TAX987654' },
      });
    expect(unverifiedLookup.status).toBe(200);
    expect(unverifiedLookup.body.data.nameVerificationSupported).toBe(false);
    expect(unverifiedLookup.body.data.customerName).toBeNull();
    expect(unverifiedLookup.body.data.verificationMessage).toContain('Customer name verification is not supported by this provider');

    // Distinct LPG schemas: Bharat Gas requires registered mobileNumber
    const badBharat = await request(app)
      .post('/api/bill-payments/customer/validate')
      .set('Authorization', `Bearer ${userToken}`)
      .send({ category: 'LPG_GAS', billerId: 'BHARAT_LPG', customerParams: { consumerNumber: '88123456' } });
    expect(badBharat.status).toBe(400);

    const goodBharat = await request(app)
      .post('/api/bill-payments/customer/validate')
      .set('Authorization', `Bearer ${userToken}`)
      .send({ category: 'LPG_GAS', billerId: 'BHARAT_LPG', customerParams: { consumerNumber: '88123456', mobileNumber: '9876543210' } });
    expect(goodBharat.status).toBe(200);
    expect(goodBharat.body.data.lpgBookingInfo.cylinderType).toContain('Bharatgas');

    // Dish TV, Sun Direct, BSNL Broadband, ACT Fibernet & route aliases
    const dthOps = await request(app).get('/api/bill-payments/billers?category=DTH');
    expect(dthOps.body.data.operators.map((o) => o.id)).toEqual(
      expect.arrayContaining(['TATA_PLAY', 'AIRTEL_DTH', 'DISH_TV', 'SUN_DIRECT'])
    );
    const dishPlans = await request(app).get('/api/recharge/plans?operator=DISH_TV&type=DTH');
    expect(dishPlans.status).toBe(200);
    expect(dishPlans.body.data.plans.length).toBeGreaterThan(0);

    const bbOps = await request(app).get('/api/bill-payments/billers?category=BROADBAND');
    expect(bbOps.body.data.operators.map((o) => o.id)).toEqual(
      expect.arrayContaining(['JIO_FIBER', 'AIRTEL_XTREME', 'BSNL_BROADBAND', 'ACT_FIBERNET'])
    );

    const rechOps = await request(app).get('/api/recharge/operators');
    expect(rechOps.status).toBe(200);
    expect(rechOps.body.data.operators.map((o) => o.id)).toEqual(['JIO', 'AIRTEL', 'VI', 'BSNL']);

    const rechVal = await request(app)
      .post('/api/recharge/validate')
      .set('Authorization', `Bearer ${userToken}`)
      .send({ category: 'MOBILE_RECHARGE', operator: 'JIO', customerParams: { mobileNumber: '9876543210', rechargeType: 'PREPAID' } });
    expect(rechVal.status).toBe(200);

    // /fetch and /payment/initiate aliases + settlementStatus check
    const fetchAlias = await request(app)
      .post('/api/bill-payments/fetch')
      .set('Authorization', `Bearer ${userToken}`)
      .send({ category: 'BROADBAND', billerId: 'ACT_FIBERNET', customerParams: { consumerNumber: 'ACT10293847' } });
    expect(fetchAlias.status).toBe(200);

    const initAlias = await request(app)
      .post('/api/bill-payments/payment/initiate')
      .set('Authorization', `Bearer ${userToken}`)
      .send({ category: 'BROADBAND', billerId: 'ACT_FIBERNET', quoteId: fetchAlias.body.data.quoteId, paymentMethod: 'UPI_GPAY' });
    expect(initAlias.status).toBe(201);
  });
});
