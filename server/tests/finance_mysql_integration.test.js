const { randomUUID } = require('node:crypto');

const enabled =
  process.env.RUN_MYSQL_INTEGRATION === '1';

const suite = enabled ? describe : describe.skip;

suite('MySQL Financial Integration', () => {
  jest.setTimeout(30000);

  let db, Finance, Transaction, Idempotency, Service;
  let userId, account;

  beforeAll(async () => {
    if (
      process.env.NODE_ENV !== 'test' ||
      process.env.DB_HOST !== '127.0.0.1' ||
      process.env.DB_PORT !== '13306' ||
      process.env.DB_NAME !== 'enx_persistence_test' ||
      process.env.DB_USER !== 'enx_test' ||
      process.env.DATABASE_URL
    ) {
      throw new Error('Unsafe MySQL integration configuration');
    }

    db = require('../src/config/db.config');
    Finance = require('../src/models/financeProfile.model');
    Transaction = require('../src/models/transaction.model');

    Idempotency = require(
      '../src/repositories/financeIdempotency.repository'
    );

    Service = require(
      '../src/services/financeIdempotency.service'
    );

    await db.initDb();

    expect(db.isConnected()).toBe(true);

    const rows = await db.query(
      'SELECT DATABASE() AS dbName'
    );

    expect(rows[0].dbName).toBe('enx_persistence_test');
  });

  beforeEach(async () => {
    userId = `qa_jest_${randomUUID()}`;

    account = await Finance.createAccount(userId, {
      mode: 'BUSINESS',
      accountType: 'Cash',
      accountName: 'Integration Test Account',
      openingBalance: 10000,
    });
  });

  afterEach(async () => {
    if (!db || !db.isConnected() || !userId) return;

    for (const table of [
      'finance_idempotency',
      'finance_transactions',
      'finance_accounts',
    ]) {
      await db.query(
        `DELETE FROM ${table} WHERE user_id = ?`,
        [userId]
      );
    }
  });

  afterAll(async () => {
    if (db?.getPool()) {
      await db.getPool().end();
    }
  });

  function payload(amount = 1000) {
    return {
      userId,
      accountType: 'BUSINESS',
      type: 'DEBIT',
      category: 'Rent & Facility',
      amount,
      accountId: account.id,
      paymentMode: 'CASH',
      status: 'PAID',
    };
  }

  async function balance() {
    const current = await Finance.getAccountById(
      account.id, userId
    );

    return current.balance;
  }

  test('Expense and account balance persist in MySQL', async () => {
    const tx = await Transaction.create(payload());

    const stored = await Transaction.findById(tx.id);

    expect(stored.amount).toBe(1000);
    expect(String(stored.userId)).toBe(userId);
    expect(await balance()).toBe(9000);

    const rows = await db.query(
      'SELECT amount FROM finance_transactions WHERE id = ?',
      [tx.id]
    );

    expect(Number(rows[0].amount)).toBe(1000);
  });

  test('Concurrent expense updates settle only the difference', async () => {
    const tx = await Transaction.create(payload());

    await Promise.all([
      Transaction.update(tx.id, userId, { amount: 1500 }),
      Transaction.update(tx.id, userId, { amount: 1500 }),
    ]);

    expect(await balance()).toBe(8500);
  });

  test('Concurrent deletion refunds only once', async () => {
    const tx = await Transaction.create(payload());

    const results = await Promise.all([
      Transaction.delete(tx.id, userId),
      Transaction.delete(tx.id, userId),
    ]);

    expect(results.filter(Boolean)).toHaveLength(1);
    expect(await balance()).toBe(10000);
    expect(await Transaction.findById(tx.id)).toBeNull();
  });

  test('Financial transaction failure rolls back balance and expense', async () => {
    await expect(
      db.withTransaction(async connection => {
        await Transaction.create(payload(), connection);

        throw new Error('Forced integration test rollback');
      })
    ).rejects.toThrow('Forced integration test rollback');

    expect(await balance()).toBe(10000);

    const rows = await db.query(
      'SELECT COUNT(*) AS total FROM finance_transactions WHERE user_id = ?',
      [userId]
    );

    expect(Number(rows[0].total)).toBe(0);
  });

  test('Concurrent duplicate requests create one expense', async () => {
    const scope = Idempotency.buildScope(
      userId, 'POST', '/expenses',
      randomUUID(), payload()
    );

    const operation = async connection => {
      const tx = await Transaction.create(
        payload(), connection
      );

      return {
        statusCode: 201,
        body: { success: true, data: tx },
      };
    };

    const results = await Promise.all(
      Array.from({ length: 10 }, () =>
        Service.execute(scope, operation)
      )
    );

    expect(results.filter(r => !r.replayed))
      .toHaveLength(1);

    expect(results.filter(r => r.replayed))
      .toHaveLength(9);

    expect(new Set(
      results.map(r => r.body.data.id)
    ).size).toBe(1);

    expect(await balance()).toBe(9000);

    const rows = await db.query(
      'SELECT COUNT(*) AS total FROM finance_transactions WHERE user_id = ?',
      [userId]
    );

    expect(Number(rows[0].total)).toBe(1);
  });

  test('Same idempotency key with different payload is rejected', async () => {
    const key = randomUUID();

    const scope = Idempotency.buildScope(
      userId, 'POST', '/expenses', key, payload()
    );

    await Service.execute(scope, async connection => {
      const tx = await Transaction.create(
        payload(), connection
      );

      return {
        statusCode: 201,
        body: { success: true, data: tx },
      };
    });

    const conflictingScope = Idempotency.buildScope(
      userId, 'POST', '/expenses', key, payload(5000)
    );

    const operation = jest.fn();

    const result = await Service.execute(
      conflictingScope, operation
    );

    expect(result.statusCode).toBe(409);
    expect(operation).not.toHaveBeenCalled();
    expect(await balance()).toBe(9000);
  });
});
