const db = require('../config/db.config');

class FinanceTransactionRepository {
  static fromRow(row) {
    if (!row) return null;

    const data = typeof row.transaction_data === 'string'
      ? JSON.parse(row.transaction_data)
      : row.transaction_data;

    return {
      ...data,
      id: row.id,
      userId: row.user_id,
      accountId: row.account_id,
      accountType: row.mode,
      type: row.type,
      amount: Number(row.amount),
      status: row.status,
    };
  }

  static async create(tx, connection) {
    if (!connection) {
      throw new Error('Transaction connection required');
    }

    await connection.execute(
      `INSERT INTO finance_transactions
       (id, user_id, account_id, mode, type,
        amount, status, transaction_data)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        tx.id,
        String(tx.userId),
        tx.accountId || null,
        tx.accountType,
        tx.type,
        tx.amount,
        tx.status,
        JSON.stringify(tx),
      ]
    );

    return tx;
  }

  static async findById(id, connection = null, lock = false) {
    let sql = 'SELECT * FROM finance_transactions WHERE id = ?';

    if (lock) {
      if (!connection) {
        throw new Error('Row locking requires a transaction connection');
      }

      sql += ' FOR UPDATE';
    }

    const rows = connection
      ? (await connection.execute(sql, [id]))[0]
      : await db.query(sql, [id]);

    return this.fromRow(rows[0]);
  }

  static async update(tx, connection) {
    if (!connection) {
      throw new Error('Transaction connection required');
    }

    const [result] = await connection.execute(
      `UPDATE finance_transactions
       SET account_id = ?, mode = ?, type = ?,
           amount = ?, status = ?, transaction_data = ?
       WHERE id = ? AND user_id = ?`,
      [
        tx.accountId || null,
        tx.accountType,
        tx.type,
        tx.amount,
        tx.status,
        JSON.stringify(tx),
        tx.id,
        String(tx.userId),
      ]
    );

    if (result.affectedRows !== 1) {
      throw new Error('Transaction not found or unauthorized');
    }

    return tx;
  }

  static async delete(id, userId, connection) {
    if (!connection) {
      throw new Error('Transaction connection required');
    }

    const [result] = await connection.execute(
      'DELETE FROM finance_transactions WHERE id = ? AND user_id = ?',
      [id, String(userId)]
    );

    return result.affectedRows === 1;
  }

  static async findAll(userId) {
    if (userId === undefined || userId === null || userId === '') {
      return [];
    }

    const rows = await db.query(
      'SELECT * FROM finance_transactions WHERE user_id = ?',
      [String(userId)]
    );

    return rows.map(row => this.fromRow(row));
  }
}

module.exports = FinanceTransactionRepository;
