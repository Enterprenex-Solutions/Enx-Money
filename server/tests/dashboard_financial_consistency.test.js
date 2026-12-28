const DashboardController = require('../src/controllers/dashboard.controller');
const TransactionModel = require('../src/models/transaction.model');
const InvoiceModel = require('../src/models/invoice.model');
const CustomerModel = require('../src/models/customer.model');
const InventoryModel = require('../src/models/inventory.model');
const FinanceProfileModel = require('../src/models/financeProfile.model');
const db = require('../src/config/db.config');

describe('Dashboard Financial Consistency', () => {
  const userId = 'financial-test-user';
  const customerId = 'financial-test-customer';
  const invoiceNumber = 'TEST-FIN-001';

  let originalLedger;

  beforeEach(() => {
    originalLedger = db.inMemoryStore.khataEntries;
    db.inMemoryStore.khataEntries = new Map();

    jest.spyOn(TransactionModel, 'findAll').mockResolvedValue([]);
    jest.spyOn(InvoiceModel, 'findAll').mockResolvedValue([]);
    jest.spyOn(CustomerModel, 'findAll').mockResolvedValue({
      totalReceivable: 0,
    });
    jest.spyOn(InventoryModel, 'getSuppliers').mockResolvedValue([]);
    jest.spyOn(FinanceProfileModel, 'getAccounts').mockReturnValue([]);
  });

  afterEach(() => {
    db.inMemoryStore.khataEntries = originalLedger;
    jest.restoreAllMocks();
  });

  async function metrics() {
    const req = { user: { id: userId } };

    const res = {
      status: jest.fn().mockReturnThis(),
      json: jest.fn().mockReturnThis(),
    };

    await DashboardController.getMetrics(req, res);

    expect(res.status).toHaveBeenCalledWith(200);
    return res.json.mock.calls[0][0].data;
  }

  function prepareInvoice(amountPaid) {
    InvoiceModel.findAll.mockResolvedValue([{
      customerId,
      invoiceNumber,
      grandTotal: 1000,
      amountPaid,
    }]);

    CustomerModel.findAll.mockResolvedValue({
      totalReceivable: 1000 - amountPaid,
    });

    db.inMemoryStore.khataEntries.set('sale-1', {
      id: 'sale-1',
      userId,
      customerId,
      invoiceNumber,
      entryType: 'GAVE',
      amount: 1000,
    });

    const transactions = [{
      type: 'CREDIT',
      category: 'Sales',
      referenceType: 'KHATA_SALE',
      referenceId: 'sale-1',
      amount: 1000,
      status: 'PAID',
    }];

    if (amountPaid > 0) {
      db.inMemoryStore.khataEntries.set('payment-1', {
        id: 'payment-1',
        userId,
        customerId,
        invoiceNumber,
        entryType: 'GOT',
        amount: amountPaid,
      });

      transactions.push({
        type: 'CREDIT',
        category: 'Customer Payment',
        referenceType: 'KHATA_PAYMENT',
        referenceId: 'payment-1',
        amount: amountPaid,
        status: 'PAID',
      });
    }

    TransactionModel.findAll.mockResolvedValue(transactions);
  }

  test.each([
    [0, 1000],
    [400, 600],
    [1000, 0],
  ])(
    'Invoice payment %i: no duplicate sales or cash inflow',
    async (paid, due) => {
      prepareInvoice(paid);
      const result = await metrics();

      expect(result.sales).toBe(1000);
      expect(result.totalInflow).toBe(paid);
      expect(result.outstandingReceivables).toBe(due);
      expect(result.totalBusinessBalance).toBe(paid);
    }
  );

  test('Unpaid expense does not reduce actual cash balance', async () => {
    TransactionModel.findAll.mockResolvedValue([
      { type: 'CREDIT', category: 'Sales', amount: 1000, status: 'PAID' },
      { type: 'DEBIT', amount: 300, status: 'PENDING' },
    ]);

    const result = await metrics();

    expect(result.expenses).toBe(300);
    expect(result.totalOutflow).toBe(0);
    expect(result.totalBusinessBalance).toBe(1000);
  });

  test('Paid expense reduces cash balance', async () => {
    TransactionModel.findAll.mockResolvedValue([
      { type: 'CREDIT', category: 'Sales', amount: 1000, status: 'PAID' },
      { type: 'DEBIT', amount: 300, status: 'PAID' },
    ]);

    const result = await metrics();

    expect(result.totalInflow).toBe(1000);
    expect(result.totalOutflow).toBe(300);
    expect(result.totalBusinessBalance).toBe(700);
  });

  test('Supplier outstanding dues are not actual cash outflow', async () => {
    InventoryModel.getSuppliers.mockResolvedValue([
      { outstandingPayable: 500 },
    ]);

    const result = await metrics();

    expect(result.outstandingPayables).toBe(500);
    expect(result.totalOutflow).toBe(0);
    expect(result.totalBusinessBalance).toBe(0);
  });

  test('Zero net cashflow does not trigger bank balance fallback', async () => {
    FinanceProfileModel.getAccounts.mockReturnValue([
      { balance: 5000 },
    ]);

    TransactionModel.findAll.mockResolvedValue([
      { type: 'CREDIT', amount: 1000, status: 'PAID' },
      { type: 'DEBIT', amount: 1000, status: 'PAID' },
    ]);

    const result = await metrics();

    expect(result.bankLedgerTotal).toBe(5000);
    expect(result.totalBusinessBalance).toBe(0);
  });

  test('Cash invoice without customer is counted correctly', async () => {
    InvoiceModel.findAll.mockResolvedValue([{
      customerId: '',
      invoiceNumber,
      grandTotal: 1000,
      amountPaid: 1000,
    }]);

    const result = await metrics();

    expect(result.sales).toBe(1000);
    expect(result.totalInflow).toBe(1000);
    expect(result.outstandingReceivables).toBe(0);
  });

  test('Standalone Khata sale is not counted twice', async () => {
    db.inMemoryStore.khataEntries.set('sale-2', {
      id: 'sale-2',
      userId,
      customerId,
      entryType: 'GAVE',
      amount: 750,
    });

    CustomerModel.findAll.mockResolvedValue({
      totalReceivable: 750,
    });

    TransactionModel.findAll.mockResolvedValue([{
      type: 'CREDIT',
      category: 'Sales',
      referenceType: 'KHATA_SALE',
      referenceId: 'sale-2',
      amount: 750,
      status: 'PAID',
    }]);

    const result = await metrics();

    expect(result.sales).toBe(750);
    expect(result.totalInflow).toBe(0);
    expect(result.outstandingReceivables).toBe(750);
  });

  test('Other user Khata records are excluded', async () => {
    db.inMemoryStore.khataEntries.set('foreign-sale', {
      id: 'foreign-sale',
      userId: 'another-user',
      entryType: 'GAVE',
      amount: 99999,
    });

    const result = await metrics();

    expect(result.sales).toBe(0);
    expect(result.totalInflow).toBe(0);
  });
});
