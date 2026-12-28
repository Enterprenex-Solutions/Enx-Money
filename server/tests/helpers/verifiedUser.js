const bcrypt = require('bcryptjs');
const UserModel = require('../../src/models/user.model');
const TokenService = require('../../src/services/token.service');
const SmsService = require('../../src/services/sms.service');
const db = require('../../src/config/db.config');

async function createVerifiedTestUser({
  name = 'Test User',
  email,
  phone,
  phoneNumber,
  password = 'TestPassword123!',
}) {
  if (process.env.NODE_ENV !== 'test') {
    throw new Error('Test fixture cannot run outside test environment');
  }

  if (db.isConnected()) {
    throw new Error('This fixture is restricted to in-memory tests');
  }

  const normalizedEmail = email.toLowerCase().trim();
  const normalizedPhone = SmsService.formatToE164(
    phone || phoneNumber
  );

  if (!SmsService.isValidE164(normalizedPhone)) {
    throw new Error('Invalid test phone number');
  }

  const user = await UserModel.create({
    name,
    email: normalizedEmail,
    phone: normalizedPhone,
    passwordHash: await bcrypt.hash(password, 10),
    isEmailVerified: true,
  });

  await UserModel.setMobileVerified(user.id, normalizedPhone);

  const verifiedUser = await UserModel.findById(user.id);

  if (!verifiedUser ||
      !verifiedUser.is_email_verified ||
      !verifiedUser.is_mobile_verified) {
    throw new Error('Verified test fixture creation failed');
  }

  return {
    user: verifiedUser,
    accessToken: TokenService.signAccessToken(verifiedUser),
  };
}

module.exports = { createVerifiedTestUser };
