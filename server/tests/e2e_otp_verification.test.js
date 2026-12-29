const { randomUUID } = require('crypto');
const AuthService = require('../src/services/auth.service');
const OtpService = require('../src/services/otp.service');
const OtpModel = require('../src/models/otp.model');
const UserModel = require('../src/models/user.model');
const TokenService = require('../src/services/token.service');
const { hashValue } = require('../src/utils/crypto.util');
const {
  createVerifiedTestUser
} = require('./helpers/verifiedUser');

describe('E2E OTP Verification & Security Suite', () => {
  const runId = randomUUID();
  const email = `otp_${runId}@example.test`;

  let activeOtpCode;
  let registrationProof;

  test('1. Registration requires independent verification proofs', async () => {
    await expect(AuthService.register({
      name: 'Test User',
      email,
      phone: '+919111100096',
      password: 'SecurePassword123!',
    })).rejects.toMatchObject({
      statusCode: 400,
      code: 'VERIFICATION_REQUIRED',
    });

    const { rawOtp } = await OtpService.createAndStoreOtp(
      email, 'REGISTRATION'
    );

    activeOtpCode = rawOtp;

    const record = await OtpModel.getLatestActiveOtp(
      email, 'REGISTRATION'
    );

    expect(record).toBeTruthy();
    expect(record.attempts).toBe(0);
    expect(record.is_used).toBeFalsy();
    expect(record.otp_hash).not.toBe(rawOtp);
  });

  test('2. Incorrect OTP is rejected', async () => {
    const wrongOtp = activeOtpCode === '000000'
      ? '111111'
      : '000000';

    await expect(AuthService.verifyOtp({
      email,
      otp: wrongOtp,
      purpose: 'REGISTRATION',
    })).rejects.toMatchObject({
      code: 'INVALID_CODE',
    });
  });

  test('3. Registration OTP returns proof without access token', async () => {
    const result = await AuthService.verifyOtp({
      email,
      otp: activeOtpCode,
      purpose: 'REGISTRATION',
    });

    expect(result.verified).toBe(true);
    expect(result.channel).toBe('email');
    expect(result.accessToken).toBeUndefined();
    expect(result.user).toBeUndefined();

    registrationProof = result.verificationProof;
    expect(registrationProof).toBeTruthy();

    await expect(
      TokenService.verifyAccessToken(registrationProof)
    ).rejects.toThrow();

    expect(await UserModel.findByEmail(email)).toBeFalsy();
  });

  test('4. Consumed OTP cannot be reused', async () => {
    await expect(AuthService.verifyOtp({
      email,
      otp: activeOtpCode,
      purpose: 'REGISTRATION',
    })).rejects.toMatchObject({
      statusCode: 400,
    });
  });

  test('5. Existing verified account can authenticate through AUTH OTP', async () => {
    const loginEmail = `login_${runId}@example.test`;

    const { user } = await createVerifiedTestUser({
      name: 'OTP Login User',
      email: loginEmail,
      phone: '+919111100096',
      password: 'SecurePassword123!',
    });

    const { rawOtp } = await OtpService.createAndStoreOtp(
      loginEmail, 'AUTH'
    );

    const result = await AuthService.verifyOtp({
      email: loginEmail,
      otp: rawOtp,
      purpose: 'AUTH',
    });

    expect(result.accessToken).toBeTruthy();
    expect(result.user.id).toBe(user.id);
    expect(result.user.isEmailVerified).toBe(true);
    expect(result.user.kycTier).toBe('NOT VERIFIED');
  });

  test('6. Expired OTP is rejected', async () => {
    const expiredEmail = `expired_${runId}@example.test`;

    await OtpModel.createOtp({
      email: expiredEmail,
      otpHash: await hashValue('123456'),
      purpose: 'AUTH',
      expiresAt: new Date(Date.now() - 1000),
    });

    await expect(AuthService.verifyOtp({
      email: expiredEmail,
      otp: '123456',
      purpose: 'AUTH',
    })).rejects.toMatchObject({
      code: 'EXPIRED',
    });
  });

  test('7. OTP create & verify succeed in production/development in-memory resilience mode without MySQL', async () => {
    const prevEnv = process.env.NODE_ENV;
    const resEmail = `resilience_${runId}@example.test`;
    try {
      process.env.NODE_ENV = 'production';
      const { rawOtp } = await OtpService.createAndStoreOtp(resEmail, 'AUTH');
      expect(rawOtp).toMatch(/^\d{6}$/);

      const verified = await OtpService.verifyOtp(resEmail, rawOtp, 'AUTH');
      expect(verified.success).toBe(true);
    } finally {
      process.env.NODE_ENV = prevEnv;
    }
  });

  test('8. AUTH OTP login works cleanly in resilience mode via verified email and token verification', async () => {
    const loginEmail = `otplogin_${runId}@example.test`;
    const { user } = await createVerifiedTestUser({
      name: 'OTP Signin User',
      email: loginEmail,
      phone: '+919440829762',
      password: 'SecurePassword123!',
    });

    const prevEnv = process.env.NODE_ENV;
    try {
      process.env.NODE_ENV = 'production';
      const { rawOtp } = await OtpService.createAndStoreOtp(loginEmail, 'AUTH');
      const authRes = await AuthService.verifyOtp({
        email: loginEmail,
        otp: rawOtp,
        purpose: 'AUTH',
      });
      expect(authRes.accessToken).toBeTruthy();
      expect(authRes.user.id).toBe(user.id);

      const decoded = await TokenService.verifyAccessToken(authRes.accessToken);
      expect(decoded.sub).toBe(user.id);
    } finally {
      process.env.NODE_ENV = prevEnv;
    }
  });
});
