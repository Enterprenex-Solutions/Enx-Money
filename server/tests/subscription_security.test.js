// Isolated simulator configuration for subscription security tests.
if (process.env.NODE_ENV !== 'test') {
  throw new Error('Subscription security tests require test mode');
}

process.env.RAZORPAY_PROVIDER = 'simulator';
process.env.RAZORPAY_KEY_ID = 'rzp_test_sim_local';
process.env.RAZORPAY_KEY_SECRET = 'local_qa_dummy_secret';
process.env.RAZORPAY_WEBHOOK_SECRET = 'local_qa_webhook_secret';

/** Isolated subscription security regression tests. */

const express = require('express');
const request = require('supertest');
const crypto = require('crypto');

jest.mock('../src/services/token.service', () => ({
  verifyAccessToken: jest.fn(async token => {
    if (!['qa-owner', 'qa-other'].includes(token)) {
      throw new Error('Invalid token');
    }

    return {
      sub: token,
      email: `${token}@example.test`,
      name: token,
      role: 'user'
    };
  })
}));

const routes = require('../src/routes/subscription.routes');
const paymentRoutes = require('../src/routes/payment.routes');
const plans = require('../src/models/subscription.model');
const payments = require('../src/models/payment.model');
const invoices = require('../src/models/subscriptionInvoice.model');
const gateway = require('../src/services/razorpay.service');
const db = require('../src/config/db.config');

const app = express();

app.use(express.json({
  verify(req, res, buffer) {
    req.rawBody = Buffer.from(buffer);
  }
}));

app.use('/subscription', routes);
app.use('/payment', paymentRoutes);

const owner = 'Bearer qa-owner';
const other = 'Bearer qa-other';

function signPayment(orderId, paymentId) {
  return crypto
    .createHmac('sha256', process.env.RAZORPAY_KEY_SECRET)
    .update(`${orderId}|${paymentId}`)
    .digest('hex');
}

async function createOrder(planId = 'plan-business') {
  const response = await request(app)
    .post('/subscription/checkout')
    .set('Authorization', owner)
    .send({
      plan_id: planId,
      billing_cycle: 'MONTHLY'
    });

  expect(response.status).toBe(200);
  return response.body.data;
}

function verify(order, paymentId, auth = owner, extra = {}) {
  return request(app)
    .post('/subscription/verify')
    .set('Authorization', auth)
    .send({
      order_id: order.order_id,
      payment_id: paymentId,
      signature: signPayment(order.order_id, paymentId),
      ...extra
    });
}

function sendWebhook(entity, event = 'payment.captured', signed = true) {
  const raw = JSON.stringify({
    event,
    payload: {
      payment: { entity }
    }
  });

  const signature = crypto
    .createHmac('sha256', process.env.RAZORPAY_WEBHOOK_SECRET)
    .update(raw)
    .digest('hex');

  let req = request(app)
    .post('/subscription/webhook')
    .set('Content-Type', 'application/json');

  if (signed) {
    req = req.set('X-Razorpay-Signature', signature);
  }

  return req.send(raw);
}

beforeAll(async () => {
  expect(gateway.IS_SIMULATOR).toBe(true);
  expect(db.isConnected()).toBe(false);
  await plans.seedDefaultPlans();
});

beforeEach(() => {
  db.inMemoryStore.subscriptions.clear();
  db.inMemoryStore.subscriptionPayments.clear();
  db.inMemoryStore.subscriptionInvoices.clear();
});

