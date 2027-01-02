const KycRecordModel = require('../models/kycRecord.model');

function resolveKycStatus(userId) {
  const record = KycRecordModel.getRecord(userId);

  const statuses = {
    VERIFIED: 'VERIFIED',
    NOT_VERIFIED: 'NOT VERIFIED',
    IN_PROGRESS: 'IN_PROGRESS',
    PENDING_REVIEW: 'PENDING_REVIEW',
    FAILED: 'FAILED',
  };

  return statuses[record.kycStatus] || 'NOT VERIFIED';
}

const bcrypt = require('bcryptjs');
const UserModel = require('../models/user.model');
const OtpModel = require('../models/otp.model');
const OtpService = require('./otp.service');
const EmailService = require('./email.service');
const SmsService = require('./sms.service');
const TokenService = require('./token.service');
const DeviceModel = require('../models/device.model');
const config = require('../config/env.config');

const _businessStore = new Map();

class AuthService {
  /**
   * Check if an email address or mobile number is already registered
   */
  static async checkRegistered({ email, phone }) {
    const normalizedEmail = email ? email.toLowerCase().trim() : null;
    const formattedPhone = phone ? SmsService.formatToE164(phone) : null;

    if (!normalizedEmail && !formattedPhone && !phone) {
      const error = new Error('Either email or phone number is required.');
      error.statusCode = 400;
      throw error;
    }

    let existingByEmail = null;
    let existingByPhone = null;

    if (normalizedEmail) {
      existingByEmail = await UserModel.findByEmail(normalizedEmail);
    }
    if (formattedPhone || phone) {
      existingByPhone = await UserModel.findByPhone(formattedPhone || phone);
      // Demo seed account (Kishore, id: 1) must not block real users registering their mobile number
      if (existingByPhone && (existingByPhone.id === 1 || existingByPhone.email === 'kishore@enterprenex.com')) {
        if (!normalizedEmail || normalizedEmail !== 'kishore@enterprenex.com') {
          existingByPhone = null;
        }
      }
    }

    const isSameUser = existingByEmail && existingByPhone && (
      existingByEmail.id === existingByPhone.id ||
      existingByEmail.email?.toLowerCase() === existingByPhone.email?.toLowerCase()
    );

    // Email registration check:
    // If only email is being checked, any verified or password-bearing account is taken as registered.
    // If both email and phone are being checked together (registration flow), an account is only
    // considered already registered if it has completed password credentials (allowing in-progress
    // users who just verified email OTP to proceed with mobile OTP and account creation).
    const hasEmailPassword = Boolean(existingByEmail && (existingByEmail.password_hash || existingByEmail.passwordHash));
    const isEmailRegistered = Boolean(
      existingByEmail &&
      existingByEmail.status !== 'DELETED' &&
      (hasEmailPassword || (!formattedPhone && !phone && (existingByEmail.is_email_verified || existingByEmail.isEmailVerified)))
    );

    // Phone registration check:
    // A mobile collision only occurs if the phone number belongs to another user
    // who has completed registration with credentials or verified mobile under another account.
    let isPhoneRegistered = false;
    if (existingByPhone && existingByPhone.status !== 'DELETED') {
      const isCurrentEmail = normalizedEmail && existingByPhone.email?.toLowerCase() === normalizedEmail;
      if (!isCurrentEmail && !isSameUser) {
        const hasPhonePassword = Boolean(existingByPhone.password_hash || existingByPhone.passwordHash);
        const isPhoneVerified = Boolean(existingByPhone.is_mobile_verified || existingByPhone.isMobileVerified);
        if (hasPhonePassword || isPhoneVerified) {
          isPhoneRegistered = true;
        }
      }
    }

    if (isEmailRegistered || isPhoneRegistered) {
      const field = (isEmailRegistered && isPhoneRegistered) ? 'both' : (isEmailRegistered ? 'email' : 'phone');
      const error = new Error('This account is already registered.');
      error.statusCode = 409;
      error.code = 'ALREADY_REGISTERED';
      error.field = field;
      error.matchedEmail = Boolean(isEmailRegistered);
      error.matchedPhone = Boolean(isPhoneRegistered);
      error.isRegistered = true;
      throw error;
    }

    return {
      isRegistered: false,
    };
  }

