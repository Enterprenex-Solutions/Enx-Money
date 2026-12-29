const request = require('supertest');
const db = require('../src/config/db.config');
const app = require('../src/app');
const TokenService = require('../src/services/token.service');
const CustomerModel = require('../src/models/customer.model');
const TransactionModel = require('../src/models/transaction.model');
const FinanceProfileModel = require('../src/models/financeProfile.model');

describe('In-memory resilience storage in non-test environments', () => {
  const originalEnv = process.env.NODE_ENV;

  afterEach(() => {
    process.env.NODE_ENV = originalEnv;
    jest.restoreAllMocks();
  });

  test('CustomerModel, TransactionModel, and FinanceProfileModel operate without MySQL in production mode', async () => {
    process.env.NODE_ENV = 'production';
    jest.spyOn(db, 'isConnected').mockReturnValue(false);
    const saveSpy = jest.spyOn(db, 'saveResilienceStore').mockImplementation(() => {});

    const userA = 'resilience-user-a';
    const userB = 'resilience-user-b';

    const createdCustomer = await CustomerModel.create({
      userId: userA,
      name: 'Resilience Trader',
      phone: '9876543210',
      creditLimit: 5000,
      blockOnCreditBreach: true,
    });

    expect(createdCustomer).toBeDefined();
    expect(createdCustomer.name).toBe('Resilience Trader');
    expect(saveSpy).toHaveBeenCalled();

    const userACustomers = await CustomerModel.findAll({ userId: userA });
    const userBCustomers = await CustomerModel.findAll({ userId: userB });

    expect(userACustomers.customers.some(c => c.id === createdCustomer.id)).toBe(true);
    expect(userBCustomers.customers.some(c => c.id === createdCustomer.id)).toBe(false);

    const accountsA = await FinanceProfileModel.getAccounts(userA, 'ALL');
    expect(Array.isArray(accountsA)).toBe(true);

    const createdTx = await TransactionModel.create({
      userId: userA,
      accountType: 'BUSINESS',
      type: 'CREDIT',
      amount: 250,
      category: 'Sales',
      note: 'Resilience check',
    });

    expect(createdTx).toBeDefined();
    expect(createdTx.amount).toBe(250);

    const userATxs = await TransactionModel.findAll({ userId: userA });
    const userBTxs = await TransactionModel.findAll({ userId: userB });

    expect(userATxs.some(tx => tx.id === createdTx.id)).toBe(true);
    expect(userBTxs.some(tx => tx.id === createdTx.id)).toBe(false);
  });

  test('Expenses CRUD and global search work without MySQL in development mode', async () => {
    process.env.NODE_ENV = 'development';
    jest.spyOn(db, 'isConnected').mockReturnValue(false);
    jest.spyOn(db, 'saveResilienceStore').mockImplementation(() => {});

    const userA = {
      id: 'resilience-http-user-a',
      name: 'HTTP User A',
      email: 'resilience_http_a@example.test',
      phone: '+919999900010',
      role: 'OWNER',
      businessName: 'Resilience Biz A',
      sessionVersion: 1,
      session_version: 1,
      isEmailVerified: true,
      is_email_verified: true,
      status: 'ACTIVE',
    };
    const userB = {
      ...userA,
      id: 'resilience-http-user-b',
      email: 'resilience_http_b@example.test',
      phone: '+919999900011',
    };
    db.inMemoryStore.users.set(userA.id, userA);
    db.inMemoryStore.users.set(userB.id, userB);

    const tokenA = TokenService.generateTokens(userA).accessToken;
    const tokenB = TokenService.generateTokens(userB).accessToken;

    const expCreate = await request(app)
      .post('/api/v1/expenses')
      .set('Authorization', `Bearer ${tokenA}`)
      .set('Idempotency-Key', 'res-exp-1')
      .send({
        title: 'Office WiFi Bill',
        amount: 999,
        category: 'Utilities & Bills',
        status: 'PAID',
      });
    expect(expCreate.status).toBe(201);
    const expenseId = expCreate.body.data.id;

    // Same idempotency key in resilience mode replays cleanly
    const expReplay = await request(app)
      .post('/api/v1/expenses')
      .set('Authorization', `Bearer ${tokenA}`)
      .set('Idempotency-Key', 'res-exp-1')
      .send({
        title: 'Office WiFi Bill',
        amount: 999,
        category: 'Utilities & Bills',
        status: 'PAID',
      });
    expect(expReplay.status).toBe(201);
    expect(expReplay.body.data.id).toBe(expenseId);

    const prodCreate = await request(app)
      .post('/api/v1/inventory/products')
      .set('Authorization', `Bearer ${tokenA}`)
      .send({
        name: 'Resilience Router',
        sku: 'RES-RTR-01',
        costPrice: 500,
        sellingPrice: 800,
        currentStock: 5,
        gstRate: 18,
      });
    expect(prodCreate.status).toBe(201);

    const searchA = await request(app)
      .get('/api/v1/search?q=Resilience')
      .set('Authorization', `Bearer ${tokenA}`);
    expect(searchA.status).toBe(200);
    expect(searchA.body.data.products.some(p => p.sku === 'RES-RTR-01')).toBe(true);

    const searchB = await request(app)
      .get('/api/v1/search?q=Resilience')
      .set('Authorization', `Bearer ${tokenB}`);
    expect(searchB.status).toBe(200);
    expect(searchB.body.data.products.some(p => p.sku === 'RES-RTR-01')).toBe(false);

    const expDelete = await request(app)
      .delete(`/api/v1/expenses/${expenseId}`)
      .set('Authorization', `Bearer ${tokenA}`);
    expect(expDelete.status).toBe(200);
  });
});
