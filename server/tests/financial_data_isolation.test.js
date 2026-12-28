const request = require('supertest');
const { randomUUID } = require('crypto');
const app = require('../src/app');
const { createVerifiedTestUser } = require('./helpers/verifiedUser');

describe('Financial data isolation', () => {
  let tokenA;
  let tokenB;
  let customerId;
  let productId;
  let invoiceId;

  const runId = randomUUID().replace(/-/g, '');

  beforeAll(async () => {
    const a = await createVerifiedTestUser({
      name: 'Isolation User A',
      email: `isolation_a_${runId}@example.test`,
      phone: '+15550192781',
    });

    const b = await createVerifiedTestUser({
      name: 'Isolation User B',
      email: `isolation_b_${runId}@example.test`,
      phone: '+15550192782',
    });

    tokenA = a.accessToken;
    tokenB = b.accessToken;

    const customer = await request(app)
      .post('/api/v1/customers')
      .set('Authorization', `Bearer ${tokenA}`)
      .send({
        name: 'Isolation Customer',
        phone: '9876504321',
        openingBalance: 0,
      })
      .expect(201);

    customerId = customer.body.data.id;

    const product = await request(app)
      .post('/api/v1/inventory/products')
      .set('Authorization', `Bearer ${tokenA}`)
      .send({
        name: 'Isolation Product',
        sku: `ISO-${runId}`,
        costPrice: 50,
        sellingPrice: 100,
        currentStock: 10,
        gstRate: 0,
      })
      .expect(201);

    productId = product.body.data.id;

    expect(product.body.data.gstRate).toBe(0);

    const invoice = await request(app)
      .post('/api/v1/invoices')
      .set('Authorization', `Bearer ${tokenA}`)
      .send({
        customerId,
        items: [{
          productId,
          description: 'Isolation Product',
          quantity: 1,
          unitPrice: 100,
          gstRate: 0,
        }],
      })
      .expect(201);

    invoiceId = invoice.body.data.id;
    expect(invoice.body.data.grandTotal).toBe(100);
  });

  test.each([
    '/api/v1/dashboard/metrics',
    '/api/v1/customers',
    '/api/v1/invoices',
    '/api/v1/inventory/products',
    '/api/v1/analytics/kpi',
  ])('Rejects unauthenticated access to %s', async endpoint => {
    await request(app).get(endpoint).expect(401);
  });

  test('Rejects cross-account customer access', async () => {
    await request(app)
      .get(`/api/v1/customers/${customerId}`)
      .set('Authorization', `Bearer ${tokenB}`)
      .expect(404);
  });

  test('Rejects cross-account customer deletion', async () => {
    await request(app)
      .delete(`/api/v1/customers/${customerId}`)
      .set('Authorization', `Bearer ${tokenB}`)
      .expect(404);
  });

  test('Rejects cross-account invoice PDF access', async () => {
    await request(app)
      .get(`/api/v1/invoices/${invoiceId}/pdf`)
      .set('Authorization', `Bearer ${tokenB}`)
      .expect(404);
  });

  test('Rejects cross-account product access', async () => {
    await request(app)
      .get(`/api/v1/inventory/products/${productId}`)
      .set('Authorization', `Bearer ${tokenB}`)
      .expect(404);
  });

  test('Fresh user dashboard contains no other user financial data', async () => {
    const res = await request(app)
      .get('/api/v1/dashboard/metrics')
      .set('Authorization', `Bearer ${tokenB}`)
      .expect(200);

    for (const field of [
      'totalBusinessBalance',
      'sales',
      'expenses',
      'netProfit',
      'outstandingReceivables',
      'outstandingPayables',
    ]) {
      expect(res.body.data[field]).toBe(0);
    }
  });

  test('Original owner retains product and correct stock', async () => {
    const res = await request(app)
      .get(`/api/v1/inventory/products/${productId}`)
      .set('Authorization', `Bearer ${tokenA}`)
      .expect(200);

    expect(res.body.data.currentStock).toBe(9);
    expect(res.body.data.gstRate).toBe(0);
  });
});
