const { createHash, randomUUID } = require('node:crypto');

class FinanceIdempotencyRepository {
  static hash(value) {
    return createHash('sha256')
      .update(value)
      .digest('hex');
  }

  static canonicalize(value) {
    if (Array.isArray(value)) {
      return value.map(v => this.canonicalize(v));
    }

    if (value !== null && typeof value === 'object') {
      return Object.fromEntries(
        Object.keys(value).sort().map(key => [
          key,
          this.canonicalize(value[key])
        ])
      );
    }

    return value;
  }

  static buildScope(userId, method, path, key, body) {
    if (
      userId === undefined ||
      userId === null ||
      String(userId).trim() === ''
    ) {
      throw new Error('Authenticated user is required');
    }

    if (
      typeof key !== 'string' ||
      !key.trim() ||
      key.length > 255
    ) {
      throw new Error('Invalid idempotency key');
    }

    return {
      userId: String(userId),
      method: method.toUpperCase(),
      path,
      scopeHash: this.hash(JSON.stringify([
        String(userId),
        method.toUpperCase(),
        path,
        key
      ])),
      fingerprint: this.hash(JSON.stringify(
        this.canonicalize(body ?? null)
      ))
    };
  }

  static async claim(scope, connection) {
    if (!connection) {
      throw new Error('Database transaction is required');
    }

    const claimToken = randomUUID();

    await connection.execute(
      `INSERT INTO finance_idempotency
       (scope_hash, user_id, request_method,
        request_path, fingerprint, claim_token, status)
       VALUES (?, ?, ?, ?, ?, ?, 'IN_PROGRESS')
       ON DUPLICATE KEY UPDATE
         scope_hash = finance_idempotency.scope_hash`,
      [
        scope.scopeHash,
        scope.userId,
        scope.method,
        scope.path,
        scope.fingerprint,
        claimToken
      ]
    );

    const [rows] = await connection.execute(
      `SELECT * FROM finance_idempotency
       WHERE scope_hash = ? FOR UPDATE`,
      [scope.scopeHash]
    );

    const record = rows[0];

    if (!record) {
      throw new Error('Idempotency record unavailable');
    }

    if (record.fingerprint !== scope.fingerprint) {
      return { state: 'CONFLICT' };
    }

    if (record.status === 'COMPLETED') {
      return {
        state: 'REPLAY',
        statusCode: record.status_code,
        body: typeof record.response_data === 'string'
          ? JSON.parse(record.response_data)
          : record.response_data
      };
    }

    if (record.claim_token !== claimToken) {
      return { state: 'IN_PROGRESS' };
    }

    return { state: 'CLAIMED', claimToken };
  }

  static async complete(scope, statusCode, body, connection, claimToken) {
    if (typeof claimToken !== 'string' || !claimToken) {
      throw new Error('Valid claim token is required');
    }

    if (!connection) {
      throw new Error('Database transaction is required');
    }

    const [result] = await connection.execute(
      `UPDATE finance_idempotency
       SET status = 'COMPLETED',
           status_code = ?,
           response_data = ?
       WHERE scope_hash = ?
         AND fingerprint = ?
         AND claim_token = ?
         AND status = 'IN_PROGRESS'`,
      [
        statusCode,
        JSON.stringify(body),
        scope.scopeHash,
        scope.fingerprint,
        claimToken
      ]
    );

    if (result.affectedRows !== 1) {
      throw new Error('Idempotency completion failed');
    }
  }
}

module.exports = FinanceIdempotencyRepository;
