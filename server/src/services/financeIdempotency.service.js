const db = require('../config/db.config');
const Repository = require('../repositories/financeIdempotency.repository');

class FinanceIdempotencyService {
  static async execute(scope, operation) {
    if (!db.isConnected()) {
      throw new Error('Financial database unavailable');
    }

    return db.withTransaction(async connection => {
      const claim = await Repository.claim(scope, connection);

      if (claim.state === 'CONFLICT') {
        return {
          statusCode: 409,
          replayed: false,
          body: {
            success: false,
            message: 'Idempotency key already used with a different request payload.',
          },
        };
      }

      if (claim.state === 'IN_PROGRESS') {
        return {
          statusCode: 409,
          replayed: false,
          body: {
            success: false,
            message: 'A duplicate request is currently processing.',
          },
        };
      }

      if (claim.state === 'REPLAY') {
        return {
          statusCode: claim.statusCode,
          replayed: true,
          body: claim.body,
        };
      }

      if (claim.state !== 'CLAIMED' || !claim.claimToken) {
        throw new Error('Unable to claim idempotency key');
      }

      const result = await operation(connection);

      if (
        !result ||
        !Number.isInteger(result.statusCode) ||
        result.statusCode < 200 ||
        result.statusCode >= 300 ||
        result.body === undefined
      ) {
        throw new Error('Financial operation did not complete successfully');
      }

      await Repository.complete(
        scope,
        result.statusCode,
        result.body,
        connection,
        claim.claimToken
      );

      return {
        statusCode: result.statusCode,
        replayed: false,
        body: result.body,
      };
    });
  }
}

module.exports = FinanceIdempotencyService;
