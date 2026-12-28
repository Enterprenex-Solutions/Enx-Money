const TransactionModel = require('../models/transaction.model');
const InvoiceModel = require('../models/invoice.model');
const CustomerModel = require('../models/customer.model');
const InventoryModel = require('../models/inventory.model');
const FinanceProfileModel = require('../models/financeProfile.model');
const db = require('../config/db.config');

const cents = value => {
  const n = Number(value);
  return Number.isFinite(n) ? Math.round(n * 100) : 0;
};

const money = value => value / 100;

const upper = value => String(value || '').toUpperCase();

const invoiceKey = (customerId, invoiceNumber) =>
  JSON.stringify([String(customerId), String(invoiceNumber)]);

class DashboardController {
  static async getMetrics(req, res) {
    try {
      const userId = req.user?.id;

      if (!userId) {
        return res.status(401).json({
          success: false,
          message: 'Authentication required',
        });
      }

      const transactions = await TransactionModel.findAll({
        userId,
        accountType: 'BUSINESS',
      });

      const invoices = await InvoiceModel.findAll({ userId });
      const customers = await CustomerModel.findAll({ userId });
      const suppliers = await InventoryModel.getSuppliers(userId);
      const accounts = await FinanceProfileModel.getAccounts(
        userId, 'BUSINESS'
      );

      let sales = 0;
      let inflow = 0;
      let outflow = 0;
      let expenses = 0;
      let additionalReceivables = 0;

      const invoiceKeys = new Set();
      const linkedSales = new Set();
      const linkedPayments = new Map();
      const ledgerIds = new Set();

      for (const invoice of invoices) {
        sales += cents(invoice.grandTotal);

        if (invoice.customerId && invoice.invoiceNumber) {
          invoiceKeys.add(invoiceKey(
            invoice.customerId, invoice.invoiceNumber
          ));
        }
      }

      // Khata entries are canonical for linked credit sales
      // and customer collections.
      const customerLedger = await CustomerModel.getLedgerForUser(userId);

      for (const entry of customerLedger) {
        if (String(entry.userId) !== String(userId)) continue;

        ledgerIds.add(String(entry.id));

        const amount = cents(entry.amount);
        const key = invoiceKey(
          entry.customerId, entry.invoiceNumber
        );

        const linked = entry.invoiceNumber &&
          invoiceKeys.has(key);

        if (upper(entry.entryType) === 'GAVE') {
          if (linked) {
            linkedSales.add(key);
          } else {
            sales += amount;
          }
        } else if (upper(entry.entryType) === 'GOT') {
          inflow += amount;

          if (linked) {
            linkedPayments.set(
              key,
              (linkedPayments.get(key) || 0) + amount
            );
          }
        }
      }

      // Count invoice receipts not already represented in Khata.
      for (const invoice of invoices) {
        const key = invoiceKey(
          invoice.customerId, invoice.invoiceNumber
        );

        const grand = Math.max(0, cents(invoice.grandTotal));
        const paid = Math.min(
          grand, Math.max(0, cents(invoice.amountPaid))
        );

        const recorded = invoice.customerId
          ? (linkedPayments.get(key) || 0)
          : 0;

        inflow += Math.max(0, paid - recorded);

        if (!invoice.customerId || !linkedSales.has(key)) {
          additionalReceivables += Math.max(
            0, grand - Math.max(paid, recorded)
          );
        }
      }

      for (const tx of transactions) {
        const type = upper(tx.type);
        const ref = upper(tx.referenceType);
        const category = upper(tx.category);
        const amount = cents(tx.amount);
        const paid = ['PAID', 'SETTLED'].includes(upper(tx.status || 'PAID'));

        // Skip transaction copies of existing Khata records.
        if (
          ['KHATA_SALE', 'KHATA_PAYMENT'].includes(ref) &&
          ledgerIds.has(String(tx.referenceId))
        ) {
          continue;
        }

        if (type === 'CREDIT' || type === 'REVENUE') {
          if (ref === 'KHATA_SALE') {
            sales += amount;
            continue;
          }

          if (category === 'SALES' && ref !== 'KHATA_PAYMENT') {
            sales += amount;
          }

          if (paid && upper(tx.paymentMode) !== 'CREDIT') {
            inflow += amount;
          }
        } else if (type === 'DEBIT' || type === 'EXPENSE') {
          expenses += amount;

          if (paid) {
            outflow += amount;
          }
        }
      }

      const receivables =
        cents(customers.totalReceivable) + additionalReceivables;

      const payables = suppliers.reduce(
        (sum, item) => sum + Math.max(
          0, cents(item.outstandingPayable ?? item.balance ?? 0)
        ),
        0
      );

      const bankLedgerTotal = accounts.reduce(
        (sum, account) => sum + cents(account.balance),
        0
      );

      return res.status(200).json({
        success: true,
        data: {
          totalBusinessBalance: money(inflow - outflow),
          totalInflow: money(inflow),
          totalOutflow: money(outflow),
          sales: money(sales),
          expenses: money(expenses),
          netProfit: money(sales - expenses),
          totalRevenue: money(inflow),
          totalExpense: money(outflow),
          outstandingReceivables: money(receivables),
          outstandingPayables: money(payables),
          bankLedgerTotal: money(bankLedgerTotal),
        },
      });
    } catch (error) {
      console.error('[DashboardController] getMetrics error:', error);

      return res.status(500).json({
        success: false,
        message: 'Unable to calculate dashboard metrics',
      });
    }
  }
}

module.exports = DashboardController;
