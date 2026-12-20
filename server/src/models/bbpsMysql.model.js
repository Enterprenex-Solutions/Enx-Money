const mysql = require('mysql2/promise');
const Logic = require('./bbpsTransaction.model');

let pool;

function fail(message, statusCode = 400) {
  throw Object.assign(new Error(message), { statusCode });
}

function owner(userId) {
  if (!userId) {
    fail('Authentication required', 401);
  }

  const value = String(userId);

  if (Buffer.byteLength(value) > 128) {
    fail('Invalid user identifier');
  }

  return value;
}

function decode(row) {
  if (Buffer.isBuffer(row.payload)) {
    return JSON.parse(row.payload.toString());
  }

  return typeof row.payload === 'string'
    ? JSON.parse(row.payload)
    : row.payload;
}

function getPool() {
  if (
    process.env.NODE_ENV !== 'test' ||
    process.env.BBPS_PROVIDER !== 'simulator' ||
    process.env.BBPS_STORAGE !== 'mysql' ||
    !process.env.BBPS_DB_PASSWORD
  ) {
    fail('BBPS QA database is not configured', 503);
  }

  if (!pool) {
    pool = mysql.createPool({
      host: '127.0.0.1',
      port: 13310,
      user: 'enx_bbps',
      password: process.env.BBPS_DB_PASSWORD,
      database: 'enx_bbps_qa',
      waitForConnections: true,
      connectionLimit: 10,
      connectTimeout: 5000,
      queueLimit: 50,
    });
  }

  return pool;
}

async function atomic(action) {
  const connection = await getPool().getConnection();

  try {
    await connection.beginTransaction();

    const result = await action(connection);

    await connection.commit();

    return result;
  } catch (error) {
    await connection.rollback();
    throw error;
  } finally {
    connection.release();
  }
}

class BbpsMysqlModel {
  static async createQuote(userId, data) {
    const quote = Logic.buildQuote(owner(userId), data);

    await getPool().execute(
      `INSERT INTO bbps_sim_quotes
       (id, user_id, expires_at, payload)
       VALUES (?, ?, ?, ?)`,
      [
        quote.id,
        quote.userId,
        quote.expiresAt,
        JSON.stringify(quote),
      ]
    );

    return Logic.publicQuote(quote);
  }

  static async createTransaction(userId, quoteId) {
    const user = owner(userId);

    if (typeof quoteId !== 'string' || quoteId.length !== 36) {
      fail('Quote not found', 404);
    }

    return atomic(async connection => {
      const [quotes] = await connection.execute(
        `SELECT payload FROM bbps_sim_quotes
         WHERE id = ? AND user_id = ?
         FOR UPDATE`,
        [quoteId, user]
      );

      if (!quotes.length) {
        fail('Quote not found', 404);
      }

      const quote = decode(quotes[0]);

      const [existing] = await connection.execute(
        `SELECT payload FROM bbps_sim_transactions
         WHERE quote_id = ? AND user_id = ?
         FOR UPDATE`,
        [quoteId, user]
      );

      if (existing.length) {
        return decode(existing[0]);
      }

      const tx = Logic.buildTransaction(quote);

      await connection.execute(
        `INSERT INTO bbps_sim_transactions
         (id, quote_id, user_id, payload)
         VALUES (?, ?, ?, ?)`,
        [
          tx.id,
          quoteId,
          user,
          JSON.stringify(tx),
        ]
      );

      return tx;
    });
  }

  static async getTransaction(userId, id) {
    const [rows] = await getPool().execute(
      `SELECT payload FROM bbps_sim_transactions
       WHERE id = ? AND user_id = ?`,
      [id, owner(userId)]
    );

    if (!rows.length) {
      fail('Transaction not found', 404);
    }

    return decode(rows[0]);
  }

  static async getHistory(userId) {
    const [rows] = await getPool().execute(
      `SELECT payload FROM bbps_sim_transactions
       WHERE user_id = ?
       ORDER BY created_at DESC, id DESC`,
      [owner(userId)]
    );

    return rows.map(decode);
  }

  static async mutate(userId, id, action) {
    const user = owner(userId);

    return atomic(async connection => {
      const [rows] = await connection.execute(
        `SELECT payload FROM bbps_sim_transactions
         WHERE id = ? AND user_id = ?
         FOR UPDATE`,
        [id, user]
      );

      if (!rows.length) {
        fail('Transaction not found', 404);
      }

      const tx = action(decode(rows[0]));

      await connection.execute(
        `UPDATE bbps_sim_transactions
         SET payload = ?
         WHERE id = ? AND user_id = ?`,
        [JSON.stringify(tx), id, user]
      );

      return tx;
    });
  }

  static async reconcile(userId, id) {
    return this.mutate(
      userId, id,
      tx => Logic.applyReconcile(tx)
    );
  }

  static async refund(userId, id) {
    return this.mutate(
      userId, id,
      tx => Logic.applyRefund(tx)
    );
  }

  static async getReceipt(userId, id) {
    const tx = await this.getTransaction(userId, id);
    return Logic.buildReceipt(tx);
  }

  static async close() {
    if (pool) {
      const current = pool;
      pool = undefined;
      await current.end();
    }
  }
}

module.exports = BbpsMysqlModel;