describe('Subscription security regression', () => {
  test('Public plans remain accessible', async () => {
    const res = await request(app).get('/subscription/plans');
    expect(res.status).toBe(200);
  });

  test('Unauthenticated checkout rejected', async () => {
    const res = await request(app)
      .post('/subscription/checkout')
      .send({ plan_id: 'plan-business' });

    expect(res.status).toBe(401);
  });

  test('Unauthenticated alternate checkout rejected', async () => {
    const res = await request(app)
      .post('/payment/create-order')
      .send({ planId: 'plan-business' });

    expect(res.status).toBe(401);
  });

  test('Invalid billing cycle rejected', async () => {
    const res = await request(app)
      .post('/subscription/checkout')
      .set('Authorization', owner)
      .send({
        plan_id: 'plan-business',
        billing_cycle: 'INVALID'
      });

    expect(res.status).toBe(400);
  });

  test('Simulator does not return real UPI links', async () => {
    const order = await createOrder();

    expect(order._simulated).toBe(true);
    expect(order.upi_intent_url).toBeNull();
    expect(order.payment_link).toBeNull();
  });

  test('Cross-user payment verification rejected', async () => {
    const order = await createOrder();
    const res = await verify(order, 'pay_sim_other', other);
    expect(res.status).toBe(404);
  });

  test('Plan tampering rejected', async () => {
    const order = await createOrder('plan-basic');

    const res = await verify(order, 'pay_sim_tamper', owner, {
      plan_id: 'plan-business'
    });

    expect(res.status).toBe(400);
  });

  test('Invalid signature does not activate subscriptions', async () => {
    const order = await createOrder();

    const res = await verify(order, 'pay_sim_invalid', owner, {
      signature: 'invalid'
    });

    expect(res.status).toBe(400);
    expect(db.inMemoryStore.subscriptions.size).toBe(0);
  });

  test('Invoice GST and total match captured payment', async () => {
    const order = await createOrder();
    const res = await verify(order, 'pay_sim_gst');

    expect(res.status).toBe(200);
    expect(res.body.data.invoice.subtotal).toBe(1999);
    expect(res.body.data.invoice.tax_amount).toBe(359.82);
    expect(res.body.data.invoice.total).toBe(2358.82);
  });

  test('Concurrent duplicate verification creates one invoice', async () => {
    const order = await createOrder();

    const [first, second] = await Promise.all([
      verify(order, 'pay_sim_duplicate'),
      verify(order, 'pay_sim_duplicate')
    ]);

    expect(first.status).toBe(200);
    expect(second.status).toBe(200);

    expect(first.body.data.receipt_id)
      .toBe(second.body.data.receipt_id);

    expect(db.inMemoryStore.subscriptionInvoices.size).toBe(1);
    expect(db.inMemoryStore.subscriptions.size).toBe(1);
  });

  test('Invoice access restricted to owner', async () => {
    const invoice = await invoices.createInvoice({
      user_id: 'qa-owner',
      plan_name: 'Business Suite',
      billing_cycle: 'MONTHLY',
      subtotal: 1999
    });

    const path = `/subscription/invoices/${invoice.id}/pdf`;

    expect((await request(app).get(path)).status)
      .toBe(401);

    expect((await request(app).get(path)
      .set('Authorization', other)).status)
      .toBe(404);

    expect((await request(app).get(path)
      .set('Authorization', owner)).status)
      .toBe(200);
  });

  test('Unsigned webhook rejected', async () => {
    const order = await createOrder();

    const res = await sendWebhook({
      id: 'pay_sim_unsigned',
      order_id: order.order_id
    }, 'payment.captured', false);

    expect(res.status).toBe(400);
    expect(db.inMemoryStore.subscriptions.size).toBe(0);
  });

  test('Incorrect captured amount rejected', async () => {
    const order = await createOrder();

    const res = await sendWebhook({
      id: 'pay_sim_wrongamount',
      order_id: order.order_id,
      amount: order.amount - 100,
      currency: 'INR',
      status: 'captured',
      method: 'upi'
    });

    expect(res.status).toBe(400);
    expect(db.inMemoryStore.subscriptions.size).toBe(0);
  });

  test('Webhook and verification cannot create duplicate activation', async () => {
    const order = await createOrder();
    const paymentId = 'pay_sim_shared';

    const webhook = await sendWebhook({
      id: paymentId,
      order_id: order.order_id,
      amount: order.amount,
      currency: 'INR',
      status: 'captured',
      method: 'upi'
    });

    expect(webhook.status).toBe(200);

    const verification = await verify(order, paymentId);

    expect(verification.status).toBe(200);
    expect(verification.body.data.idempotent).toBe(true);
    expect(db.inMemoryStore.subscriptionInvoices.size).toBe(1);
  });

  test('Delayed failure event cannot overwrite successful payment', async () => {
    const order = await createOrder();
    const paymentId = 'pay_sim_success';

    expect((await verify(order, paymentId)).status).toBe(200);

    const res = await sendWebhook({
      id: paymentId,
      order_id: order.order_id,
      status: 'failed'
    }, 'payment.failed');

    expect(res.status).toBe(200);

    const payment = await payments.getPaymentByOrderId(
      order.order_id
    );

    expect(payment.status).toBe('SUCCESS');
  });

  test('Expired subscription loses premium entitlement', async () => {
    await plans.createSubscription({
      user_id: 'qa-owner',
      plan_id: 'plan-business',
      status: 'ACTIVE',
      billing_cycle: 'MONTHLY',
      current_period_end: new Date(Date.now() - 86400000)
    });

    const result = await plans.checkEntitlement(
      'qa-owner', 'GST_REPORT'
    );

    expect(result.allowed).toBe(false);
    expect(result.planName).toBe('FREE');
  });

  test('Expired subscription cannot be reactivated without payment', async () => {
    await plans.createSubscription({
      user_id: 'qa-owner',
      plan_id: 'plan-business',
      status: 'ACTIVE',
      billing_cycle: 'MONTHLY',
      current_period_end: new Date(Date.now() - 86400000)
    });

    const res = await request(app)
      .post('/subscription/reactivate')
      .set('Authorization', owner);

    expect(res.status).toBe(404);
  });

  test('Cancellation preserves paid access until expiry', async () => {
    const order = await createOrder();

    expect((await verify(order, 'pay_sim_cancel')).status)
      .toBe(200);

    const res = await request(app)
      .post('/subscription/cancel')
      .set('Authorization', owner);

    expect(res.status).toBe(200);

    const sub = await plans.getUserSubscription('qa-owner');

    expect(sub.status).toBe('ACTIVE');
    expect(sub.cancel_at_period_end).toBe(true);
    expect(sub.auto_renew).toBe(false);
  });

  test('Free checkout cannot replace active paid subscription', async () => {
    const order = await createOrder();

    expect((await verify(order, 'pay_sim_freeguard')).status)
      .toBe(200);

    const res = await request(app)
      .post('/subscription/checkout')
      .set('Authorization', owner)
      .send({ plan_id: 'plan-free' });

    expect(res.status).toBe(409);
  });

  test('Invoice failure rolls back subscription activation', async () => {
    const order = await createOrder();

    const spy = jest.spyOn(invoices, 'createInvoice')
      .mockRejectedValueOnce(new Error('Simulated invoice failure'));

    try {
      const res = await verify(order, 'pay_sim_rollback');

      expect(res.status).toBe(500);
      expect(db.inMemoryStore.subscriptions.size).toBe(0);
      expect(db.inMemoryStore.subscriptionInvoices.size).toBe(0);

      const payment = await payments.getPaymentByOrderId(
        order.order_id
      );

      expect(payment.status).toBe('CREATED');
    } finally {
      spy.mockRestore();
    }
  });

});
