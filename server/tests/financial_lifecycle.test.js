const { randomUUID } = require('crypto');
const db = require('../src/config/db.config');
const InvoiceModel = require('../src/models/invoice.model');
const CustomerModel = require('../src/models/customer.model');
const TransactionModel = require('../src/models/transaction.model');
const DashboardController = require('../src/controllers/dashboard.controller');

describe('Financial Lifecycle Integration', () => {
  let userId;
  let customerId;

  beforeEach(() => {
    userId = randomUUID();
    customerId = randomUUID();

    jest.spyOn(db, 'saveResilienceStore')
      .mockImplementation(() => {});

    db.inMemoryStore.customers.set(customerId, {
      id: customerId,
      userId,
      name: 'Financial QA Customer',
      phone: '0000000000',
      email: 'financial@example.test',
      openingBalance: 0,
      currentBalance: 0,
      isActive: true,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    });
  });

  afterEach(() => {
    for (const name of [
      'customers',
      'invoices',
      'khataEntries',
      'transactions',
    ]) {
      const store = db.inMemoryStore[name];

      for (const [key, value] of store.entries()) {
        if (String(value.userId) === userId) {
          store.delete(key);
        }
      }
    }

    jest.restoreAllMocks();
  });

  async function createInvoice(amountPaid) {
    return InvoiceModel.create({
      userId,
      customerId,
      customerName: 'Financial QA Customer',
      invoiceNumber: `FIN-${randomUUID()}`,
      invoiceType: 'GST',
      merchantStateCode: '36',
      customerStateCode: '36',
      amountPaid,
      items: [{
        description: 'QA Product',
        quantity: 1,
        unitPrice: 1000,
        gstRate: 0,
      }],
    });
  }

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

  test.each([
    [0, 'UNPAID', 1000],
    [400, 'PARTIAL', 600],
    [1000, 'PAID', 0],
  ])(
    'Invoice payment %i produces consistent records',
    async (paid, status, due) => {
      const invoice = await createInvoice(paid);

      expect(invoice.grandTotal).toBe(1000);
      expect(invoice.amountPaid).toBe(paid);
      expect(invoice.paymentStatus).toBe(status);
      expect(invoice.balanceDue).toBe(due);

      const customer = await CustomerModel.findById(
        customerId, userId
      );

      expect(customer.currentBalance).toBe(due);

      const tx = await TransactionModel.findAll({
        userId,
        accountType: 'BUSINESS',
      });

      const sales = tx.filter(
        t => t.referenceType === 'KHATA_SALE'
      );

      expect(sales).toHaveLength(1);
      expect(sales[0].status).toBe('UNPAID');

      const result = await metrics();

      expect(result.sales).toBe(1000);
      expect(result.totalInflow).toBe(paid);
      expect(result.outstandingReceivables).toBe(due);
      expect(result.totalBusinessBalance).toBe(paid);
    }
  );

  test('Later customer payment updates dashboard without duplicate sale', async () => {
    const invoice = await createInvoice(0);

    await CustomerModel.addLedgerEntry({
      userId,
      customerId,
      entryType: 'GOT',
      amount: 400,
      paymentMode: 'CASH',
      invoiceNumber: invoice.invoiceNumber,
    });

    const result = await metrics();

    expect(result.sales).toBe(1000);
    expect(result.totalInflow).toBe(400);
    expect(result.outstandingReceivables).toBe(600);
  });

  test.each([-100, 1100, 'invalid'])(
    'Invalid payment %s is rejected without creating records',
    async amount => {
      await expect(createInvoice(amount))
        .rejects.toThrow('Invalid invoice payment amount');

      expect(await InvoiceModel.findAll({ userId }))
        .toHaveLength(0);

      expect(await TransactionModel.findAll({ userId }))
        .toHaveLength(0);

      const customer = await CustomerModel.findById(
        customerId, userId
      );

      expect(customer.currentBalance).toBe(0);
    }
  );

  test('Later linked payments update invoice details and status filters', async () => {
    const invoice = await createInvoice(200);

    await CustomerModel.addLedgerEntry({
      userId,
      customerId,
      entryType: 'GOT',
      amount: 400,
      paymentMode: 'CASH',
      invoiceNumber: invoice.invoiceNumber,
    });

    const partial = await InvoiceModel.findById(
      invoice.id, userId
    );

    expect(partial.amountPaid).toBe(600);
    expect(partial.balanceDue).toBe(400);
    expect(partial.paymentStatus).toBe('PARTIAL');

    await CustomerModel.addLedgerEntry({
      userId,
      customerId,
      entryType: 'GOT',
      amount: 400,
      paymentMode: 'CASH',
      invoiceNumber: invoice.invoiceNumber,
    });

    const paid = await InvoiceModel.findById(
      invoice.id, userId
    );

    expect(paid.amountPaid).toBe(1000);
    expect(paid.balanceDue).toBe(0);
    expect(paid.paymentStatus).toBe('PAID');

    const paidInvoices = await InvoiceModel.findAll({
      userId,
      status: 'PAID',
    });

    expect(paidInvoices).toHaveLength(1);

    const result = await metrics();

    expect(result.sales).toBe(1000);
    expect(result.totalInflow).toBe(1000);
    expect(result.outstandingReceivables).toBe(0);
  });


  test('Linked invoice overpayment is rejected', async () => {
    const invoice = await createInvoice(400);

    await expect(CustomerModel.addLedgerEntry({
      userId,
      customerId,
      entryType: 'GOT',
      amount: 700,
      invoiceNumber: invoice.invoiceNumber,
    })).rejects.toThrow(
      'Payment exceeds invoice outstanding balance'
    );

    const result = await metrics();

    expect(result.totalInflow).toBe(400);
    expect(result.outstandingReceivables).toBe(600);
  });

  test('Invalid invoice reference cannot receive linked payment', async () => {
    await createInvoice(0);

    await expect(CustomerModel.addLedgerEntry({
      userId,
      customerId,
      entryType: 'GOT',
      amount: 200,
      invoiceNumber: 'INVALID-INVOICE',
    })).rejects.toThrow('Invoice not found');

    const result = await metrics();

    expect(result.totalInflow).toBe(0);
    expect(result.outstandingReceivables).toBe(1000);
  });

});
