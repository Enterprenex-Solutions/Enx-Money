const db = require('../config/db.config');

const MAX_ATTEMPTS = 5;
const LOCK_DURATION = 15 * 60 * 1000;
const testAttempts = new Map();

class SecurityRecoveryModel {
  static async verifyAttempt(userId, verifyAnswers) {
    const evaluate = async (state) => {
      const now = Date.now();
      const lockedUntil = state.locked_until
        ? new Date(state.locked_until).getTime()
        : 0;

      if (lockedUntil > now) {
        return {
          success: false,
          locked: true,
          failedAttempts: MAX_ATTEMPTS,
          lockedUntil: new Date(lockedUntil),
        };
      }

      let attempts = lockedUntil
        ? 0
        : Number(state.failed_attempts || 0);

      const correct = await verifyAnswers();

      if (correct) {
        return {
          success: true,
          locked: false,
          failedAttempts: 0,
          lockedUntil: null,
        };
      }

      attempts++;

      return {
        success: false,
        locked: attempts >= MAX_ATTEMPTS,
        failedAttempts: attempts,
        lockedUntil: attempts >= MAX_ATTEMPTS
          ? new Date(Date.now() + LOCK_DURATION)
          : null,
      };
    };

    if (db.isConnected()) {
      const connection = await db.getPool().getConnection();
      let reusable = true;

      try {
        await connection.beginTransaction();

        await connection.execute(
          `INSERT INTO security_recovery_attempts
           (user_id, failed_attempts)
           VALUES (?, 0)
           ON DUPLICATE KEY UPDATE user_id = user_id`,
          [userId]
        );

        const [rows] = await connection.execute(
          `SELECT failed_attempts, locked_until
           FROM security_recovery_attempts
           WHERE user_id = ?
           FOR UPDATE`,
          [userId]
        );

        const result = await evaluate(rows[0]);

        await connection.execute(
          `UPDATE security_recovery_attempts
           SET failed_attempts = ?, locked_until = ?
           WHERE user_id = ?`,
          [
            result.failedAttempts,
            result.lockedUntil,
            userId,
          ]
        );

        await connection.commit();
        return result;
      } catch (err) {
        try {
          await connection.rollback();
        } catch (_) {
          reusable = false;
          connection.destroy();
        }
        throw err;
      } finally {
        if (reusable) connection.release();
      }
    }

    if (process.env.NODE_ENV !== 'test') {
      const error = new Error(
        'Recovery database unavailable'
      );
      error.statusCode = 503;
      throw error;
    }

    const key = String(userId);
    const result = await evaluate(
      testAttempts.get(key) || {}
    );

    testAttempts.set(key, {
      failed_attempts: result.failedAttempts,
      locked_until: result.lockedUntil,
    });

    return result;
  }
}

module.exports = SecurityRecoveryModel;
