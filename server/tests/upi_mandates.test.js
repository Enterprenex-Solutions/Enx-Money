const request = require('supertest');
const app = require('../src/app');
const TokenService = require('../src/services/token.service');
const FinanceProfileModel = require('../src/models/financeProfile.model');

const QA_USER_ID = 'qa-upi-reviewer';

beforeEach(() => {
  jest.spyOn(TokenService, 'verifyAccessToken')
    .mockResolvedValue({ sub: QA_USER_ID, role: 'user' });
});

afterEach(() => jest.restoreAllMocks());

describe('UPI Bank Account Linking & AutoPay Mandates API Suite', () => {
  let challengeId;
  let testAccountId;
  let createdMandateId;

  describe('Step 1: 2-Factor OTP SMS Verification & SIM Binding Flow', () => {
    it('Initiates UPI Bank Linking and dispatches OTP SMS challenge', async () => {
      const res = await request(app)
        .post('/api/finance/upi/initiate-link')
        .set('Authorization', 'Bearer qa-test-token')
        .send({
          bankName: 'HDFC Bank',
          mobileNumber: '+919876543210',
        });

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.data.challengeId).toBeDefined();
      expect(res.body.data.bankName).toBe('HDFC Bank');
      expect(res.body.data.mobileNumber).toBe('+919876543210');

      challengeId = res.body.data.challengeId;
    });

    it('Rejects invalid OTP during verification with descriptive message', async () => {
      const res = await request(app)
        .post('/api/finance/upi/verify-otp')
        .set('Authorization', 'Bearer qa-test-token')
        .send({
          challengeId,
          otp: '000000',
          bankName: 'HDFC Bank',
          mobileNumber: '+919876543210',
        });

      expect(res.status).toBe(400);
      expect(res.body.success).toBe(false);
      expect(res.body.message).toContain('Invalid OTP code entered');
    });

    it('Fails verification when challenge session is nonexistent', async () => {
      const res = await request(app)
        .post('/api/finance/upi/verify-otp')
        .set('Authorization', 'Bearer qa-test-token')
        .send({
          challengeId: 'nonexistent_session',
          otp: '123456',
        });

      expect(res.status).toBe(400);
      expect(res.body.success).toBe(false);
      expect(res.body.message).toContain('Verification session expired');
    });

    it('Confirms UPI bank account linking and creates default VPA', async () => {
      const res = await request(app)
        .post('/api/finance/upi/confirm-link')
        .set('Authorization', 'Bearer qa-test-token')
        .send({
          bankName: 'HDFC Bank',
          accountNumber: 'XXXXXXXXXXXX3210',
          accountNumberLast4: '3210',
          ifsc: 'HDFC0003210',
          accountType: 'Savings',
          accountHolderName: 'Revanth V',
          vpa: '9876543210@hdfcbank',
          isDefault: true,
          balance: 68500.0,
        });

      expect(res.status).toBe(201);
      expect(res.body.success).toBe(true);
      expect(res.body.data.id).toBeDefined();
      expect(res.body.data.bankName).toBe('HDFC Bank');
      expect(res.body.data.isUpiLinked).toBe(true);
      expect(res.body.data.vpa).toBe('9876543210@hdfcbank');

      testAccountId = res.body.data.id;
    });

    it('Rejects local UPI PIN registration', async () => {
      const res = await request(app)
        .post('/api/finance/upi/setup-pin')
        .set('Authorization', 'Bearer qa-test-token')
        .send({ accountId: testAccountId });

      expect(res.status).toBe(501);
      expect(res.body.success).toBe(false);
      expect(res.body.message).toContain('authorized payment provider');
    });

    it('Rejects unsupported UPI PIN setup requests', async () => {
      const res = await request(app)
        .post('/api/finance/upi/setup-pin')
        .set('Authorization', 'Bearer qa-test-token')
        .send({ accountId: testAccountId });

      expect(res.status).toBe(501);
      expect(res.body.success).toBe(false);
      expect(res.body.message).toContain('authorized payment provider');
    });
  });

  describe('Step 2: UPI AutoPay & Recurring Mandate System', () => {
    it('Fetches active and existing mandates', async () => {
      const res = await request(app)
        .get('/api/finance/mandates')
        .set('Authorization', 'Bearer qa-test-token');

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(Array.isArray(res.body.data)).toBe(true);
      expect(Array.isArray(res.body.data)).toBe(true);
    });

    it('Rejects AutoPay creation without a payment provider', async () => {
      const res = await request(app)
        .post('/api/finance/mandates')
        .set('Authorization', 'Bearer qa-test-token')
        .send({
          name: 'Monthly Office Cloud Server',
          frequency: 'Monthly',
          maxLimit: 3500.0,
          startDate: '2026-10-01',
          endDate: '2028-10-01',
          isUntilCancelled: true,
          sourceAccountId: testAccountId,
          sourceBankName: 'HDFC Bank',
          vpa: 'enxmoney@bank',
        });

      expect(res.status).toBe(501);
      expect(res.body.success).toBe(false);

      // Explicit legacy local fixture for ownership/status tests.
      // This is not provider-authorized recurring payment creation.
      const fixture = await FinanceProfileModel.createMandate(
        QA_USER_ID,
        {
          name: 'QA Legacy Mandate',
          maxLimit: 100,
          sourceAccountId: testAccountId
        }
      );

      createdMandateId = fixture.id;
    });

    it('Pauses an active mandate with 1-tap status update', async () => {
      const res = await request(app)
        .patch(`/api/finance/mandates/${createdMandateId}/status`)
        .set('Authorization', 'Bearer qa-test-token')
        .send({ status: 'Paused' });

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.data.status).toBe('Paused');
    });

    it('Resumes a paused mandate back to Active status', async () => {
      const res = await request(app)
        .patch(`/api/finance/mandates/${createdMandateId}/status`)
        .set('Authorization', 'Bearer qa-test-token')
        .send({ status: 'Active' });

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.data.status).toBe('Active');
    });

    it('Revokes / cancels an active AutoPay mandate', async () => {
      const res = await request(app)
        .delete(`/api/finance/mandates/${createdMandateId}`)
        .set('Authorization', 'Bearer qa-test-token');

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.message).toContain('revoked successfully');
    });
  });
});
