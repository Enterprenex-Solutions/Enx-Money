const { randomUUID } = require('crypto');
const db = require('../src/config/db.config');
const AuthService = require('../src/services/auth.service');
const OtpService = require('../src/services/otp.service');
const UserModel = require('../src/models/user.model');
const TokenService = require('../src/services/token.service');
const EmailService = require('../src/services/email.service');
const SmsService = require('../src/services/sms.service');
const bcrypt = require('bcryptjs');

const runId = randomUUID().replace(/-/g, '');
const email = `otp_${runId}@example.test`;
const phone = '+1555' + String(
  Math.floor(Math.random() * 10000000)
).padStart(7, '0');

const password = 'SecureTestPassword123!';
const newPassword = 'UpdatedTestPassword456!';
const delivered = new Map();

let emailProof;
let mobileProof;
let registeredUser;

beforeAll(async () => {
  if (
    process.env.NODE_ENV !== 'test' ||
    process.env.DB_NAME !== 'enx_auth_test' ||
    process.env.DB_HOST !== '127.0.0.1' ||
    process.env.DB_PORT !== '13307' ||
    process.env.DATABASE_URL
  ) {
    throw new Error('Unsafe integration test configuration');
  }

  await db.initDb();
  expect(db.isConnected()).toBe(true);

  const [rows] = await db.getPool().query(
    'SELECT DATABASE() AS db_name'
  );
  expect(rows[0].db_name).toBe('enx_auth_test');

  jest.spyOn(EmailService, 'sendOtpEmail')
    .mockImplementation(async ({ email, otp }) => {
      delivered.set(email, otp);
      return { messageId: 'MOCK_EMAIL' };
    });

  jest.spyOn(SmsService, 'sendOtpSms')
    .mockImplementation(async ({ phone, otp }) => {
      delivered.set(phone, otp);
      return { success: true };
    });
});

afterAll(async () => {
  jest.restoreAllMocks();
  if (db.isConnected()) {
    await db.getPool().end();
  }
});