  /**
   * Send OTP to user's email or mobile for registration/login
   */
  static async sendOtp({ email, phone, purpose = 'AUTH', _allowDeviceApproval = false }) {
    purpose = String(purpose).trim().toUpperCase();

    const allowedPurposes = _allowDeviceApproval
      ? ['AUTH', 'REGISTRATION', 'DEVICE_APPROVAL']
      : ['AUTH', 'REGISTRATION'];

    if (!allowedPurposes.includes(purpose)) {
      const error = new Error('Invalid authentication OTP purpose.');
      error.statusCode = 400;
      error.code = 'INVALID_OTP_PURPOSE';
      throw error;
    }

    const normalizedEmail = email ? email.toLowerCase().trim() : null;
    const formattedPhone = phone ? SmsService.formatToE164(phone) : null;
    if (normalizedEmail && formattedPhone) {
      const error = new Error('Request email and mobile OTP separately.');
      error.statusCode = 400;
      error.code = 'AMBIGUOUS_OTP_IDENTIFIER';
      throw error;
    }

    const identifier = normalizedEmail || formattedPhone;

    if (!identifier) {
      const error = new Error('Either email or phone number is required.');
      error.statusCode = 400;
      throw error;
    }

    if (phone && !SmsService.isValidE164(formattedPhone)) {
      const error = new Error('Invalid mobile phone number.');
      error.statusCode = 400;
      error.code = 'INVALID_PHONE_NUMBER';
      throw error;
    }

    // Check duplicate account if purpose is REGISTRATION
    if (purpose === 'REGISTRATION') {
      await this.checkRegistered({ email: normalizedEmail, phone: formattedPhone || phone });
    }

    // 1. Check if resend cooldown applies
    const cooldownCheck = await OtpService.checkResendCooldown(identifier, purpose);
    if (!cooldownCheck.allowed) {
      const error = new Error(`Please wait ${cooldownCheck.remainingSeconds} seconds before requesting a new OTP.`);
      error.statusCode = 429;
      error.code = 'COOLDOWN_ACTIVE';
      error.remainingSeconds = cooldownCheck.remainingSeconds;
      throw error;
    }

    // 2. Generate and store new hashed OTP
    const { otpId, rawOtp, expiryMinutes } = await OtpService.createAndStoreOtp(identifier, purpose);

    // 3. Dispatch OTP (if AUTH via mobile number and no SMS provider is configured, fall back to the verified email on that account)
    let fallbackEmail = null;
    if (
      formattedPhone &&
      purpose === 'AUTH' &&
      !SmsService.isSmsConfigured() &&
      process.env.NODE_ENV !== 'test'
    ) {
      const matchedUser = await UserModel.findByPhone(formattedPhone);
      if (matchedUser && matchedUser.email && (matchedUser.is_email_verified || matchedUser.isEmailVerified) && String(matchedUser.status).toUpperCase() === 'ACTIVE') {
        fallbackEmail = matchedUser.email.toLowerCase().trim();
      } else {
        await OtpModel.markAsUsed(otpId);
        const error = new Error('No active verified account found for this mobile number. Please sign in with your registered email address.');
        error.statusCode = 403;
        error.code = 'ACCOUNT_NOT_REGISTERED';
        throw error;
      }
    }

    const emailTarget = normalizedEmail || fallbackEmail;
    const [emailDispatched, smsDispatched] = await Promise.all([
      emailTarget
        ? Promise.resolve().then(() => EmailService.sendOtpEmail({
            email: emailTarget,
            otp: rawOtp,
            expiryMinutes,
            purpose,
          })).then(result => Boolean(result?.messageId))
            .catch(() => false)
        : Promise.resolve(false),

      (formattedPhone && !fallbackEmail)
        ? Promise.resolve().then(() => SmsService.sendOtpSms({
            phone: formattedPhone,
            otp: rawOtp,
            expiryMinutes,
          })).then(result => result?.success === true)
            .catch(() => false)
        : Promise.resolve(false),
    ]);

    if (!emailDispatched && !smsDispatched) {
      await OtpModel.deleteOtp(otpId);

      const error = new Error('Verification code could not be sent. Please try again later.');
      error.statusCode = 503;
      error.code = 'OTP_DELIVERY_FAILED';
      throw error;
    }

    let successMessage = 'Verification code generated.';
    if (fallbackEmail && emailDispatched) {
      successMessage = 'Verification code sent to your registered email address.';
    } else if (emailDispatched && smsDispatched) {
      successMessage = 'Verification code sent to your email and mobile.';
    } else if (emailDispatched) {
      successMessage = 'Verification code sent to your email.';
    } else if (smsDispatched) {
      successMessage = 'Verification code sent to your mobile.';
    } else {
      successMessage = 'Verification code dispatched to your account.';
    }

    const responseData = {
      email: normalizedEmail,
      phone: formattedPhone,
      message: successMessage,
      emailDispatched,
      smsDispatched,
      deliveryChannel: fallbackEmail ? 'email_fallback' : (normalizedEmail ? 'email' : 'sms'),
      expiryMinutes,
      cooldownSeconds: config.OTP.RESEND_COOLDOWN_SECONDS,
    };

    return responseData;
  }

  /**
   * Resend OTP to user's email or phone
   */
  static async resendOtp({ email, phone, purpose = 'AUTH' }) {
    return this.sendOtp({ email, phone, purpose });
  }

  /**
   * Register a new user and business, then dispatch email OTP
   */
  /**
   * Register a new user and business, then dispatch email OTP
   */
  static async register({
    name, businessName, email, phone, password,
    consentGiven = false, isAdult = null,
    emailVerificationProof, mobileVerificationProof = null,
  }) {
    const normalizedEmail = email ? email.toLowerCase().trim() : '';
    const normalizedPhone = phone ? SmsService.formatToE164(phone) : null;

    if (!normalizedEmail || !emailVerificationProof) {
      const error = new Error('Email verification is required.');
      error.statusCode = 400;
      error.code = 'VERIFICATION_REQUIRED';
      throw error;
    }

    if (!normalizedPhone || !SmsService.isValidE164(normalizedPhone)) {
      const error = new Error('Valid mobile phone number is required.');
      error.statusCode = 400;
      error.code = 'INVALID_PHONE_NUMBER';
      throw error;
    }

    let emailProof;
    let mobileProof = null;

    try {
      emailProof = TokenService.verifyRegistrationProof(
        emailVerificationProof, normalizedEmail, 'email'
      );

      if (mobileVerificationProof) {
        mobileProof = TokenService.verifyRegistrationProof(
          mobileVerificationProof, normalizedPhone, 'mobile'
        );
      }
    } catch (_) {
      const error = new Error('Invalid or expired registration verification proof.');
      error.statusCode = 400;
      error.code = 'INVALID_VERIFICATION_PROOF';
      throw error;
    }

    if (consentGiven !== true) {
      const error = new Error('Terms and Privacy Policy consent is required.');
      error.statusCode = 400;
      error.code = 'CONSENT_REQUIRED';
      throw error;
    }

    // Stop email or mobile already taken.
    await this.checkRegistered({ email: normalizedEmail, phone: normalizedPhone });
    const passwordHash = await bcrypt.hash(password, 10);

    const user = await UserModel.createVerifiedAccount({
      email: normalizedEmail,
      phone: normalizedPhone,
      name: name.trim(),
      passwordHash,
      emailProof,
      mobileProof,
      consentGiven,
      isAdult,
    });

    const business = {
      id: `biz_${Date.now()}`,
      userId: user.id,
      businessName: (businessName || `${name}'s Enterprises`).trim(),
      createdAt: new Date().toISOString(),
    };

    _businessStore.set(user.id, business);

    const accessToken = TokenService.signAccessToken(user);

    return {
      userId: user.id,
      email: user.email,
      businessName: business.businessName,
      user: {
        id: user.id,
        name: user.name,
        email: user.email,
        phone: user.phone,
        status: user.status,
        isEmailVerified: true,
        isMobileVerified: Boolean(mobileProof),
        kycTier: 'NOT VERIFIED',
        kycStatus: 'NOT VERIFIED',
      },
      accessToken,
      message: 'Account registered successfully.',
      requiresOtpVerification: false,
    };
  }

