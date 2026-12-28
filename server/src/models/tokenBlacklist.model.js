const db = require('../config/db.config');
const { generateUuid, sha256Hash } = require('../utils/crypto.util');

class TokenBlacklistModel {
  /**
   * Blacklist a token on logout
   */
  static async blacklistToken(token, userId = null, expiresAt = null) {
    const id = generateUuid();
    const tokenHash = sha256Hash(token);
    const exp = expiresAt ? new Date(expiresAt) : new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);
    const now = new Date();

    if (db.isConnected()) {
      await db.query(
        `INSERT IGNORE INTO token_blacklist (id, token_hash, user_id, expires_at, created_at)
         VALUES (?, ?, ?, ?, ?)`,
        [id, tokenHash, userId, exp, now]
      );
      return true;
    }

    // In-memory token storage is allowed only during tests.
    if (process.env.NODE_ENV !== 'test') {
      const error = new Error('Token revocation database unavailable.');
      error.statusCode = 503;
      error.code = 'TOKEN_DATABASE_UNAVAILABLE';
      throw error;
    }

    db.inMemoryStore.tokenBlacklist.add(tokenHash);
    return true;
  }

  /**
   * Check if token is blacklisted
   */
  static async consumeToken(token, userId, expiresAt) {
    if (!token || !userId || !expiresAt) {
      throw new Error('Invalid token consumption details');
    }

    const expiry = new Date(expiresAt);

    if (!Number.isFinite(expiry.getTime()) ||
        expiry.getTime() <= Date.now()) {
      return false;
    }

    const tokenHash = sha256Hash(token);

    if (db.isConnected()) {
      try {
        await db.query(
          `INSERT INTO token_blacklist
           (id, token_hash, user_id, expires_at, created_at)
           VALUES (?, ?, ?, ?, ?)`,
          [generateUuid(), tokenHash, userId, expiry, new Date()]
        );

        return true;
      } catch (err) {
        if (err.code === 'ER_DUP_ENTRY') return false;
        throw err;
      }
    }

    if (process.env.NODE_ENV !== 'test') {
      const error = new Error('Token database unavailable');
      error.statusCode = 503;
      throw error;
    }

    if (db.inMemoryStore.tokenBlacklist.has(tokenHash)) {
      return false;
    }

    db.inMemoryStore.tokenBlacklist.add(tokenHash);
    return true;
  }

  static async consumeResetTokenAndUpdatePassword({
    token, userId, email, expiresAt, passwordHash, expectedSessionVersion,
  }) {
    if (!db.isConnected()) {
      const error = new Error('Password reset database unavailable');
      error.statusCode = 503;
      throw error;
    }

    const expiry = new Date(expiresAt);
    const connection = await db.getPool().getConnection();
    let reusable = true;

    try {
      await connection.beginTransaction();

      if (!Number.isFinite(expiry.getTime()) ||
          expiry.getTime() <= Date.now()) {
        throw new Error('Reset token expired');
      }

      await connection.execute(
        `INSERT INTO token_blacklist
         (id, token_hash, user_id, expires_at, created_at)
         VALUES (?, ?, ?, ?, ?)`,
        [
          generateUuid(),
          sha256Hash(token),
          userId,
          expiry,
          new Date(),
        ]
      );

      const [result] = await connection.execute(
        `UPDATE users
         SET password_hash = ?,
             session_version = session_version + 1,
             updated_at = ?
         WHERE id = ? AND email = ? AND status = 'ACTIVE'
           AND session_version = ?`,
        [
          passwordHash, new Date(), userId, email,
          expectedSessionVersion
        ]
      );

      if (result.affectedRows !== 1) {
        const error = new Error('Password reset session expired or account mismatch');
        error.statusCode = 409;
        error.code = 'RESET_SESSION_REVOKED';
        throw error;
      }

      await connection.commit();
      return true;

    } catch (err) {
      try {
        await connection.rollback();
      } catch (_) {
        reusable = false;
        connection.destroy();
      }

      if (err.code === 'ER_DUP_ENTRY') {
        const error = new Error('Reset token already used');
        error.statusCode = 409;
        error.code = 'RESET_TOKEN_USED';
        throw error;
      }

      throw err;
    } finally {
      if (reusable) connection.release();
    }
  }

  static async isBlacklisted(token) {
    const tokenHash = sha256Hash(token);

    if (db.isConnected()) {
      const rows = await db.query(
        'SELECT id FROM token_blacklist WHERE token_hash = ? AND expires_at > ? LIMIT 1',
        [tokenHash, new Date()]
      );
      return rows.length > 0;
    }

    // In-memory token storage is allowed only during tests.
    if (process.env.NODE_ENV !== 'test') {
      const error = new Error('Token revocation database unavailable.');
      error.statusCode = 503;
      error.code = 'TOKEN_DATABASE_UNAVAILABLE';
      throw error;
    }

    return db.inMemoryStore.tokenBlacklist.has(tokenHash);
  }
}

module.exports = TokenBlacklistModel;
