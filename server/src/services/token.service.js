const jwt = require('jsonwebtoken');
const config = require('../config/env.config');
const TokenBlacklistModel = require('../models/tokenBlacklist.model');
const db = require('../config/db.config');

async function validateSessionVersion(decoded) {
  if (!db.isConnected()) {
    for (const u of db.inMemoryStore.users.values()) {
      if (String(u.id) === String(decoded.sub)) {
        if (String(u.status || '').toUpperCase() !== 'ACTIVE') {
          throw new Error('Account inactive or unavailable');
        }
        if (Number(decoded.sessionVersion ?? 0) !== Number(u.session_version ?? 0)) {
          throw new Error('Session revoked. Please log in again.');
        }
        return;
      }
    }
    return;
  }

  const rows = await db.query(
    'SELECT status, session_version FROM users WHERE id = ? LIMIT 1',
    [decoded.sub]
  );

  const user = rows[0];

  if (!user || user.status !== 'ACTIVE') {
    throw new Error('Account inactive or unavailable');
  }

  if (Number(decoded.sessionVersion ?? 0) !== Number(user.session_version)) {
    throw new Error('Session revoked. Please log in again.');
  }
}


class TokenService {
  /**
   * Generate a JWT access token for an authenticated user
   */
  static signAccessToken(user) {
    const crypto = require('crypto');
    const payload = {
      sub: user.id || user.sub,
      email: user.email,
      name: user.name,
      role: user.role || 'user',
      purpose: 'ACCESS',
      sessionVersion: Number(user.session_version || 0),
      status: user.status || 'active',
      jti: crypto.randomUUID ? crypto.randomUUID() : Math.random().toString(36).substring(2),
    };

    return jwt.sign(payload, config.JWT.SECRET, {
      expiresIn: config.JWT.EXPIRES_IN,
    });
  }

  static generateAccessToken(user) {
    return this.signAccessToken(user);
  }

  static generateTokens(user) {
    const accessToken = this.signAccessToken(user);
    return { accessToken };
  }

  /**
   * Verify a JWT token string
   */
  static async verifyAccessToken(token) {
    // 1. Check if blacklisted
    const isBlacklisted = await TokenBlacklistModel.isBlacklisted(token);
    if (isBlacklisted) {
      throw new Error('Token has been revoked/logged out');
    }

    // 2. Verify signature & expiration
    const decoded = jwt.verify(token, config.JWT.SECRET);

    // Reject password reset and other purpose-specific tokens
    if (decoded.purpose && decoded.purpose !== 'ACCESS') {
      throw new Error('Invalid access token purpose');
    }

    if (!decoded.sub) {
      throw new Error('Invalid access token subject');
    }

    await validateSessionVersion(decoded);
    return decoded;
  }

  /**
   * Generate a temporary JWT reset token after OTP is verified (valid for 15 minutes)
   */
  static signRegistrationProof(identifier, channel) {
    if (!identifier || !['email', 'mobile'].includes(channel)) {
      throw new Error('Invalid registration verification details');
    }

    return jwt.sign({
      identifier,
      channel,
      purpose: 'REGISTRATION_PROOF',
      jti: require('crypto').randomUUID(),
    }, config.JWT.SECRET, {
      expiresIn: '15m',
    });
  }

  static verifyRegistrationProof(token, identifier, channel) {
    const decoded = jwt.verify(token, config.JWT.SECRET);

    if (
      decoded.purpose !== 'REGISTRATION_PROOF' ||
      decoded.identifier !== identifier ||
      decoded.channel !== channel ||
      typeof decoded.jti !== 'string' ||
      !decoded.jti
    ) {
      throw new Error('Invalid registration verification proof');
    }

    return decoded;
  }

  static signResetToken(user) {
    const payload = {
      sub: user.id || user.sub,
      email: (user.email || '').toLowerCase().trim(),
      purpose: 'RESET_PASSWORD',
      sessionVersion: Number(user.session_version || 0),
      jti: require('crypto').randomUUID(),
    };

    return jwt.sign(payload, config.JWT.SECRET, {
      expiresIn: '15m',
    });
  }

  /**
   * Verify a temporary JWT reset token
   */
  static async verifyResetToken(token) {
    if (!token) {
      throw new Error('Reset token is required');
    }

    const isBlacklisted = await TokenBlacklistModel.isBlacklisted(token);
    if (isBlacklisted) {
      throw new Error('Reset token has already been used or expired');
    }

    const decoded = jwt.verify(token, config.JWT.SECRET);
    if (decoded.purpose !== 'RESET_PASSWORD') {
      throw new Error('Invalid token purpose');
    }
    await validateSessionVersion(decoded);
    return decoded;
  }

  /**
   * Revoke token upon user logout
   */
  static async revokeToken(token, userId = null) {
    const decoded = jwt.decode(token);

    const expiresAt = decoded && decoded.exp
      ? new Date(decoded.exp * 1000)
      : null;

    await TokenBlacklistModel.blacklistToken(
      token, userId, expiresAt
    );

    return true;
  }
}

module.exports = TokenService;