  /**
   * Verify 6-digit OTP and complete authentication
   */
  static async verifyOtp({
    email,
    phone,
    otp,
    purpose = 'AUTH',
    deviceId,
    deviceName,
    platform,
    devicePlatform,
    ipAddress,
    name,
    businessName,
    password,
  }) {
    purpose = String(purpose).trim().toUpperCase();

    if (!['AUTH', 'REGISTRATION'].includes(purpose)) {
      const error = new Error('Invalid authentication OTP purpose.');
      error.statusCode = 400;
      error.code = 'INVALID_OTP_PURPOSE';
      throw error;
    }

    const normalizedEmail = email ? email.toLowerCase().trim() : null;
    const formattedPhone = phone ? SmsService.formatToE164(phone) : null;
    if (normalizedEmail && formattedPhone) {
      const error = new Error('Verify email and mobile OTP separately.');
      error.statusCode = 400;
      error.code = 'AMBIGUOUS_OTP_IDENTIFIER';
      throw error;
    }

    if (phone && !SmsService.isValidE164(formattedPhone)) {
      const error = new Error('Invalid mobile phone number.');
      error.statusCode = 400;
      error.code = 'INVALID_PHONE_NUMBER';
      throw error;
    }

    const identifier = normalizedEmail || formattedPhone;
    const resolvedPlatform = platform || devicePlatform || 'android';

    if (!identifier) {
      const error = new Error('Either email or phone number is required.');
      error.statusCode = 400;
      throw error;
    }

    // Verify only the requested identifier and OTP purpose.
    const verifiedIdentifier = identifier;
    const verification = await OtpService.verifyOtp(
      verifiedIdentifier,
      otp,
      purpose
    );

    if (!verification.success) {
      const error = new Error(verification.message);
      error.statusCode = 400;
      error.code = verification.error;
      if (verification.remainingAttempts !== undefined) {
        error.remainingAttempts = verification.remainingAttempts;
      }
      throw error;
    }

    // Registration OTP proves identifier ownership only.
    // It must not create an account or issue an access token.
    if (String(purpose).trim().toUpperCase() === 'REGISTRATION') {
      const channel = normalizedEmail ? 'email' : 'mobile';

      return {
        verified: true,
        channel,
        identifier: verifiedIdentifier,
        verificationProof: TokenService.signRegistrationProof(
          verifiedIdentifier,
          channel
        ),
        expiresInSeconds: 900,
        message: 'Verification successful.',
      };
    }

    // AUTH OTP is exclusively for existing accounts.
    // When SMS gateway is unconfigured and AUTH OTP was sent to the account's verified email,
    // allow phone lookup matching an active email-verified user; otherwise require verified phone.
    let user = null;
    if (normalizedEmail) {
      user = await UserModel.findByEmail(normalizedEmail);
    } else {
      user = await UserModel.findByVerifiedPhone(formattedPhone);
      if (!user && !SmsService.isSmsConfigured() && process.env.NODE_ENV !== 'test') {
        const phoneMatched = await UserModel.findByPhone(formattedPhone);
        if (phoneMatched && (phoneMatched.is_email_verified || phoneMatched.isEmailVerified)) {
          user = phoneMatched;
        }
      }
    }

    if (!user) {
      const error = new Error('No eligible registered account found.');
      error.statusCode = 403;
      error.code = 'ACCOUNT_NOT_REGISTERED';
      throw error;
    }

    if (String(user.status).toUpperCase() !== 'ACTIVE') {
      const error = new Error('Account is not active.');
      error.statusCode = 403;
      error.code = 'ACCOUNT_NOT_ACTIVE';
      throw error;
    }

    // Login OTP must never create accounts or modify registration details.
    if (normalizedEmail) {
      await UserModel.setEmailVerified(user.id, true);
      user = await UserModel.findById(user.id);

      if (!user ||
          String(user.status).toUpperCase() !== 'ACTIVE' ||
          !(user.is_email_verified || user.isEmailVerified)) {
        const error = new Error('Account verification could not be confirmed.');
        error.statusCode = 403;
        throw error;
      }
    }

    user.isEmailVerified = Boolean(
      user.is_email_verified || user.isEmailVerified
    );

    user.isMobileVerified = Boolean(user.is_mobile_verified);

    await UserModel.updateLastLogin(user.id);

    // Multi-Device Permission Check
    if (deviceId) {
      const approvedDevices = (await DeviceModel.getDevicesByUser(user.id)).filter(d => d.status === 'APPROVED');

      if (approvedDevices.length === 0) {
        // First device: automatically authorized as primary device
        await DeviceModel.registerDevice({
          userId: user.id,
          deviceId,
          deviceName,
          platform: resolvedPlatform,
          ipAddress,
          status: 'APPROVED',
        });
      } else {
        const isCurrentApproved = approvedDevices.some(d => d.device_id === deviceId);
        if (isCurrentApproved) {
          await DeviceModel.registerDevice({
            userId: user.id,
            deviceId,
            deviceName,
            platform: resolvedPlatform,
            ipAddress,
            status: 'APPROVED',
          });
        } else {
          // Second / new device: requires approval from primary device
          const pendingRequests = await DeviceModel.getPendingRequestsForUser(user.id);
          let activeReq = pendingRequests.find(r => r.device_id === deviceId);

          if (!activeReq) {
            activeReq = await DeviceModel.createApprovalRequest({
              userId: user.id,
              deviceId,
              deviceName,
              platform: resolvedPlatform,
              ipAddress,
            });

            EmailService.sendDeviceApprovalAlertEmail({
              email: user.email,
              deviceName: activeReq.device_name,
              platform: activeReq.platform,
              ipAddress: activeReq.ip_address,
              verificationCode: activeReq.verification_code,
              time: activeReq.created_at,
            }).catch(e => console.warn('[Device Alert Email]', e.message));
          }

          return {
            requiresDeviceApproval: true,
            approvalRequestId: activeReq.id,
            deviceId,
            deviceName: activeReq.device_name,
            verificationCode: activeReq.verification_code,
            expiresAt: activeReq.expires_at,
            message: 'Login attempt detected from a new device. Permission is required from your primary device.',
          };
        }
      }
    }

    const business = _businessStore.get(user.id) || { businessName: 'My Enterprise' };

    // 3. Generate JWT Token
    const accessToken = TokenService.signAccessToken(user);

    const sanitizedUser = {
      id: user.id,
      email: user.email,
      name: user.name,
      fullName: user.name,
      businessName: business.businessName,
      phone: user.phone,
      mobileNumber: user.phone,
      isEmailVerified: Boolean(user.is_email_verified),
      isMobileVerified: Boolean(user.is_mobile_verified || user.isMobileVerified),
      kycTier: resolveKycStatus(user.id),
      kycStatus: resolveKycStatus(user.id),
      status: user.status || 'ACTIVE',
      lastLoginAt: user.last_login_at || new Date().toISOString(),
    };

    return {
      user: sanitizedUser,
      accessToken,
      tokenType: 'Bearer',
      message: 'OTP verified and logged in successfully',
    };
  }

