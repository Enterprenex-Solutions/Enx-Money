const { randomUUID } = require('crypto');
const Model = require('../src/models/bbpsMysql.model');

const mysqlSuite = process.env.BBPS_STORAGE === 'mysql'
  ? describe
  : describe.skip;

mysqlSuite('BBPS MySQL Persistence', () => {
  let userId;

  beforeEach(() => {
    userId = randomUUID();
  });

  afterAll(async () => {
    await Model.close();
  });

  async function quote(last = '1') {
    return Model.createQuote(userId, {
      type: 'MOBILE_RECHARGE',
      operator: 'JIO',
      mobileNumber: `900000000${last}`,
      planId: 'JIO-DEMO-199',
    });
  }

  test('Concurrent payments create only one transaction', async () => {
    const q = await quote();

    const results = await Promise.all(
      Array.from({ length: 10 }, () =>
        Model.createTransaction(userId, q.id)
      )
    );

    expect(new Set(results.map(tx => tx.id)).size).toBe(1);

    expect(await Model.getHistory(userId)).toHaveLength(1);
  });

  test('Transactions survive database pool reconnection', async () => {
    const q = await quote();
    const tx = await Model.createTransaction(userId, q.id);

    await Model.close();

    const saved = await Model.getTransaction(userId, tx.id);

    expect(saved.id).toBe(tx.id);
    expect(saved.status).toBe('SUCCESS');
    expect(saved.amountPaise).toBe(19900);
  });

  test('Concurrent refunds return one refund ID', async () => {
    const q = await quote();
    const tx = await Model.createTransaction(userId, q.id);

    const results = await Promise.all(
      Array.from({ length: 10 }, () =>
        Model.refund(userId, tx.id)
      )
    );

    expect(
      new Set(results.map(item => item.refund.id)).size
    ).toBe(1);

    const saved = await Model.getTransaction(userId, tx.id);

    expect(saved.status).toBe('REFUNDED');
    expect(saved.refund.amountPaise).toBe(19900);
  });

  test('Other users cannot access persistent transactions', async () => {
    const q = await quote();
    const tx = await Model.createTransaction(userId, q.id);

    const attacker = randomUUID();

    await expect(
      Model.getTransaction(attacker, tx.id)
    ).rejects.toMatchObject({ statusCode: 404 });

    await expect(
      Model.refund(attacker, tx.id)
    ).rejects.toMatchObject({ statusCode: 404 });

    expect(await Model.getHistory(attacker)).toHaveLength(0);
  });

  test('Rejected refund leaves pending transaction unchanged', async () => {
    const q = await quote('2');
    const tx = await Model.createTransaction(userId, q.id);

    await expect(
      Model.refund(userId, tx.id)
    ).rejects.toMatchObject({ statusCode: 409 });

    const saved = await Model.getTransaction(userId, tx.id);

    expect(saved.status).toBe('PENDING');
    expect(saved.refund).toBeUndefined();

    const reconciled = await Model.reconcile(userId, tx.id);
    expect(reconciled.status).toBe('SUCCESS');
  });
});
