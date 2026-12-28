const request = require('supertest');
const app = require('../src/app');
const TokenService = require('../src/services/token.service');
const FinanceProfileModel = require('../src/models/financeProfile.model');

describe('Bank OTP provider security', () => {
  afterEach(() => jest.restoreAllMocks());

  test.each([
    '/api/v1/bank/send-otp',
    '/api/v1/bank/verify-otp',
  ])('Unauthenticated request rejected: %s', async endpoint => {
    const res = await request(app).post(endpoint).send({});
    expect(res.status).toBe(401);
  });

  const cases = [
    ['/api/v1/bank/send-otp', {}],
    ['/api/v1/bank/send-otp', { accountNumber: '123' }],
    ['/api/v1/bank/send-otp', {
      accountNumber: '123456789012',
      ifsc: 'TEST0001234'
    }],
    ['/api/v1/bank/verify-otp', {}],
    ['/api/v1/bank/verify-otp', {
      transactionId: 'qa-test',
      otp: '123'
    }],
    ['/api/v1/bank/verify-otp', {
      transactionId: 'qa-test',
      otp: '123456'
    }],
    ['/api/v1/bank/verify-otp', {
      transactionId: 'qa-test',
      otp: '654321'
    }],
  ];

  test.each(cases)(
    'Unverified bank operation is blocked: %s',
    async (endpoint, payload) => {
      jest.spyOn(TokenService, 'verifyAccessToken')
        .mockResolvedValue({
          sub: 'qa-bank-user',
          role: 'user',
        });

      const sendOtp = jest.spyOn(
        FinanceProfileModel, 'sendAccountLinkingOtp'
      );

      const verifyOtp = jest.spyOn(
        FinanceProfileModel, 'verifyAndLinkBankAccount'
      );

      const res = await request(app)
        .post(endpoint)
        .set('Authorization', 'Bearer qa-bank-token')
        .send(payload);

      expect(res.status).toBe(501);
      expect(res.body.success).toBe(false);
      expect(sendOtp).not.toHaveBeenCalled();
      expect(verifyOtp).not.toHaveBeenCalled();
    }
  );
});
