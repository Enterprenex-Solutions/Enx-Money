const request = require('supertest');
const app = require('../src/app');
const TokenService = require('../src/services/token.service');
const FinanceProfileModel = require('../src/models/financeProfile.model');

describe('Expense Financial Security', () => {
  const userId = 88901;
  const foreignUserId = 88902;

  const token = TokenService.signAccessToken({
    id: userId,
    email: 'financial-qa@example.test',
  });

  const auth = `Bearer ${token}`;

  let accountId;
  let foreignAccountId;

  beforeAll(async () => {
    const createAccount = (owner) =>
      FinanceProfileModel.createAccount(owner, {
        mode: 'BUSINESS',
        accountName: 'Synthetic QA Account',
        accountType: 'Bank',
        balance: 1000,
      });

    accountId = (await createAccount(userId)).id;
    foreignAccountId = (await createAccount(foreignUserId)).id;
  });

  const expense = {
    title: 'Financial QA Expense',
    category: 'Rent & Facility',
    amount: 300,
    paymentMode: 'CASH',
    status: 'PAID',
  };

  const balance = async id =>
    (await FinanceProfileModel.getAccountById(id)).balance;

  const create = body => request(app)
    .post('/api/v1/expenses')
    .set('Authorization', auth)
    .send({ ...expense, ...body });

  const update = (id, body) => request(app)
    .put(`/api/v1/expenses/${id}`)
    .set('Authorization', auth)
    .send(body);

  const remove = id => request(app)
    .delete(`/api/v1/expenses/${id}`)
    .set('Authorization', auth);

  test.each(['/api/expenses', '/api/v1/expenses'])(
    'Unauthenticated access is rejected: %s',
    async path => {
      expect((await request(app).get(path)).status).toBe(401);

      const res = await request(app).post(path).send(expense);
      expect(res.status).toBe(401);
    }
  );

  test('Cannot debit another user account', async () => {
    const res = await create({
      accountId: foreignAccountId,
      paymentMode: 'BANK_TRANSFER',
    });

    expect(res.status).toBe(400);
    expect(await balance(foreignAccountId)).toBe(1000);
  });

  test('Cannot change expense to another user account', async () => {
    const res = await create({ accountId });

    expect(res.status).toBe(201);
    expect(await balance(accountId)).toBe(700);

    const changed = await update(res.body.data.id, {
      accountId: foreignAccountId,
    });

    expect(changed.status).toBe(400);
    expect(await balance(accountId)).toBe(700);
    expect(await balance(foreignAccountId)).toBe(1000);

    expect((await remove(res.body.data.id)).status).toBe(200);
    expect(await balance(accountId)).toBe(1000);
  });

  test('Pending expense makes no debit or refund', async () => {
    const res = await create({
      accountId,
      status: 'PENDING',
    });

    expect(res.status).toBe(201);
    expect(await balance(accountId)).toBe(1000);

    expect((await remove(res.body.data.id)).status).toBe(200);
    expect(await balance(accountId)).toBe(1000);
  });

  test('Status transitions adjust balance exactly once', async () => {
    const res = await create({
      accountId,
      status: 'PENDING',
    });

    expect(res.status).toBe(201);
    const id = res.body.data.id;

    expect(await balance(accountId)).toBe(1000);

    expect((await update(id, { status: 'PAID' })).status).toBe(200);
    expect(await balance(accountId)).toBe(700);

    expect((await update(id, { amount: 400 })).status).toBe(200);
    expect(await balance(accountId)).toBe(600);

    expect((await update(id, { status: 'PENDING' })).status).toBe(200);
    expect(await balance(accountId)).toBe(1000);

    expect((await remove(id)).status).toBe(200);
    expect(await balance(accountId)).toBe(1000);
  });

  test('Direct cash expense appears in dashboard outflow', async () => {
    const res = await create({ accountId: null });

    expect(res.status).toBe(201);
    expect(res.body.data.status).toBe('SETTLED');

    const dashboard = await request(app)
      .get('/api/v1/dashboard/metrics')
      .set('Authorization', auth);

    expect(dashboard.status).toBe(200);
    expect(dashboard.body.data.totalOutflow).toBe(300);
    expect(dashboard.body.data.expenses).toBe(300);

    expect(await balance(accountId)).toBe(1000);
    expect((await remove(res.body.data.id)).status).toBe(200);
  });

  test('Accounts created simultaneously retain unique IDs and owners', async () => {
    const clock = jest.spyOn(Date, 'now')
      .mockReturnValue(1797590000000);

    try {
      const first = await FinanceProfileModel.createAccount(userId, {
        mode: 'BUSINESS',
        balance: 100,
      });

      const second = await FinanceProfileModel.createAccount(foreignUserId, {
        mode: 'BUSINESS',
        balance: 200,
      });

      expect(first.id).not.toBe(second.id);

      expect(
        (await FinanceProfileModel.getAccountById(first.id, userId)).balance
      ).toBe(100);

      expect(
        (await FinanceProfileModel.getAccountById(second.id, foreignUserId)).balance
      ).toBe(200);

      expect(
        await FinanceProfileModel.getAccountById(first.id, foreignUserId)
      ).toBeNull();
    } finally {
      clock.mockRestore();
    }
  });

});
