const { randomUUID } = require('crypto');

const enabled =
  process.env.RUN_SUBSCRIPTION_MYSQL_TESTS === '1';

const suite = enabled ? describe : describe.skip;

suite('Subscription MySQL persistence and security', () => {
  let db, plans, payments, invoices, fulfillment;
  let owner, other;

  beforeAll(async () => {
    const config = require('../src/config/env.config');

    // Never run against an existing application database.
    expect(config.DB.HOST).toBe('127.0.0.1');
    expect(config.DB.NAME).toBe('enx_subscription_qa');
    expect(Number(config.DB.PORT)).toBeGreaterThan(1024);
    expect(process.env.DATABASE_URL).toBeUndefined();
    expect(process.env.RAZORPAY_PROVIDER).toBe('simulator');

    db = require('../src/config/db.config');
    plans = require('../src/models/subscription.model');
    payments = require('../src/models/payment.model');
    invoices = require('../src/models/subscriptionInvoice.model');

    fulfillment = require(
      '../src/services/subscription-fulfillment.service'
    );

    expect(await db.initDb()).toBe(true);
    expect(db.isConnected()).toBe(true);

    await plans.seedDefaultPlans();
  }, 30000);

  beforeEach(async () => {
    owner = randomUUID();
    other = randomUUID();

    for (const id of [owner, other]) {
      await db.query(
        'INSERT INTO users (id, email, name) VALUES (?, ?, ?)',
        [id, `${id}@example.test`, 'QA Test User']
      );
    }
  });

  afterAll(async () => {
    if (db?.getPool()) {
      await db.getPool().end();
    }
  });

  async function fixture(userId = owner) {
    const orderId = `order_sim_${randomUUID()}`;
    const paymentId = `pay_sim_${randomUUID()}`;

    const payment = await payments.createPaymentOrder({
      user_id: userId,
      plan_id: 'plan-business',
      order_id: orderId,
      amount: 2358.82,
      currency: 'INR',
      billing_cycle: 'MONTHLY'
    });

    return {
      payment,
      args: {
        orderId,
        paymentId,
        actorUserId: userId,
        capturedPayment: {
          id: paymentId,
          order_id: orderId,
          amount: 235882,
          currency: 'INR',
          status: 'captured',
          method: 'simulator'
        }
      }
    };
  }

  test('Payment subscription and invoice persisted consistently', async () => {
    const { args } = await fixture();

    const result = await fulfillment.fulfillSubscription(args);

    const payment = await payments.getPaymentByOrderId(args.orderId);

    expect(payment.status).toBe('SUCCESS');
    expect(payment.subscription_id).toBe(result.subscription.id);

    const stored = await invoices.getUserInvoices(owner);

    expect(stored.length).toBe(1);
    expect(Number(stored[0].subtotal)).toBe(1999);
    expect(Number(stored[0].tax_amount)).toBe(359.82);
    expect(Number(stored[0].total)).toBe(2358.82);
  });

  test('Concurrent MySQL payment verification creates exactly one invoice', async () => {
    const { args } = await fixture();

    const results = await Promise.all([
      fulfillment.fulfillSubscription(args),
      fulfillment.fulfillSubscription(args)
    ]);

    expect(results[0].invoice.id).toBe(results[1].invoice.id);

    expect(results.filter(r => r.idempotent).length).toBe(1);

    const [{ invoice_count }] = await db.query(
      'SELECT COUNT(*) AS invoice_count FROM subscription_invoices WHERE user_id = ?',
      [owner]
    );

    expect(Number(invoice_count)).toBe(1);

    const [{ sub_count }] = await db.query(
      'SELECT COUNT(*) AS sub_count FROM subscriptions WHERE user_id = ?',
      [owner]
    );

    expect(Number(sub_count)).toBe(1);
  });

  test('Cross-user transaction rejected in MySQL', async () => {
    const { args } = await fixture();

    await expect(
      fulfillment.fulfillSubscription({
        ...args,
        actorUserId: other
      })
    ).rejects.toMatchObject({ statusCode: 403 });

    const payment = await payments.getPaymentByOrderId(args.orderId);

    expect(payment.status).toBe('CREATED');
  });

  test('Incorrect amount cannot activate paid subscription', async () => {
    const { args } = await fixture();

    args.capturedPayment.amount = 100;

    await expect(
      fulfillment.fulfillSubscription(args)
    ).rejects.toMatchObject({ statusCode: 400 });

    const sub = await plans.getUserSubscription(owner);

    expect(sub.plan_id).toBe('plan-free');
  });

  test('MySQL rollback removes incomplete activation when invoice fails', async () => {
    const { args } = await fixture();

    const spy = jest.spyOn(invoices, 'createInvoice')
      .mockRejectedValueOnce(new Error('QA invoice failure'));

    try {
      await expect(
        fulfillment.fulfillSubscription(args)
      ).rejects.toThrow('QA invoice failure');
    } finally {
      spy.mockRestore();
    }

    const payment = await payments.getPaymentByOrderId(args.orderId);

    expect(payment.status).toBe('CREATED');

    const [{ sub_count }] = await db.query(
      'SELECT COUNT(*) AS sub_count FROM subscriptions WHERE user_id = ?',
      [owner]
    );

    expect(Number(sub_count)).toBe(0);
    expect(await invoices.getUserInvoices(owner)).toHaveLength(0);
  });
});
