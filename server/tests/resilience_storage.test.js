const db = require('../src/config/db.config');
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
});
