const request = require('supertest');
const app = require('../src/app');
const TokenService = require('../src/services/token.service');
const FinanceProfileModel = require('../src/models/financeProfile.model');

describe('Bank provider security regression', () => {
  const endpoints = [
    ['post', '/api/v1/bank/initiate-consent'],
    ['post', '/api/v1/bank/complete-consent'],
    ['get', '/api/v1/bank/setu-webview'],
    ['post', '/api/v1/bank/send-otp'],
    ['post', '/api/v1/bank/verify-otp'],
  ];

  afterEach(() => jest.restoreAllMocks());

  test.each(endpoints)(
    'Rejects unauthenticated %s %s',
    async (method, endpoint) => {
      const res = await request(app)[method](endpoint);
      expect(res.status).toBe(401);
    }
  );

  test.each(endpoints)(
    'Blocks unverified provider operation %s %s',
    async (method, endpoint) => {
      jest.spyOn(TokenService, 'verifyAccessToken')
        .mockResolvedValue({
          sub: 'qa-bank-user',
          role: 'user',
        });

      const res = await request(app)[method](endpoint)
        .set('Authorization', 'Bearer qa-bank-token');

      expect(res.status).toBe(501);
      expect(res.body.success).toBe(false);
    }
  );

  test('Unverified consent cannot create a bank account', async () => {
    jest.spyOn(TokenService, 'verifyAccessToken')
      .mockResolvedValue({
        sub: 'qa-bank-user',
        role: 'user',
      });

    const createAccount = jest.spyOn(
      FinanceProfileModel, 'createAccount'
    );

    const res = await request(app)
      .post('/api/v1/bank/complete-consent')
      .set('Authorization', 'Bearer qa-bank-token')
      .send({ consentId: 'unverified-qa-consent' });

    expect(res.status).toBe(501);
    expect(createAccount).not.toHaveBeenCalled();
  });
});