  /**
   * Login with email and password
   */
  static async loginWithPassword({ identifier, password, deviceId, deviceName, platform, ipAddress }) {
    const cleanId = (identifier || '').trim();
    const isEmail = cleanId.includes('@');

    const user = isEmail
      ? await UserModel.findByEmail(cleanId.toLowerCase())
      : await UserModel.findByVerifiedPhone(
          SmsService.formatToE164(cleanId)
        );
    if (!user) {
      const error = new Error('Invalid email or password');
      error.statusCode = 401;
      throw error;
    }

    if (String(user.status).toUpperCase() !== 'ACTIVE') {
      const error = new Error('This account is not active. Please contact support.');
      error.statusCode = 403;
      throw error;
    }

    const storedHash = user.password_hash || user.passwordHash;
    if (!storedHash) {
      const error = new Error('No password set. Please verify email or reset password.');
      error.statusCode = 400;
      throw error;
    }

    let isMatch = false;
    if (storedHash.startsWith('$2a$') || storedHash.startsWith('$2b$') || storedHash.startsWith('$2y$')) {
      isMatch = await bcrypt.compare(password, storedHash);
    } else {
      // Legacy plain-text or custom hash migration
      if (password === storedHash) {
        isMatch = true;
        // Auto-upgrade to secure bcrypt hash
        const modernHash = await bcrypt.hash(password, 10);
        await UserModel.updateUserDetails(user.id, { passwordHash: modernHash });
      }
    }

    if (!isMatch) {
      const error = new Error('Invalid email or password');
      error.statusCode = 401;
      throw error;
    }

    const isVerified = Boolean(user.is_email_verified || user.isEmailVerified);

    if (!isVerified && process.env.ENFORCE_EMAIL_VERIFICATION === 'true') {
      try {
        await this.sendOtp({ email: user.email, purpose: 'AUTH' });
      } catch (e) {
        if (e.statusCode !== 429) throw e;
      }
      return {
        requiresOtpVerification: true,
        email: user.email,
        message: 'Your email address is not verified yet. A verification OTP has been sent.',
      };
    }

    // Multi-Device Permission Check
    if (deviceId) {
      const approvedDevices = (await DeviceModel.getDevicesByUser(user.id)).filter(d => d.status === 'APPROVED');

      if (approvedDevices.length === 0) {
        // First device: automatically authorized as primary device
        await DeviceModel.registerDevice({
          userId: user.id,
          deviceId,
          deviceName,
          platform,
          ipAddress,
          status: 'APPROVED',
        });
      } else {
        const isCurrentApproved = approvedDevices.some(d => d.device_id === deviceId);
        if (isCurrentApproved) {
          await DeviceModel.registerDevice({
            userId: user.id,
            deviceId,
            deviceName,
            platform,
            ipAddress,
            status: 'APPROVED',
          });
        } else {
          // Second / new device: requires approval from primary device
          const pendingRequests = await DeviceModel.getPendingRequestsForUser(user.id);
          let activeReq = pendingRequests.find(r => r.device_id === deviceId);

          if (!activeReq) {
            activeReq = await DeviceModel.createApprovalRequest({
              userId: user.id,
              deviceId,
              deviceName,
              platform,
              ipAddress,
            });

            EmailService.sendDeviceApprovalAlertEmail({
              email: user.email,
              deviceName: activeReq.device_name,
              platform: activeReq.platform,
              ipAddress: activeReq.ip_address,
              verificationCode: activeReq.verification_code,
              time: activeReq.created_at,
            }).catch(e => console.warn('[Device Alert Email]', e.message));
          }

          return {
            requiresDeviceApproval: true,
            approvalRequestId: activeReq.id,
            deviceId,
            deviceName: activeReq.device_name,
            verificationCode: activeReq.verification_code,
            expiresAt: activeReq.expires_at,
            message: 'Login attempt detected from a new device. Permission is required from your primary device.',
          };
        }
      }
    }

    await UserModel.updateLastLogin(user.id);
    const updatedUser = await UserModel.findById(user.id);
    const business = _businessStore.get(user.id) || { businessName: 'My Enterprise' };
    const accessToken = TokenService.signAccessToken(updatedUser);

    const sanitizedUser = {
      id: updatedUser.id,
      email: updatedUser.email,
      name: updatedUser.name,
      fullName: updatedUser.name,
      businessName: business.businessName,
      phone: updatedUser.phone,
      mobileNumber: updatedUser.phone,
      isEmailVerified: isVerified,
      isMobileVerified: Boolean(updatedUser.is_mobile_verified || updatedUser.isMobileVerified),
      kycTier: resolveKycStatus(updatedUser.id),
      kycStatus: resolveKycStatus(updatedUser.id),
      status: updatedUser.status,
      lastLoginAt: updatedUser.last_login_at,
    };

    return {
      user: sanitizedUser,
      accessToken,
      tokenType: 'Bearer',
    };
  }

