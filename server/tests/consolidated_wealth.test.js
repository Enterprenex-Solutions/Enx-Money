const Transaction = require('../src/models/transaction.model');
const FinanceProfile = require('../src/models/financeProfile.model');

afterEach(() => jest.restoreAllMocks());

test('Consolidated balances use the correct user and finance mode', async () => {
  const balances = {
    'user-a:BUSINESS': 1000,
    'user-a:PERSONAL': 500,
    'user-b:BUSINESS': 9000,
    'user-b:PERSONAL': 2000,
  };

  const accounts = jest.spyOn(FinanceProfile, 'getAccounts')
    .mockImplementation(async (userId, mode) => [
      { balance: balances[`${userId}:${mode}`] || 0 }
    ]);

  const a = await Transaction.getConsolidatedNetWorth('user-a');
  const b = await Transaction.getConsolidatedNetWorth('user-b');

  expect(a.totalNetWorth).toBe(1500);
  expect(b.totalNetWorth).toBe(11000);

  expect(accounts.mock.calls).toEqual([
    ['user-a', 'BUSINESS'],
    ['user-a', 'PERSONAL'],
    ['user-b', 'BUSINESS'],
    ['user-b', 'PERSONAL'],
  ]);
});
