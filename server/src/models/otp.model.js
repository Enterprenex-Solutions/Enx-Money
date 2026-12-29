const db = require('../config/db.config');
const { generateUuid } = require('../utils/crypto.util');

class OtpModel {
  /**
   * Store a newly generated OTP hash
   */
  static async createOtpInMemoryAtomically({
    email, otpHash, purpose, expiresAt, cooldownSeconds
  }) {
    if (process.env.NODE_ENV !== 'test' || db.isConnected()) {
      throw new Error('In-memory OTP generation is restricted to isolated tests');
    }

    const identifier = email.toLowerCase().trim();
    const now = new Date();

    const records = [...db.inMemoryStore.otps.values()]
      .filter(record =>
        record.email === identifier &&
        record.purpose === purpose
      );

    const latest = records.sort(
      (a, b) => new Date(b.created_at) - new Date(a.created_at)
    )[0];

    if (latest && cooldownSeconds > 0) {
      const elapsed = Math.floor(
        (now.getTime() - new Date(latest.created_at).getTime()) / 1000
      );

      if (elapsed < cooldownSeconds) {
        const error = new Error('OTP resend cooldown is active.');
        error.statusCode = 429;
        error.code = 'COOLDOWN_ACTIVE';
        error.remainingSeconds = cooldownSeconds - elapsed;
        throw error;
      }
    }

    for (const record of records) {
      record.is_used = true;
    }

    const record = {
      id: generateUuid(),
      email: identifier,
      otp_hash: otpHash,
      purpose,
      attempts: 0,
      is_used: false,
      expires_at: expiresAt,
      created_at: now,
    };

    db.inMemoryStore.otps.set(record.id, record);
    return record;
  }

  static async createOtpAtomically({
    email, otpHash, purpose, expiresAt, cooldownSeconds
  }) {
    if (!db.isConnected()) {
      throw new Error('OTP database unavailable');
    }

    const identifier = email.toLowerCase().trim();
    const connection = await db.getPool().getConnection();
    let reusable = true;

    try {
      await connection.beginTransaction();

      await connection.query(
        `INSERT INTO otp_locks (identifier, purpose)
         VALUES (?, ?)
         ON DUPLICATE KEY UPDATE updated_at = CURRENT_TIMESTAMP`,
        [identifier, purpose]
      );

      const [rows] = await connection.query(
        `SELECT created_at FROM otps
         WHERE email = ? AND purpose = ?
         ORDER BY created_at DESC LIMIT 1 FOR UPDATE`,
        [identifier, purpose]
      );

      if (rows.length && cooldownSeconds > 0) {
        const elapsed = Math.floor(
          (Date.now() - new Date(rows[0].created_at).getTime()) / 1000
        );

        if (elapsed < cooldownSeconds) {
          const error = new Error('OTP resend cooldown is active.');
          error.statusCode = 429;
          error.code = 'COOLDOWN_ACTIVE';
          error.remainingSeconds = cooldownSeconds - elapsed;
          throw error;
        }
      }

      await connection.query(
        `UPDATE otps SET is_used = TRUE
         WHERE email = ? AND purpose = ? AND is_used = FALSE`,
        [identifier, purpose]
      );

      const id = generateUuid();
      const now = new Date();

      await connection.query(
        `INSERT INTO otps
         (id, email, otp_hash, purpose, attempts,
          is_used, expires_at, created_at)
         VALUES (?, ?, ?, ?, 0, FALSE, ?, ?)`,
        [id, identifier, otpHash, purpose, expiresAt, now]
      );

      await connection.commit();

      return {
        id,
        email: identifier,
        otp_hash: otpHash,
        purpose,
        attempts: 0,
        is_used: false,
        expires_at: expiresAt,
        created_at: now,
      };
    } catch (error) {
      try {
        await connection.rollback();
      } catch (_) {
        reusable = false;
        connection.destroy();
      }
      throw error;
    } finally {
      if (reusable) connection.release();
    }
  }

  static async createOtp({ email, otpHash, purpose = 'AUTH', expiresAt }) {
    const id = generateUuid();
    const normalizedEmail = email.toLowerCase().trim();
    const now = new Date();

    if (db.isConnected()) {
      await db.query(
        `INSERT INTO otps (id, email, otp_hash, purpose, attempts, is_used, expires_at, created_at)
         VALUES (?, ?, ?, ?, 0, FALSE, ?, ?)`,
        [id, normalizedEmail, otpHash, purpose, expiresAt, now]
      );
      return { id, email: normalizedEmail, otp_hash: otpHash, purpose, attempts: 0, is_used: false, expires_at: expiresAt, created_at: now };
    }

    // In-memory fallback
    const otpRecord = {
      id,
      email: normalizedEmail,
      otp_hash: otpHash,
      purpose,
      attempts: 0,
      is_used: false,
      expires_at: expiresAt,
      created_at: now,
    };
    db.inMemoryStore.otps.set(id, otpRecord);
    return otpRecord;
  }