  /**
   * Forgot Password - Send OTP to registered email/phone
   */
  static async forgotPassword({ email, identifier }) {
    const lookup = (identifier || email || '').trim();
    const isEmail = lookup.includes('@');

    const user = isEmail
      ? await UserModel.findByEmail(lookup)
      : await UserModel.findByVerifiedPhone(
          SmsService.formatToE164(lookup)
        );

    if (!user || String(user.status).toUpperCase() !== 'ACTIVE') {
      const error = new Error('No eligible account found.');
      error.statusCode = 404;
      throw error;
    }

    if (isEmail && !user.is_email_verified) {
      const error = new Error('Email verification required.');
      error.statusCode = 403;
      throw error;
    }

    const target = isEmail ? user.email : user.phone;

    const { otpId, rawOtp, expiryMinutes } =
      await OtpService.createAndStoreOtp(target, 'RESET_PASSWORD');

    let dispatched = false;

    try {
      if (isEmail) {
        const result = await EmailService.sendOtpEmail({
          email: target,
          otp: rawOtp,
          expiryMinutes,
          purpose: 'RESET_PASSWORD',
        });

        dispatched = Boolean(result?.messageId);
      } else {
        const result = await SmsService.sendOtpSms({
          phone: target,
          otp: rawOtp,
          expiryMinutes,
        });

        dispatched = result?.success === true;
      }
    } catch (_) {
      dispatched = false;
    }

    if (!dispatched) {
      await OtpModel.markAsUsed(otpId);

      const error = new Error('Reset code could not be sent.');
      error.statusCode = 503;
      error.code = 'OTP_DELIVERY_FAILED';
      throw error;
    }

    return {
      email: isEmail ? target : null,
      phone: isEmail ? null : target,
      expiryMinutes,
      cooldownSeconds: config.OTP.RESEND_COOLDOWN_SECONDS,
      message: 'Password reset verification code sent.',
    };
  }

  /**
   * Verify Reset OTP and generate temporary resetToken
   */
  static async verifyResetOtp({ email, identifier, otp }) {
    const lookup = (identifier || email || '').trim();
    const isEmail = lookup.includes('@');

    const user = isEmail
      ? await UserModel.findByEmail(lookup)
      : await UserModel.findByVerifiedPhone(
          SmsService.formatToE164(lookup)
        );

    if (!user || String(user.status).toUpperCase() !== 'ACTIVE') {
      const error = new Error('No eligible account found.');
      error.statusCode = 404;
      throw error;
    }

    if (isEmail && !user.is_email_verified) {
      const error = new Error('Email verification required.');
      error.statusCode = 403;
      throw error;
    }

    const target = isEmail ? user.email : user.phone;

    const verification = await OtpService.verifyOtp(
      target, otp, 'RESET_PASSWORD'
    );

    if (!verification.success) {
      const error = new Error(verification.message);
      error.statusCode = 400;
      error.code = verification.error;

      if (verification.remainingAttempts !== undefined) {
        error.remainingAttempts = verification.remainingAttempts;
      }

      throw error;
    }

    const resetToken = TokenService.signResetToken(user);

    return {
      success: true,
      message: 'OTP verified successfully.',
      email: isEmail ? target : null,
      phone: isEmail ? null : target,
      resetToken,
    };
  }

  /**
   * Reset Password with resetToken or OTP
   */
  static async resetPassword({ email, identifier, otp, resetToken, newPassword }) {
    const lookup = (identifier || email || '').trim();
    if (!lookup) {
      const error = new Error('Email or mobile number is required.');
      error.statusCode = 400;
      throw error;
    }

    const isEmail = lookup.includes('@');

    const user = isEmail
      ? await UserModel.findByEmail(lookup)
      : await UserModel.findByVerifiedPhone(
          SmsService.formatToE164(lookup)
        );

    if (user && (
        String(user.status).toUpperCase() !== 'ACTIVE' ||
        (isEmail && !user.is_email_verified)
    )) {
      const error = new Error('Account is not eligible for password recovery.');
      error.statusCode = 403;
      throw error;
    }
    if (!user) {
      const error = new Error('User not found');
      error.statusCode = 404;
      throw error;
    }

    const targetEmail = user.email;
    const targetPhone = user.phone;

    let decodedResetToken = null;

    // 1. Verify via resetToken OR direct OTP
    if (resetToken) {
      try {
        const decoded = await TokenService.verifyResetToken(resetToken);
        const tokenEmail = (decoded.email || '').toLowerCase().trim();
        const userEmail = (targetEmail || '').toLowerCase().trim();
        const isEmailMatch = tokenEmail && tokenEmail === userEmail;
        const isSubMatch = decoded.sub && String(decoded.sub) === String(user.id);

        if (!isEmailMatch || !isSubMatch) {
          const error = new Error('Reset token does not match the account.');
          error.statusCode = 400;
          throw error;
        }
        decodedResetToken = decoded;
      } catch (err) {
        const error = new Error(err.message || 'Invalid or expired reset token');
        error.statusCode = 400;
        throw error;
      }
    } else {
      const error = new Error(
        'Please verify your recovery OTP to obtain a reset token.'
      );
      error.statusCode = 400;
      error.code = 'RESET_TOKEN_REQUIRED';
      throw error;
    }

    // 2. Hash new password using bcrypt
    const passwordHash = await bcrypt.hash(newPassword, 10);
    if (decodedResetToken) {
      const TokenBlacklistModel = require('../models/tokenBlacklist.model');

      await TokenBlacklistModel.consumeResetTokenAndUpdatePassword({
        token: resetToken,
        userId: user.id,
        email: user.email,
        expiresAt: new Date(decodedResetToken.exp * 1000),
        passwordHash,
        expectedSessionVersion: Number(decodedResetToken.sessionVersion ?? 0),
      });
    }

    // 3. Invalidate any remaining OTPs for RESET_PASSWORD
    await OtpModel.invalidateAllForEmail(targetEmail, 'RESET_PASSWORD');
    if (targetPhone) {
      await OtpModel.invalidateAllForEmail(targetPhone, 'RESET_PASSWORD');
    }

    return {
      success: true,
      message: 'Password has been updated successfully. Please sign in with your new password.',
    };
  }

