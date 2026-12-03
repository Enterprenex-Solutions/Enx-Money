const db = require('../config/db.config');

class FinanceAccountRepository {
  static fromRow(row) {
    if (!row) return null;

    const data = typeof row.account_data === 'string'
      ? JSON.parse(row.account_data)
      : row.account_data;

    return {
      ...data,
      id: row.id,
      userId: row.user_id,
      mode: row.mode,
      balance: Number(row.balance),
      status: row.status,
    };
  }

  static async create(account, connection = null) {
    const sql = `
      INSERT INTO finance_accounts
      (id, user_id, mode, balance, status, account_data)
      VALUES (?, ?, ?, ?, ?, ?)
    `;

    const params = [
      account.id,
      String(account.userId),
      account.mode,
      account.balance,
      account.status,
      JSON.stringify(account),
    ];

    if (connection) {
      await connection.execute(sql, params);
    } else {
      await db.query(sql, params);
    }

    return account;
  }

  static async findById(id, userId = null, connection = null, lock = false) {
    let sql = 'SELECT * FROM finance_accounts WHERE id = ?';
    const params = [id];

    if (userId !== null) {
      sql += ' AND user_id = ?';
      params.push(String(userId));
    }

    sql += " AND status <> 'INACTIVE'";

    if (lock) {
      if (!connection) {
        throw new Error('Row locking requires a transaction connection');
      }
      sql += ' FOR UPDATE';
    }

    const rows = connection
      ? (await connection.execute(sql, params))[0]
      : await db.query(sql, params);

    return this.fromRow(rows[0]);
  }

  static async updateBalance(accountId, amountChange, connection = null) {
    const change = Number(amountChange);

    if (!Number.isFinite(change)) {
      throw new Error('Invalid balance adjustment');
    }

    if (!connection) {
      return db.withTransaction(conn =>
        this.updateBalance(accountId, change, conn)
      );
    }

    const account = await this.findById(
      accountId, null, connection, true
    );

    if (!account) {
      throw new Error('Account not found or inactive');
    }

    await connection.execute(
      `UPDATE finance_accounts
       SET balance = balance + ?
       WHERE id = ?`,
      [change.toFixed(2), accountId]
    );

    return this.findById(accountId, null, connection);
  }

  static async findAll(userId, mode = 'ALL') {
    let sql = `
      SELECT * FROM finance_accounts
      WHERE user_id = ? AND status <> 'INACTIVE'
    `;

    const params = [String(userId)];

    if (mode && mode.toUpperCase() !== 'ALL') {
      sql += ' AND mode = ?';
      params.push(mode.toUpperCase());
    }

    const rows = await db.query(sql, params);
    return rows.map(row => this.fromRow(row));
  }
}

module.exports = FinanceAccountRepository;
