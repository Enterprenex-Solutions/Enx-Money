const express = require('express');
const request = require('supertest');
const TokenService = require('../src/services/token.service');
const FinanceProfileModel = require('../src/models/financeProfile.model');

const app = express();
app.use(express.json());
app.use('/finance', require('../src/routes/finance.routes'));
app.use('/upi', require('../src/routes/upi.routes'));

describe('Banking provider security', () => {
  afterEach(() => jest.restoreAllMocks());

  test.each([
    ['get', '/finance/accounts'],
    ['get', '/finance/mandates'],
    ['get', '/upi/handles'],
    ['post', '/finance/upi/setup-pin'],
    ['post', '/finance/mandates'],
  ])('rejects unauthenticated %s %s', async (method, path) => {
    const result = await request(app)[method](path);
    expect(result.status).toBe(401);
    expect(result.body.success).not.toBe(true);
  });

  test('rejects invalid authentication', async () => {
    jest.spyOn(TokenService, 'verifyAccessToken')
      .mockRejectedValue(new Error('Invalid token'));

    const result = await request(app)
      .get('/finance/accounts')
      .set('Authorization', 'Bearer invalid-test-token');

    expect(result.status).toBe(401);
  });

  test.each([
    '/finance/upi/setup-pin',
    '/finance/mandates',
  ])('disables unsupported local payment flow %s', async path => {
    jest.spyOn(TokenService, 'verifyAccessToken')
      .mockResolvedValue({ sub: 'qa-user', role: 'user' });

    const result = await request(app)
      .post(path)
      .set('Authorization', 'Bearer mock-test-token')
      .send({});

    expect(result.status).toBe(501);
    expect(result.body.success).toBe(false);
  });

  test('model cannot configure a local UPI PIN', async () => {
    await expect(FinanceProfileModel.setupUpiPin())
      .rejects.toThrow('authorized payment providers');
  });
});