  /**
   * Change Password for authenticated user
   */
  static async changePassword({ userId, currentPassword, newPassword }) {
    if (!userId) {
      const error = new Error('Authentication required');
      error.statusCode = 401;
      throw error;
    }

    if (!currentPassword || !newPassword) {
      const error = new Error('Both current password and new password are required');
      error.statusCode = 400;
      throw error;
    }

    if (newPassword.length < 8) {
      const error = new Error('New password must be at least 8 characters long');
      error.statusCode = 400;
      throw error;
    }

    const user = await UserModel.findById(userId);
    if (!user || user.status === 'DELETED') {
      const error = new Error('User account not found');
      error.statusCode = 404;
      throw error;
    }

    const storedHash = user.password_hash || user.passwordHash;
    if (storedHash) {
      let isMatch = false;
      if (storedHash.startsWith('$2a$') || storedHash.startsWith('$2b$') || storedHash.startsWith('$2y$')) {
        isMatch = await bcrypt.compare(currentPassword, storedHash);
      } else {
        isMatch = currentPassword === storedHash;
      }
      if (!isMatch) {
        const error = new Error('Current password is incorrect');
        error.statusCode = 400;
        throw error;
      }
    }

    const newHash = await bcrypt.hash(newPassword, 10);
    await UserModel.updateUserDetails(user.id, { passwordHash: newHash });

    return {
      success: true,
      message: 'Password changed successfully',
    };
  }

  /**
   * Verify Account Password for authenticated user
   */
  static async verifyPassword({ userId, password }) {
    if (!userId) {
      const error = new Error('Authentication required');
      error.statusCode = 401;
      throw error;
    }

    if (!password) {
      const error = new Error('Password is required');
      error.statusCode = 400;
      throw error;
    }

    const user = await UserModel.findById(userId);
    if (!user || user.status === 'DELETED') {
      const error = new Error('User account not found');
      error.statusCode = 404;
      throw error;
    }

    const storedHash = user.password_hash || user.passwordHash;
    if (!storedHash) {
      const error = new Error(
        'Password verification unavailable. Please use verified account recovery.'
      );
      error.statusCode = 403;
      error.code = 'PASSWORD_NOT_CONFIGURED';
      throw error;
    }

    let isMatch = false;
    if (storedHash.startsWith('$2a$') || storedHash.startsWith('$2b$') || storedHash.startsWith('$2y$')) {
      isMatch = await bcrypt.compare(password, storedHash);
    } else {
      isMatch = password === storedHash;
    }

    if (!isMatch) {
      const error = new Error('Incorrect account password');
      error.statusCode = 400;
      throw error;
    }

    return {
      success: true,
      verified: true,
      message: 'Password verified successfully',
    };
  }

  /**
   * Get current authenticated user
   */
  static async getMe(userId) {
    const user = await UserModel.findById(userId);
    if (!user || user.status === 'DELETED') {
      const error = new Error('User not found or account has been deleted');
      error.statusCode = 404;
      throw error;
    }

    const business = _businessStore.get(user.id) || { businessName: 'My Enterprise' };
    const isVerified = Boolean(user.is_email_verified || user.isEmailVerified);

    return {
      id: user.id,
      email: user.email,
      name: user.name,
      fullName: user.name,
      businessName: business.businessName,
      phone: user.phone,
      mobileNumber: user.phone,
      isEmailVerified: isVerified,
      isMobileVerified: Boolean(user.is_mobile_verified || user.isMobileVerified),
      kycTier: resolveKycStatus(user.id),
      kycStatus: resolveKycStatus(user.id),
      status: user.status || 'ACTIVE',
      consentGiven: Boolean(user.consentGiven),
      consentTimestamp: user.consentTimestamp || null,
      isAdult: user.isAdult !== undefined ? Boolean(user.isAdult) : true,
      lastLoginAt: user.last_login_at,
    };
  }

  /**
   * Load the signed-in user for mobile verification
   */
  static async _getMobileVerificationUser(userId) {
    const user = await UserModel.findById(userId);
    if (!user || String(user.status).toUpperCase() !== 'ACTIVE') {
      const error = new Error('Active account not found.');
      error.statusCode = 404;
      throw error;
    }

    if (!SmsService.isValidE164(user.phone)) {
      const error = new Error('Add valid mobile number first.');
      error.statusCode = 400;
      error.code = 'INVALID_PHONE_NUMBER';
      throw error;
    }

    if (user.is_mobile_verified) {
      const error = new Error('This mobile number is already verified.');
      error.statusCode = 409;
      error.code = 'MOBILE_ALREADY_VERIFIED';
      throw error;
    }

    if (await UserModel.findByVerifiedPhone(user.phone)) {
      const error = new Error('This mobile number is verified on another account.');
      error.statusCode = 409;
      error.code = 'MOBILE_IN_USE';
      throw error;
    }

    // The code only works for this account and this number.
    return { user, identifier: `mobile:${user.id}:${user.phone}` };
  }