describe('MySQL authentication security integration', () => {

  test('Reject registration without dual proofs', async () => {
    await expect(AuthService.register({
      name: 'Integration Test User',
      email,
      phone,
      password,
    })).rejects.toMatchObject({
      statusCode: 400,
      code: 'VERIFICATION_REQUIRED',
    });
  });

  test('Email registration OTP is dispatched and verified', async () => {
    await AuthService.sendOtp({
      email,
      purpose: 'REGISTRATION',
    });

    const otp = delivered.get(email);
    expect(otp).toMatch(/^\d{6}$/);

    const wrongOtp = otp === '000000' ? '111111' : '000000';

    await expect(AuthService.verifyOtp({
      email,
      otp: wrongOtp,
      purpose: 'REGISTRATION',
    })).rejects.toMatchObject({ code: 'INVALID_CODE' });

    const result = await AuthService.verifyOtp({
      email,
      otp,
      purpose: 'REGISTRATION',
    });

    expect(result.verified).toBe(true);
    expect(result.channel).toBe('email');
    expect(result.accessToken).toBeUndefined();
    expect(result.verificationProof).toBeTruthy();

    emailProof = result.verificationProof;
  });

  test('Consumed email OTP cannot be reused', async () => {
    await expect(AuthService.verifyOtp({
      email,
      otp: delivered.get(email),
      purpose: 'REGISTRATION',
    })).rejects.toMatchObject({
      statusCode: 400,
    });
  });

  test('Mobile OTP produces independent registration proof', async () => {
    await AuthService.sendOtp({
      phone,
      purpose: 'REGISTRATION',
    });

    const result = await AuthService.verifyOtp({
      phone,
      otp: delivered.get(phone),
      purpose: 'REGISTRATION',
    });

    expect(result.channel).toBe('mobile');
    expect(result.verified).toBe(true);
    expect(result.accessToken).toBeUndefined();

    mobileProof = result.verificationProof;
    expect(mobileProof).toBeTruthy();
  });

  test('Registration proof cannot authorize API access', async () => {
    await expect(
      TokenService.verifyAccessToken(emailProof)
    ).rejects.toThrow();
  });

  test('Swapped email and mobile proofs are rejected', async () => {
    await expect(AuthService.register({
      name: 'Integration Test User',
      email,
      phone,
      password,
      emailVerificationProof: mobileProof,
      mobileVerificationProof: emailProof,
    })).rejects.toMatchObject({
      code: 'INVALID_VERIFICATION_PROOF',
    });
  });

  test('Concurrent registration consumes proofs only once', async () => {
    const payload = {
      name: 'Integration Test User',
      businessName: 'Integration Test Business',
      email,
      phone,
      password,
      consentGiven: true,
      consentGiven: true,
      emailVerificationProof: emailProof,
      mobileVerificationProof: mobileProof,
    };

    const results = await Promise.allSettled([
      AuthService.register(payload),
      AuthService.register(payload),
    ]);

    const successes = results.filter(r => r.status === 'fulfilled');
    const failures = results.filter(r => r.status === 'rejected');

    expect(successes).toHaveLength(1);
    expect(failures).toHaveLength(1);
    expect(failures[0].reason.statusCode).toBe(409);

    registeredUser = successes[0].value.user;

    expect(registeredUser.isEmailVerified).toBe(true);
    expect(registeredUser.isMobileVerified).toBe(true);
    expect(registeredUser.kycStatus).toBe('NOT VERIFIED');

    const stored = await UserModel.findByEmail(email);

    expect(stored.id).toBe(registeredUser.id);
    expect(Boolean(stored.is_email_verified)).toBe(true);
    expect(Boolean(stored.is_mobile_verified)).toBe(true);

    expect(await bcrypt.compare(
      password, stored.password_hash
    )).toBe(true);
  });

  test('Email and mobile password login work', async () => {
    for (const identifier of [email, phone]) {
      const result = await AuthService.loginWithPassword({
        identifier,
        password,
      });

      expect(result.accessToken).toBeTruthy();
      expect(result.user.id).toBe(registeredUser.id);
    }
  });

  test('Unverified mobile cannot authenticate', async () => {
    const pool = db.getPool();

    await pool.query(
      'UPDATE users SET is_mobile_verified = FALSE WHERE id = ?',
      [registeredUser.id]
    );

    try {
      await expect(AuthService.loginWithPassword({
        identifier: phone,
        password,
      })).rejects.toMatchObject({ statusCode: 401 });
    } finally {
      await pool.query(
        'UPDATE users SET is_mobile_verified = TRUE WHERE id = ?',
        [registeredUser.id]
      );
    }
  });

  test('Different country code cannot authenticate by suffix matching', async () => {
    const wrongPhone = '+91' + phone.slice(-10);

    await expect(AuthService.loginWithPassword({
      identifier: wrongPhone,
      password,
    })).rejects.toMatchObject({ statusCode: 401 });
  });

  test('Incorrect password is rejected for verified mobile', async () => {
    await expect(AuthService.loginWithPassword({
      identifier: phone,
      password: 'IncorrectPassword123!',
    })).rejects.toMatchObject({ statusCode: 401 });
  });

  test('Unknown account cannot authenticate using AUTH OTP', async () => {
    const unknownEmail = `unknown_${runId}@example.test`;

    await AuthService.sendOtp({
      email: unknownEmail,
      purpose: 'AUTH',
    });

    await expect(AuthService.verifyOtp({
      email: unknownEmail,
      otp: delivered.get(unknownEmail),
      purpose: 'AUTH',
    })).rejects.toMatchObject({
      code: 'ACCOUNT_NOT_REGISTERED',
    });

    expect(
      await UserModel.findByEmail(unknownEmail)
    ).toBeFalsy();
  });

  test('Concurrent OTP verification succeeds only once', async () => {
    const target = `concurrent_${runId}@example.test`;

    const { rawOtp } = await OtpService.createAndStoreOtp(
      target, 'REGISTRATION'
    );

    const results = await Promise.all(
      Array.from({ length: 5 }, () =>
        OtpService.verifyOtp(target, rawOtp, 'REGISTRATION')
      )
    );

    expect(results.filter(r => r.success)).toHaveLength(1);
  });

  test('Password recovery uses OTP and atomic reset token', async () => {
    await AuthService.forgotPassword({ email });

    const verified = await AuthService.verifyResetOtp({
      email,
      otp: delivered.get(email),
    });

    expect(verified.resetToken).toBeTruthy();

    const payload = {
      email,
      resetToken: verified.resetToken,
      newPassword,
    };

    const results = await Promise.allSettled([
      AuthService.resetPassword(payload),
      AuthService.resetPassword(payload),
    ]);

    expect(
      results.filter(r => r.status === 'fulfilled')
    ).toHaveLength(1);

    expect(
      results.filter(r => r.status === 'rejected')
    ).toHaveLength(1);

    await expect(
      AuthService.resetPassword(payload)
    ).rejects.toThrow();

    await expect(AuthService.loginWithPassword({
      identifier: email,
      password,
    })).rejects.toMatchObject({ statusCode: 401 });

    const result = await AuthService.loginWithPassword({
      identifier: email,
      password: newPassword,
    });

    expect(result.accessToken).toBeTruthy();
  });

  test('Password reset revokes old access and independent reset tokens', async () => {
    const TS = require('../src/services/token.service');

    const before = await UserModel.findByEmail(email);

    const oldAccess = TS.signAccessToken(before);
    const resetA = TS.signResetToken(before);
    const resetB = TS.signResetToken(before);

    const replacementPassword = 'FinalSecurePassword789!';

    await expect(TS.verifyAccessToken(oldAccess)).resolves.toBeTruthy();

    const results = await Promise.allSettled(
      [resetA, resetB].map(resetToken =>
        AuthService.resetPassword({
          email,
          resetToken,
          newPassword: replacementPassword,
        })
      )
    );

    expect(results.filter(r => r.status === 'fulfilled')).toHaveLength(1);
    expect(results.filter(r => r.status === 'rejected')).toHaveLength(1);

    const after = await UserModel.findByEmail(email);

    expect(Number(after.session_version))
      .toBe(Number(before.session_version) + 1);

    await expect(TS.verifyAccessToken(oldAccess)).rejects.toThrow();
    await expect(TS.verifyResetToken(resetA)).rejects.toThrow();
    await expect(TS.verifyResetToken(resetB)).rejects.toThrow();

    const login = await AuthService.loginWithPassword({
      identifier: email,
      password: replacementPassword,
    });

    await expect(
      TS.verifyAccessToken(login.accessToken)
    ).resolves.toBeTruthy();
  });

  test('Inactive account access token is rejected', async () => {
    const TS = require('../src/services/token.service');
    const user = await UserModel.findByEmail(email);
    const token = TS.signAccessToken(user);

    await db.getPool().execute(
      "UPDATE users SET status = 'DELETED' WHERE id = ?",
      [user.id]
    );

    try {
      await expect(TS.verifyAccessToken(token)).rejects.toThrow();
    } finally {
      await db.getPool().execute(
        "UPDATE users SET status = 'ACTIVE' WHERE id = ?",
        [user.id]
      );
    }
  });


  test('Security questions persist in MySQL and support HTTP password recovery', async () => {
    const request = require('supertest');
    const app = require('../src/app');

    const user = await UserModel.findByEmail(email);
    const oldAccess = TokenService.signAccessToken(user);

    const questions = [
      { questionId: 'q1', answer: 'Test Alice' },
      { questionId: 'q2', answer: 'Test Blue' },
      { questionId: 'q3', answer: 'Test School' },
    ];

    await request(app)
      .post('/api/auth/security-questions/setup')
      .set('Authorization', `Bearer ${oldAccess}`)
      .send({ questions })
      .expect(200);

    const [rows] = await db.getPool().execute(
      'SELECT security_questions FROM users WHERE id = ?',
      [user.id]
    );

    const stored = typeof rows[0].security_questions === 'string'
      ? JSON.parse(rows[0].security_questions)
      : rows[0].security_questions;

    expect(stored).toHaveLength(3);

    for (let i = 0; i < questions.length; i++) {
      expect(stored[i].answerHash).toBeTruthy();

      expect(await bcrypt.compare(
        questions[i].answer.toLowerCase(),
        stored[i].answerHash
      )).toBe(true);

      expect(stored[i]).not.toHaveProperty('answer');
    }

    const fetched = await request(app)
      .post('/api/auth/security-questions/get-for-user')
      .send({ identifier: email })
      .expect(200);

    expect(fetched.body.data.questions).toHaveLength(3);

    for (const q of fetched.body.data.questions) {
      expect(q).not.toHaveProperty('answerHash');
      expect(q).not.toHaveProperty('answer');
    }

    const wrongAnswers = questions.map(q => ({
      ...q,
      answer: 'IncorrectAnswer',
    }));

    for (let i = 0; i < 5; i++) {
      await request(app)
        .post('/api/auth/security-questions/verify')
        .send({
          identifier: i % 2 === 0 ? email : phone,
          answers: wrongAnswers,
        })
        .expect(i === 4 ? 429 : 400);
    }

    await request(app)
      .post('/api/auth/security-questions/verify')
      .send({ identifier: phone, answers: questions })
      .expect(429);

    // Simulate lockout expiry in isolated test database.
    await db.getPool().execute(
      `UPDATE security_recovery_attempts
       SET locked_until = DATE_SUB(NOW(), INTERVAL 1 MINUTE)
       WHERE user_id = ?`,
      [user.id]
    );

    const verified = await request(app)
      .post('/api/auth/security-questions/verify')
      .send({ identifier: email, answers: questions })
      .expect(200);

    const resetToken = verified.body.data.resetToken;
    expect(resetToken).toBeTruthy();

    const recoveryPassword = 'RecoveredPassword987!';

    await request(app)
      .post('/api/auth/reset-password')
      .send({
        email,
        resetToken,
        newPassword: recoveryPassword,
      })
      .expect(200);

    await request(app)
      .get('/api/auth/me')
      .set('Authorization', `Bearer ${oldAccess}`)
      .expect(401);

    const login = await request(app)
      .post('/api/auth/login')
      .send({
        identifier: email,
        password: recoveryPassword,
      })
      .expect(200);

    expect(login.body.data.accessToken).toBeTruthy();

    await db.getPool().execute(
      'DELETE FROM security_recovery_attempts WHERE user_id = ?',
      [user.id]
    );
  });


  test('Registration consent and timestamp persist in MySQL', async () => {
    const consentEmail = `consent_${runId}@example.test`;
    const consentPhone = '+1556' + phone.slice(-7);

    await AuthService.register({
      name: 'Consent Test User',
      email: consentEmail,
      phone: consentPhone,
      password,
      consentGiven: true,
      isAdult: true,
      emailVerificationProof:
        TokenService.signRegistrationProof(consentEmail, 'email'),
      mobileVerificationProof:
        TokenService.signRegistrationProof(consentPhone, 'mobile'),
    });

    const [rows] = await db.getPool().execute(
      `SELECT consent_given, consent_timestamp, is_adult
       FROM users WHERE email = ?`,
      [consentEmail]
    );

    expect(rows).toHaveLength(1);
    expect(Number(rows[0].consent_given)).toBe(1);
    expect(rows[0].consent_timestamp).toBeTruthy();
    expect(Number(rows[0].is_adult)).toBe(1);
  });


  test('Registration rejects missing or invalid explicit consent', async () => {
    const targetEmail = `no_consent_${runId}@example.test`;
    const targetPhone = '+1557' + phone.slice(-7);

    const payload = {
      name: 'Consent Rejection Test',
      email: targetEmail,
      phone: targetPhone,
      password,
      emailVerificationProof:
        TokenService.signRegistrationProof(targetEmail, 'email'),
      mobileVerificationProof:
        TokenService.signRegistrationProof(targetPhone, 'mobile'),
    };

    for (const consentGiven of [undefined, false, 'true']) {
      await expect(AuthService.register({
        ...payload,
        consentGiven,
      })).rejects.toMatchObject({
        statusCode: 400,
        code: 'CONSENT_REQUIRED',
      });
    }

    expect(await UserModel.findByEmail(targetEmail)).toBeFalsy();

    const result = await AuthService.register({
      ...payload,
      consentGiven: true,
    });

    expect(result.accessToken).toBeTruthy();
  });


  test('Complete dual OTP registration through HTTP', async () => {
    const request = require('supertest');
    const app = require('../src/app');

    const targetEmail = `http_${runId}@example.test`;
    const validator = require('validator');
    let targetPhone;

    for (let attempt = 0; attempt < 100; attempt++) {
      const suffix = String(
        Math.floor(Math.random() * 10000000)
      ).padStart(7, '0');

      const candidate = '+1558' + suffix;

      if (!validator.isMobilePhone(
        candidate, 'any', { strictMode: false }
      )) {
        continue;
      }

      const rows = await db.query(
        'SELECT id FROM users WHERE phone = ? LIMIT 1',
        [candidate]
      );

      if (rows.length === 0) {
        targetPhone = candidate;
        break;
      }
    }

    if (!targetPhone) {
      throw new Error('Could not allocate a valid test phone number');
    }

    const proofs = {};

    for (const [channel, identifier] of [
      ['email', targetEmail],
      ['phone', targetPhone],
    ]) {
      const sent = await request(app)
        .post('/api/auth/send-otp')
        .send({
          [channel]: identifier,
          purpose: 'REGISTRATION',
        });

      if (sent.status !== 200) {
        console.error('OTP dispatch failure:', {
          channel,
          status: sent.status,
          message: sent.body.message,
          code: sent.body.code,
        });
      }

      expect(sent.status).toBe(200);

      expect(delivered.get(identifier)).toMatch(/^\d{6}$/);

      const verified = await request(app)
        .post('/api/auth/verify-otp')
        .send({
          [channel]: identifier,
          otp: delivered.get(identifier),
          purpose: 'REGISTRATION',
        })
        .expect(200);

      expect(verified.body.data.verificationProof).toBeTruthy();
      expect(verified.body.data.accessToken).toBeUndefined();
      expect(verified.body.data.token).toBeUndefined();

      proofs[channel] = verified.body.data.verificationProof;
    }

    const payload = {
      name: 'HTTP Registration Test',
      email: targetEmail,
      phone: targetPhone,
      password,
      consentGiven: true,
      emailVerificationProof: proofs.email,
      mobileVerificationProof: proofs.phone,
    };

    const registered = await request(app)
      .post('/api/auth/register')
      .send(payload)
      .expect(201);

    const token = registered.body.data.accessToken;

    expect(token).toBeTruthy();
    expect(registered.body.data.user.isEmailVerified).toBe(true);
    expect(registered.body.data.user.isMobileVerified).toBe(true);

    const profile = await request(app)
      .get('/api/auth/me')
      .set('Authorization', `Bearer ${token}`)
      .expect(200);

    expect(profile.body.data.email).toBe(targetEmail);

    await request(app)
      .post('/api/auth/register')
      .send(payload)
      .expect(409);
  });

  test('Direct OTP password reset is rejected without reset token', async () => {
    const request = require('supertest');
    const app = require('../src/app');

    const before = await UserModel.findByEmail(email);

    await request(app)
      .post('/api/auth/reset-password')
      .send({
        email,
        otp: '123456',
        newPassword: 'UnauthorizedChange123!',
      })
      .expect(400);

    const after = await UserModel.findByEmail(email);

    expect(after.password_hash).toBe(before.password_hash);
    expect(after.session_version).toBe(before.session_version);
  });

});