  /**
   * Get the most recent active OTP for an email
   */
  static async getLatestActiveOtp(email, purpose = 'AUTH') {
    const normalizedEmail = email.toLowerCase().trim();
    const now = new Date();

    if (db.isConnected()) {
      const rows = await db.query(
        `SELECT * FROM otps 
         WHERE email = ? AND purpose = ? AND is_used = FALSE AND expires_at > ?
         ORDER BY created_at DESC 
         LIMIT 1`,
        [normalizedEmail, purpose, now]
      );
      return rows[0] || null;
    }

    // In-memory fallback
    const matching = [];
    for (const record of db.inMemoryStore.otps.values()) {
      if (
        record.email === normalizedEmail &&
        record.purpose === purpose &&
        !record.is_used &&
        new Date(record.expires_at) > now
      ) {
        matching.push(record);
      }
    }
    matching.sort((a, b) => new Date(b.created_at) - new Date(a.created_at));
    return matching[0] || null;
  }

  /**
   * Get the latest OTP record (including recently sent for cooldown verification)
   */
  static async getLatestOtp(email, purpose = 'AUTH') {
    const normalizedEmail = email.toLowerCase().trim();

    if (db.isConnected()) {
      const rows = await db.query(
        `SELECT * FROM otps 
         WHERE email = ? AND purpose = ? 
         ORDER BY created_at DESC 
         LIMIT 1`,
        [normalizedEmail, purpose]
      );
      return rows[0] || null;
    }

    // In-memory fallback
    const matching = [];
    for (const record of db.inMemoryStore.otps.values()) {
      if (record.email === normalizedEmail && record.purpose === purpose) {
        matching.push(record);
      }
    }
    matching.sort((a, b) => new Date(b.created_at) - new Date(a.created_at));
    return matching[0] || null;
  }

  /**
   * Increment failed verification attempts
   */
  static async incrementAttempts(id) {
    if (db.isConnected()) {
      await db.query('UPDATE otps SET attempts = attempts + 1 WHERE id = ?', [id]);
      const rows = await db.query('SELECT * FROM otps WHERE id = ?', [id]);
      return rows[0] || null;
    }

    // In-memory fallback
    const record = db.inMemoryStore.otps.get(id);
    if (record) {
      record.attempts += 1;
      db.inMemoryStore.otps.set(id, record);
      return record;
    }
    return null;
  }

  /**
   * Invalidate/mark OTP as used
   */
  static async consumeOtp(id, maxAttempts) {
    const now = new Date();

    if (db.isConnected()) {
      const result = await db.query(
        `UPDATE otps SET is_used = TRUE
         WHERE id = ? AND is_used = FALSE
         AND expires_at > ? AND attempts < ?`,
        [id, now, maxAttempts]
      );

      return result.affectedRows === 1;
    }

    const record = db.inMemoryStore.otps.get(id);

    if (
      !record ||
      record.is_used ||
      new Date(record.expires_at) <= now ||
      record.attempts >= maxAttempts
    ) {
      return false;
    }

    record.is_used = true;
    db.inMemoryStore.otps.set(id, record);
    return true;
  }

  static async deleteOtp(id) {
    if (db.isConnected()) {
      await db.query('DELETE FROM otps WHERE id = ?', [id]);
    }
    db.inMemoryStore.otps.delete(id);
  }

  static async markAsUsed(id) {
    if (db.isConnected()) {
      await db.query('UPDATE otps SET is_used = TRUE WHERE id = ?', [id]);
      return true;
    }

    // In-memory fallback
    const record = db.inMemoryStore.otps.get(id);
    if (record) {
      record.is_used = true;
      db.inMemoryStore.otps.set(id, record);
      return true;
    }
    return false;
  }

  /**
   * Invalidate all existing OTPs for an email
   */
  static async invalidateAllForEmail(email, purpose = 'AUTH') {
    const normalizedEmail = email.toLowerCase().trim();
    if (db.isConnected()) {
      await db.query('UPDATE otps SET is_used = TRUE WHERE email = ? AND purpose = ?', [normalizedEmail, purpose]);
      return true;
    }

    // In-memory fallback
    for (const record of db.inMemoryStore.otps.values()) {
      if (record.email === normalizedEmail && record.purpose === purpose) {
        record.is_used = true;
      }
    }
    return true;
  }

  /**
   * DPDP Act 2023 Section 12: Purge all OTP records for email
   */
  static async purgeForEmail(email) {
    const normalizedEmail = (email || '').toLowerCase().trim();
    if (!normalizedEmail) return;
    if (db.isConnected()) {
      try {
        await db.query('DELETE FROM otps WHERE email = ?', [normalizedEmail]);
      } catch (_) {}
    }
    for (const [id, record] of db.inMemoryStore.otps.entries()) {
      if (record.email === normalizedEmail) {
        db.inMemoryStore.otps.delete(id);
      }
    }
  }
}

module.exports = OtpModel;