  /**
   * Send a code to the signed-in user's own mobile number
   */
  static async sendMobileVerification(userId) {
    const { user, identifier } = await this._getMobileVerificationUser(userId);
    const { otpId, rawOtp, expiryMinutes } =
      await OtpService.createAndStoreOtp(identifier, 'MOBILE_VERIFICATION');

    const result = await SmsService.sendOtpSms({ phone: user.phone, otp: rawOtp, expiryMinutes })
      .catch(() => null);

    if (result?.success !== true) {
      await OtpModel.deleteOtp(otpId);
      const error = new Error('The SMS could not be sent. Please try again later.');
      error.statusCode = 503;
      error.code = 'OTP_DELIVERY_FAILED';
      throw error;
    }

    return {
      message: 'Verification code sent to your mobile.',
      expiryMinutes,
      cooldownSeconds: config.OTP.RESEND_COOLDOWN_SECONDS,
    };
  }

  /**
   * Check the code and mark the signed-in user's mobile as verified
   */
  static async confirmMobileVerification(userId, otp) {
    const { user, identifier } = await this._getMobileVerificationUser(userId);
    const verification = await OtpService.verifyOtp(identifier, otp, 'MOBILE_VERIFICATION');

    if (!verification.success) {
      const error = new Error(verification.message);
      error.statusCode = 400;
      error.code = verification.error;
      throw error;
    }

    try {
      await UserModel.setMobileVerified(user.id, user.phone);
    } catch (err) {
      if (err.code !== 'ER_DUP_ENTRY') throw err;
      const error = new Error('This mobile number is verified on another account.');
      error.statusCode = 409;
      error.code = 'MOBILE_IN_USE';
      throw error;
    }

    return { message: 'Mobile number verified.', isMobileVerified: true };
  }

  /**
   * Logout user and revoke token
   */
  static async logout({ token, userId }) {
    if (token) {
      await TokenService.revokeToken(token, userId);
    }
    return { success: true, message: 'Logged out successfully' };
  }

  /**
   * Permanently delete/anonymize user account (In-app deletion flow)
   */
  static async deleteAccount(userId, token = null, otp = null) {
    const user = await UserModel.findById(userId);

    if (!user || user.status !== 'ACTIVE') {
      const error = new Error('Active account not found.');
      error.statusCode = 404;
      throw error;
    }

    if (typeof otp !== 'string' || !/^\d{6}$/.test(otp)) {
      const error = new Error(
        'Account deletion requires a valid email confirmation code.'
      );
      error.statusCode = 400;
      error.code = 'DELETION_OTP_REQUIRED';
      throw error;
    }

    return this.confirmDeletion({
      email: user.email,
      otp,
      expectedUserId: userId,
    });
  }

  /**
   * External web-based deletion request (Google Play Policy Compliance & DPDP Act Right to Erasure)
   */
  static async requestDeletion({ email, reason }) {
    const normalizedEmail =
      typeof email === 'string' ? email.toLowerCase().trim() : '';

    if (!normalizedEmail ||
        normalizedEmail.length > 255 ||
        !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalizedEmail)) {
      const error = new Error('Valid email address is required.');
      error.statusCode = 400;
      throw error;
    }

    const response = {
      message: 'If an eligible account exists, a confirmation code will be sent to its registered email.'
    };

    const user = await UserModel.findByEmail(normalizedEmail);

    if (!user ||
        user.status !== 'ACTIVE' ||
        !user.is_email_verified) {
      return response;
    }

    // Bind the deletion OTP to the account and session version.
    const purpose = 'ACCOUNT_DELETION';
    const identifier =
      `deletion:${user.id}:${Number(user.session_version || 0)}`;

    let challenge;

    try {
      challenge = await OtpService.createAndStoreOtp(
        identifier, purpose
      );
    } catch (error) {
      if (error.statusCode === 429 ||
          error.code === 'COOLDOWN_ACTIVE') {
        return response;
      }
      throw error;
    }

    let dispatched = false;

    try {
      const result = await EmailService.sendOtpEmail({
        email: user.email,
        otp: challenge.rawOtp,
        expiryMinutes: challenge.expiryMinutes,
        purpose,
      });

      dispatched = Boolean(result?.messageId);
    } catch (_) {
      dispatched = false;
    }

    if (!dispatched) {
      await OtpModel.markAsUsed(challenge.otpId);
    }