describe('Account deletion security integration', () => {
  let accountA;
  let accountB;
  let deletionOtp;
  let oldToken;

  async function createDeletionFixture() {
    const id = randomUUID();
    const email = `delete_${id}@example.test`;

    await db.query(
      `INSERT INTO users
       (id, email, name, password_hash, status,
        is_email_verified, session_version)
       VALUES (?, ?, ?, ?, 'ACTIVE', TRUE, 0)`,
      [
        id,
        email,
        'Deletion Security Test',
        await bcrypt.hash('LocalTestPassword123!', 10),
      ]
    );

    return UserModel.findById(id);
  }

  beforeAll(async () => {
    accountA = await createDeletionFixture();
    accountB = await createDeletionFixture();
    oldToken = TokenService.signAccessToken(accountA);
  });

  test('Public request does not delete account without OTP', async () => {
    await AuthService.requestDeletion({
      email: accountA.email,
    });

    deletionOtp = delivered.get(accountA.email);

    expect(deletionOtp).toMatch(/^\d{6}$/);

    const user = await UserModel.findById(accountA.id);
    expect(user.status).toBe('ACTIVE');
    expect(user.password_hash).toBeTruthy();
  });

  test('Unknown email receives the same generic response', async () => {
    const existing = await AuthService.requestDeletion({
      email: accountA.email,
    });

    const unknown = await AuthService.requestDeletion({
      email: `${randomUUID()}@example.test`,
    });

    expect(unknown).toEqual(existing);
  });

  test('Incorrect deletion OTP is rejected', async () => {
    const wrongOtp = deletionOtp === '000000'
      ? '111111'
      : '000000';

    await expect(
      AuthService.confirmDeletion({
        email: accountA.email,
        otp: wrongOtp,
      })
    ).rejects.toMatchObject({
      statusCode: 400,
    });

    expect(
      (await UserModel.findById(accountA.id)).status
    ).toBe('ACTIVE');
  });

  test('Deletion OTP cannot be used against another account', async () => {
    await expect(
      AuthService.confirmDeletion({
        email: accountB.email,
        otp: deletionOtp,
      })
    ).rejects.toMatchObject({
      statusCode: 400,
    });

    expect(
      (await UserModel.findById(accountB.id)).status
    ).toBe('ACTIVE');
  });

  test('Authenticated deletion without OTP is rejected', async () => {
    await expect(
      AuthService.deleteAccount(accountA.id, oldToken)
    ).rejects.toMatchObject({
      code: 'DELETION_OTP_REQUIRED',
    });
  });

  test('Valid OTP deactivates account and invalidates sessions', async () => {
    await AuthService.confirmDeletion({
      email: accountA.email,
      otp: deletionOtp,
    });

    const deleted = await UserModel.findById(accountA.id);

    expect(deleted.status).toBe('DELETED');
    expect(deleted.password_hash).toBeNull();
    expect(Number(deleted.session_version)).toBe(
      Number(accountA.session_version) + 1
    );

    await expect(
      TokenService.verifyAccessToken(oldToken)
    ).rejects.toThrow();

    await expect(
      AuthService.confirmDeletion({
        email: accountA.email,
        otp: deletionOtp,
      })
    ).rejects.toMatchObject({
      statusCode: 400,
    });

    expect(
      (await UserModel.findById(accountB.id)).status
    ).toBe('ACTIVE');
  });

  test('Expired deletion OTP cannot deactivate account', async () => {
    const user = await createDeletionFixture();

    await AuthService.requestDeletion({ email: user.email });

    await db.query(
      `UPDATE otps SET expires_at = DATE_SUB(NOW(), INTERVAL 1 MINUTE)
       WHERE email = ? AND purpose = 'ACCOUNT_DELETION'`,
      [`deletion:${user.id}:0`]
    );

    await expect(AuthService.confirmDeletion({
      email: user.email,
      otp: delivered.get(user.email),
    })).rejects.toMatchObject({
      statusCode: 400,
    });

    expect(
      (await UserModel.findById(user.id)).status
    ).toBe('ACTIVE');
  });

  test('AUTH OTP cannot authorize account deletion', async () => {
    const user = await createDeletionFixture();

    const challenge = await OtpService.createAndStoreOtp(
      user.email, 'AUTH'
    );

    await expect(AuthService.confirmDeletion({
      email: user.email,
      otp: challenge.rawOtp,
    })).rejects.toMatchObject({
      statusCode: 400,
    });

    expect(
      (await UserModel.findById(user.id)).status
    ).toBe('ACTIVE');
  });

  test('Failed email delivery invalidates deletion OTP', async () => {
    const user = await createDeletionFixture();

    EmailService.sendOtpEmail.mockRejectedValueOnce(
      new Error('Simulated email delivery failure')
    );

    await AuthService.requestDeletion({
      email: user.email,
    });

    const rows = await db.query(
      `SELECT is_used FROM otps
       WHERE email = ? AND purpose = 'ACCOUNT_DELETION'`,
      [`deletion:${user.id}:0`]
    );

    expect(rows).toHaveLength(1);
    expect(Number(rows[0].is_used)).toBe(1);

    expect(
      (await UserModel.findById(user.id)).status
    ).toBe('ACTIVE');
  });

  test('Concurrent deletion confirmation succeeds only once', async () => {
    const user = await createDeletionFixture();

    await AuthService.requestDeletion({
      email: user.email,
    });

    const payload = {
      email: user.email,
      otp: delivered.get(user.email),
    };

    const results = await Promise.allSettled([
      AuthService.confirmDeletion(payload),
      AuthService.confirmDeletion(payload),
    ]);

    expect(
      results.filter(r => r.status === 'fulfilled')
    ).toHaveLength(1);

    expect(
      results.filter(r => r.status === 'rejected')
    ).toHaveLength(1);

    const deleted = await UserModel.findById(user.id);

    expect(deleted.status).toBe('DELETED');
    expect(Number(deleted.session_version)).toBe(1);
  });


  test('Database failure rolls back account deactivation', async () => {
    const user = await createDeletionFixture();
    const token = TokenService.signAccessToken(user);

    await AuthService.requestDeletion({
      email: user.email,
    });

    const pool = db.getPool();
    const connection = await pool.getConnection();
    const originalQuery = connection.query.bind(connection);

    const querySpy = jest.spyOn(connection, 'query')
      .mockImplementation(async (sql, params) => {
        if (String(sql).includes(
          'DELETE FROM user_devices'
        )) {
          throw new Error('Simulated transaction failure');
        }

        return originalQuery(sql, params);
      });

    const connectionSpy = jest.spyOn(pool, 'getConnection')
      .mockResolvedValueOnce(connection);

    try {
      await expect(
        AuthService.confirmDeletion({
          email: user.email,
          otp: delivered.get(user.email),
        })
      ).rejects.toThrow('Simulated transaction failure');
    } finally {
      querySpy.mockRestore();
      connectionSpy.mockRestore();
    }

    const after = await UserModel.findById(user.id);

    expect(after.status).toBe('ACTIVE');
    expect(after.password_hash).toBe(user.password_hash);
    expect(after.session_version).toBe(user.session_version);

    await expect(
      TokenService.verifyAccessToken(token)
    ).resolves.toBeTruthy();
  });

  test('Account closure removes device and OTP records', async () => {
    const user = await createDeletionFixture();

    await db.query(
      `INSERT INTO user_devices
       (id, user_id, device_id, status)
       VALUES (?, ?, ?, 'APPROVED')`,
      [randomUUID(), user.id, 'local-test-device']
    );

    await db.query(
      `INSERT INTO security_recovery_attempts
       (user_id, failed_attempts)
       VALUES (?, 2)`,
      [user.id]
    );

    await OtpService.createAndStoreOtp(
      user.email, 'AUTH'
    );

    await AuthService.requestDeletion({
      email: user.email,
    });

    await AuthService.confirmDeletion({
      email: user.email,
      otp: delivered.get(user.email),
    });

    for (const table of [
      'user_devices',
      'device_approval_requests',
      'security_recovery_attempts',
    ]) {
      const rows = await db.query(
        `SELECT * FROM ${table} WHERE user_id = ?`,
        [user.id]
      );

      expect(rows).toHaveLength(0);
    }

    const otps = await db.query(
      `SELECT * FROM otps
       WHERE email = ? OR email LIKE ?`,
      [user.email, `deletion:${user.id}:%`]
    );

    expect(otps).toHaveLength(0);

    const locks = await db.query(
      `SELECT * FROM otp_locks
       WHERE identifier = ? OR identifier LIKE ?`,
      [user.email, `deletion:${user.id}:%`]
    );

    expect(locks).toHaveLength(0);
  });


  test('Complete public account deletion through HTTP', async () => {
    const request = require('supertest');
    const app = require('../src/app');
    const user = await createDeletionFixture();
    const token = TokenService.signAccessToken(user);

    const requested = await request(app)
      .post('/api/users/request-deletion')
      .send({ email: user.email })
      .expect(200);

    expect(requested.body.success).toBe(true);

    expect(
      (await UserModel.findById(user.id)).status
    ).toBe('ACTIVE');

    const otp = delivered.get(user.email);
    expect(otp).toMatch(/^\d{6}$/);

    const wrongOtp = otp === '000000'
      ? '111111'
      : '000000';

    await request(app)
      .post('/api/users/confirm-deletion')
      .send({ email: user.email, otp: wrongOtp })
      .expect(400);

    const confirmed = await request(app)
      .post('/api/users/confirm-deletion')
      .send({ email: user.email, otp })
      .expect(200);

    expect(confirmed.body.success).toBe(true);

    expect(
      (await UserModel.findById(user.id)).status
    ).toBe('DELETED');

    await request(app)
      .get('/api/auth/me')
      .set('Authorization', `Bearer ${token}`)
      .expect(401);
  });

  test('Authenticated HTTP deletion requires valid OTP', async () => {
    const request = require('supertest');
    const app = require('../src/app');
    const user = await createDeletionFixture();
    const token = TokenService.signAccessToken(user);

    await request(app)
      .delete('/api/users/account')
      .expect(401);

    await request(app)
      .delete('/api/users/account')
      .set('Authorization', `Bearer ${token}`)
      .expect(400);

    expect(
      (await UserModel.findById(user.id)).status
    ).toBe('ACTIVE');

    await AuthService.requestDeletion({
      email: user.email,
    });

    const confirmed = await request(app)
      .delete('/api/users/account')
      .set('Authorization', `Bearer ${token}`)
      .send({ otp: delivered.get(user.email) })
      .expect(200);

    expect(confirmed.body.success).toBe(true);

    expect(
      (await UserModel.findById(user.id)).status
    ).toBe('DELETED');

    await request(app)
      .get('/api/auth/me')
      .set('Authorization', `Bearer ${token}`)
      .expect(401);
  });


  test('Account closure preserves financial records', async () => {
    const user = await createDeletionFixture();

    const customerId = randomUUID();
    const invoiceId = randomUUID();

    await db.query(
      `INSERT INTO customers
       (id, user_id, name, phone, current_balance)
       VALUES (?, ?, ?, ?, ?)`,
      [customerId, user.id, 'Test Customer', '0000000000', 1000]
    );

    await db.query(
      `INSERT INTO invoices
       (id, user_id, invoice_number, invoice_date,
        customer_id, customer_name, taxable_total,
        grand_total, balance_due)
       VALUES (?, ?, ?, CURRENT_DATE, ?, ?, ?, ?, ?)`,
      [
        invoiceId,
        user.id,
        `TEST-${invoiceId}`,
        customerId,
        'Test Customer',
        1000,
        1000,
        1000,
      ]
    );

    await AuthService.requestDeletion({
      email: user.email,
    });

    await AuthService.confirmDeletion({
      email: user.email,
      otp: delivered.get(user.email),
    });

    const customers = await db.query(
      'SELECT * FROM customers WHERE id = ? AND user_id = ?',
      [customerId, user.id]
    );

    const invoices = await db.query(
      'SELECT * FROM invoices WHERE id = ? AND user_id = ?',
      [invoiceId, user.id]
    );

    expect(customers).toHaveLength(1);
    expect(invoices).toHaveLength(1);
    expect(Number(customers[0].current_balance)).toBe(1000);
    expect(Number(invoices[0].grand_total)).toBe(1000);
    expect(Number(invoices[0].balance_due)).toBe(1000);

    expect(
      (await UserModel.findById(user.id)).status
    ).toBe('DELETED');
  });

});
