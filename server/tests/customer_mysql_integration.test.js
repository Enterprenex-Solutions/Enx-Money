const { randomUUID } = require('node:crypto');

const suite = process.env.RUN_CUSTOMER_MYSQL_TESTS === '1'
  ? describe
  : describe.skip;

suite('Customer MySQL Persistence', () => {
  jest.setTimeout(30000);

  let db, Customer, Transaction, userId;
  let verified = false;

  beforeAll(async () => {
    if (
      process.env.NODE_ENV !== 'test' ||
      process.env.DB_HOST !== '127.0.0.1' ||
      process.env.DB_PORT !== '13306' ||
      process.env.DB_NAME !== 'enx_customer_qa' ||
      process.env.DATABASE_URL
    ) {
      throw new Error('Unsafe test database configuration');
    }

    db = require('../src/config/db.config');
    Customer = require('../src/models/customer.model');
    Transaction = require('../src/models/transaction.model');

    await db.initDb();

    expect(db.isConnected()).toBe(true);

    const rows = await db.query('SELECT DATABASE() AS name');
    expect(rows[0].name).toBe('enx_customer_qa');
    verified = true;
  });

  beforeEach(() => {
    userId = randomUUID();
  });

  afterEach(async () => {
    jest.restoreAllMocks();
    if (!verified || !userId) return;

    for (const table of [
      'finance_transactions',
      'khata_entries',
      'customers',
    ]) {
      await db.query(
        `DELETE FROM ${table} WHERE user_id = ?`,
        [userId]
      );
    }
  });

  afterAll(async () => {
    if (db?.getPool()) await db.getPool().end();
  });

  function createCustomer(openingBalance = 0) {
    return Customer.create({
      userId,
      name: 'QA MySQL Customer',
      phone: '9000000001',
      openingBalance,
      tags: ['QA'],
    });
  }

  test('Customer creation, update and ownership isolation', async () => {
    const c = await createCustomer();

    const rows = await db.query(
      'SELECT name FROM customers WHERE id = ? AND user_id = ?',
      [c.id, userId]
    );

    expect(rows).toHaveLength(1);
    expect(rows[0].name).toBe('QA MySQL Customer');

    expect(
      await Customer.findById(c.id, randomUUID())
    ).toBeNull();

    await Customer.update(c.id, { name: 'QA Updated' }, userId);

    expect(
      (await Customer.findById(c.id, userId)).name
    ).toBe('QA Updated');

    expect(await Customer.delete(c.id, userId)).toBe(true);
    expect(await Customer.findById(c.id, userId)).toBeNull();
  });

  test('Opening balance persists with ledger entry', async () => {
    const c = await createCustomer(500);

    const stored = await Customer.findById(c.id, userId);
    const ledger = await Customer.getLedger(c.id, userId);

    expect(stored.currentBalance).toBe(500);
    expect(ledger).toHaveLength(1);
    expect(ledger[0].amount).toBe(500);
  });

  test('Concurrent sales and payment maintain correct balance', async () => {
    const c = await createCustomer();

    await Promise.all([1000, 500, 500].map(amount =>
      Customer.addLedgerEntry({
        userId,
        customerId: c.id,
        entryType: 'GAVE',
        amount,
        paymentMode: 'CREDIT',
      })
    ));

    await Customer.addLedgerEntry({
      userId,
      customerId: c.id,
      entryType: 'GOT',
      amount: 500,
      paymentMode: 'CASH',
    });

    const stored = await Customer.findById(c.id, userId);
    const ledger = await Customer.getLedger(c.id, userId);

    expect(stored.currentBalance).toBe(1500);
    expect(ledger).toHaveLength(4);

    const transactions = await db.query(
      'SELECT COUNT(*) AS total FROM finance_transactions WHERE user_id = ?',
      [userId]
    );

    expect(Number(transactions[0].total)).toBe(4);
  });

  test('Transaction sync failure rolls back customer and ledger', async () => {
    const c = await createCustomer();

    jest.spyOn(Transaction, 'create')
      .mockRejectedValueOnce(new Error('Forced rollback'));

    await expect(Customer.addLedgerEntry({
      userId,
      customerId: c.id,
      entryType: 'GAVE',
      amount: 500,
    })).rejects.toThrow('Forced rollback');

    const stored = await Customer.findById(c.id, userId);
    expect(stored.currentBalance).toBe(0);
    expect(await Customer.getLedger(c.id, userId)).toHaveLength(0);
  });
});