    return response;
  }

  /**
   * Confirm account deletion using an account-bound OTP.
   */
  static async confirmDeletion({ email, otp, expectedUserId = null }) {
    const normalizedEmail =
      typeof email === 'string' ? email.toLowerCase().trim() : '';

    const invalidCode = () => {
      const error = new Error('Invalid or expired deletion confirmation code.');
      error.statusCode = 400;
      error.code = 'INVALID_DELETION_CODE';
      return error;
    };

    if (!normalizedEmail ||
        typeof otp !== 'string' ||
        !/^\d{6}$/.test(otp)) {
      throw invalidCode();
    }

    const user = await UserModel.findByEmail(normalizedEmail);

    if (!user ||
        user.status !== 'ACTIVE' ||
        !user.is_email_verified ||
        (expectedUserId !== null &&
         String(user.id) !== String(expectedUserId))) {
      throw invalidCode();
    }

    const sessionVersion = Number(user.session_version || 0);
    const identifier = `deletion:${user.id}:${sessionVersion}`;

    const verification = await OtpService.verifyOtp(
      identifier,
      otp,
      'ACCOUNT_DELETION'
    );

    if (!verification.success) {
      throw invalidCode();
    }

    await UserModel.deactivateForDeletion({
      userId: user.id,
      email: normalizedEmail,
      sessionVersion,
    });

    _businessStore.delete(user.id);

    return {
      message: 'Account access has been disabled. Remaining data erasure is subject to the applicable retention process.'
    };
  }

  /**
   * Submit KYC Verification via tokenized reference (No raw Aadhaar storage)
   */
  static async submitKyc(userId) {
    const error = new Error(
      'Legacy KYC verification is disabled. Please use the supported KYC verification flow.'
    );

    error.statusCode = 410;
    error.code = 'LEGACY_KYC_DISABLED';
    throw error;
  }

  /**
   * Check status of a device approval request (polled by pending device)
   */
  static async checkDeviceApprovalStatus(requestId) {
    const req = await DeviceModel.getApprovalRequest(requestId);
    if (!req) {
      const error = new Error('Approval request not found');
      error.statusCode = 404;
      throw error;
    }

    if (req.status === 'APPROVED') {
      const user = await UserModel.findById(req.user_id);
      if (!user) {
        const error = new Error('User not found');
        error.statusCode = 404;
        throw error;
      }
      const accessToken = TokenService.signAccessToken(user);
      const business = _businessStore.get(user.id) || { businessName: 'My Enterprise' };

      return {
        status: 'APPROVED',
        message: 'Device approved successfully! Access granted.',
        accessToken,
        tokenType: 'Bearer',
        user: {
          id: user.id,
          email: user.email,
          name: user.name,
          fullName: user.name,
          businessName: business.businessName,
          phone: user.phone,
          status: user.status || 'ACTIVE',
        },
      };
    }

    if (req.status === 'REJECTED') {
      return {
        status: 'REJECTED',
        message: 'Access denied. The account owner rejected this device.',
      };
    }

    if (req.status === 'EXPIRED') {
      return {
        status: 'EXPIRED',
        message: 'Device approval request expired. Please try logging in again.',
      };
    }

    return {
      status: 'PENDING',
      message: 'Waiting for permission from your primary device.',
      verificationCode: req.verification_code,
      expiresAt: req.expires_at,
    };
  }

  /**
   * Find pending approval request where the client can recieve the code.
   */
  static async _getApprovalOwner(approvalRequestId) {
    const req = await DeviceModel.getApprovalRequest(approvalRequestId);
    if (!req || req.status !== 'PENDING') {
      const error = new Error('This login request is expired. Please try again.');
      error.statusCode = 400;
      throw error;
    }

    const user = await UserModel.findById(req.user_id);
    if (!user || user.status === 'DELETED') {
      const error = new Error('User not found.');
      error.statusCode = 404;
      throw error;
    }

    // For phone only accounts
    const hasRealEmail = user.email && !user.email.endsWith('@enxmoney.local');
    return {
      user, contact: hasRealEmail ? { email: user.email } : {phone: user.phone}
    };
  }

  /**
   * Sending code through email for approval of a new device
   */
  static async sendDeviceApprovalOtp(approvalRequestId) {
    const { contact } = await this._getApprovalOwner(approvalRequestId);
    const result = await this.sendOtp({ ...contact, purpose: 'DEVICE_APPROVAL', _allowDeviceApproval: true });
    return {
      message: contact.email ? 'Verification code sent to the registered email' : 'A verification code is sent to the registered phone',
      expiryMinutes: result.expiryMinutes,
      cooldownSeconds: result.cooldownSeconds,
    };
  }

  /**
   * Verify the code and approve the request
   */
  static async verifyDeviceApprovalOtp({ approvalRequestId, otp }) {
    const {contact} = await this._getApprovalOwner(approvalRequestId);
    const identifier = contact.email || SmsService.formatToE164(contact.phone);

    const verification = await OtpService.verifyOtp(identifier, otp, 'DEVICE_APPROVAL');
    if (!verification.success) {
      const error = new Error(verification.message);
      error.statusCode = 400;
      error.code = verification.error;
      throw error;
    };

    await DeviceModel.resolveApprovalRequest(approvalRequestId, 'APPROVED');
    return this.checkDeviceApprovalStatus(approvalRequestId);
  }

  /**
   * Get pending device approval requests for user (viewed by primary device)
   */
  static async getPendingDeviceApprovals(userId) {
    return DeviceModel.getPendingRequestsForUser(userId);
  }

  /**
   * Approve a pending device request
   */
  static async approveDevice(userId, requestId) {
    const req = await DeviceModel.getApprovalRequest(requestId);
    if (!req || req.user_id !== userId) {
      const error = new Error('Approval request not found or unauthorized');
      error.statusCode = 404;
      throw error;
    }

    const resolved = await DeviceModel.resolveApprovalRequest(requestId, 'APPROVED');
    return {
      success: true,
      status: 'APPROVED',
      message: `Device '${req.device_name}' approved successfully.`,
      request: resolved,
    };
  }

  /**
   * Reject a pending device request
   */
  static async rejectDevice(userId, requestId) {
    const req = await DeviceModel.getApprovalRequest(requestId);
    if (!req || req.user_id !== userId) {
      const error = new Error('Approval request not found or unauthorized');
      error.statusCode = 404;
      throw error;
    }

    const resolved = await DeviceModel.resolveApprovalRequest(requestId, 'REJECTED');
    return {
      success: true,
      status: 'REJECTED',
      message: `Device '${req.device_name}' access rejected.`,
      request: resolved,
    };
  }

  /**
   * Get all registered devices for user
   */
  static async getUserDevices(userId) {
    return DeviceModel.getDevicesByUser(userId);
  }

  /**
   * Revoke/remove a registered device
   */
  static async revokeDevice(userId, deviceId) {
    await DeviceModel.removeDevice(userId, deviceId);
    return {
      success: true,
      message: 'Device revoked successfully.',
    };
  }
}

module.exports = AuthService;
