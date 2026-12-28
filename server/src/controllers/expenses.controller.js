const TransactionModel = require('../models/transaction.model');
const FinanceProfileModel = require('../models/financeProfile.model');

const db = require('../config/db.config');
const FinanceAccountRepository = require('../repositories/financeAccount.repository');
const FinanceTransactionRepository = require('../repositories/financeTransaction.repository');
const FinanceIdempotencyRepository = require('../repositories/financeIdempotency.repository');
const FinanceIdempotencyService = require('../services/financeIdempotency.service');
const {
  calculateExpenseGst,
  resolveTaxType,
} = require('../services/expenseGst.service');

async function executeExpenseOperation(req, res, requestPath, operation) {
  const userId = req.user?.id;

  if (userId === undefined || userId === null || !String(userId).trim()) {
    return res.status(401).json({
      success: false,
      message: 'Authentication required',
    });
  }

  const key = req.headers['x-idempotency-key'] ||
    req.headers['idempotency-key'];

  let result;

  if (db.isConnected()) {
    if (key !== undefined) {
      const scope = FinanceIdempotencyRepository.buildScope(
        userId,
        req.method,
        requestPath,
        key,
        req.body ?? null
      );

      result = await FinanceIdempotencyService.execute(
        scope, operation
      );
    } else {
      result = await db.withTransaction(operation);
    }
  } else if (process.env.NODE_ENV === 'test') {
    result = await operation(null);
  } else {
    return res.status(503).json({
      success: false,
      message: 'Financial database temporarily unavailable',
    });
  }

  if (result.replayed) {
    res.set('X-Idempotent-Replayed', 'true');
  }

  return res.status(result.statusCode).json(result.body);
}

class ExpensesController {
  static standardCategories = [
    'Rent & Facility',
    'Salaries & Wages',
    'Utilities & Bills',
    'Raw Materials & Inventory',
    'Vendor & Supplier',
    'Logistics & Shipping',
    'Marketing & Advertising',
    'Office Supplies & Equipment',
    'Legal & Professional Services',
    'Maintenance & Repairs',
    'Travel & Entertainment',
    'Taxes & Licenses',
    'Software & Tech Subscriptions',
    'Insurance',
    'Bank Fees & Charges',
    'Miscellaneous',
  ];

  static async getExpenses(req, res) {
    try {
      const userId = req.user.id;
      const {
        search,
        category,
        status,
        supplierId,
        startDate,
        endDate,
        minAmount,
        maxAmount,
        accountId,
        mode = 'BUSINESS',
      } = req.query;

      const filters = {
        userId,
        accountType: mode,
        type: 'DEBIT',
        search,
        category,
        status,
        supplierId,
        startDate,
        endDate,
        minAmount,
        maxAmount,
        accountId,
      };

      const transactions = await TransactionModel.findAll(filters);

      // Return transactions (sorted newest first by default in TransactionModel)
      return res.status(200).json({
        success: true,
        count: transactions.length,
        data: transactions,
      });
    } catch (error) {
      console.error('[ExpensesController] getExpenses error:', error);
      return res.status(500).json({ success: false, message: error.message });
    }
  }

  static async getExpenseSummary(req, res) {
    try {
      const userId = req.user.id;
      const mode = req.query.mode || 'BUSINESS';
      const summary = await TransactionModel.getExpenseSummary(userId, mode);

      return res.status(200).json({
        success: true,
        data: summary,
      });
    } catch (error) {
      console.error('[ExpensesController] getExpenseSummary error:', error);
      return res.status(500).json({ success: false, message: error.message });
    }
  }

  static async getExpenseById(req, res) {
    try {
      const userId = req.user.id;
      const { id } = req.params;
      const tx = await TransactionModel.findById(id);

      if (!tx || String(tx.userId) !== String(userId) || tx.type !== 'DEBIT') {
        return res.status(404).json({ success: false, message: 'Expense not found' });
      }

      return res.status(200).json({
        success: true,
        data: tx,
      });
    } catch (error) {
      console.error('[ExpensesController] getExpenseById error:', error);
      return res.status(500).json({ success: false, message: error.message });
    }
  }

  static async createExpense(req, res) {
    try {
      const userId = req.user.id;
      const {
        title,
        note,
        amount,
        category,
        date,
        accountId,
        paymentMode,
        status = 'PAID',
        supplierId,
        supplierName,
        gstRate,
        gstin,
        taxableAmount,
        cgst,
        sgst,
        igst,
        totalGst,
        invoiceNumber,
        receiptUrl,
        mode = 'BUSINESS',
      } = req.body;

      if (!Number.isFinite(Number(amount)) || Number(amount) <= 0) {
        return res.status(400).json({ success: false, message: 'Valid positive amount is required' });
      }

      if (!category || !category.trim()) {
        return res.status(400).json({ success: false, message: 'Expense category is required' });
      }

      const expenseTitle = (title && title.trim()) || (note && note.trim()) || `${category} Expense`;

      const amtNum = Number(Number(amount).toFixed(2));

      let taxType = null;
      let rateNum = null;
      let calcTaxable = null;
      let calcTotalGst = null;
      let calcCgst = null;
      let calcSgst = null;
      let calcIgst = null;

      const resolvedType = resolveTaxType(req.body);

      if (gstRate !== undefined && gstRate !== null) {
        taxType = resolvedType;

        const gst = calculateExpenseGst(
          amtNum, gstRate, taxType
        );

        rateNum = gst.gstRate;
        calcTaxable = gst.taxableAmount;
        calcTotalGst = gst.totalGst;
        calcCgst = gst.cgst;
        calcSgst = gst.sgst;
        calcIgst = gst.igst;
      } else if (
        req.body.taxType !== undefined ||
        Number(cgst || 0) > 0 ||
        Number(sgst || 0) > 0 ||
        Number(igst || 0) > 0 ||
        Number(totalGst || 0) > 0
      ) {
        throw Object.assign(
          new Error('GST rate is required for taxable expenses'),
          { statusCode: 400 }
        );
      }

      const normalizedStatus = String(status).toUpperCase();

      if (!['PAID', 'SETTLED', 'PENDING', 'UNPAID'].includes(normalizedStatus)) {
        return res.status(400).json({
          success: false,
          message: 'Invalid expense payment status',
        });
      }
      const settledStatus = ['PAID', 'SETTLED'].includes(normalizedStatus)
        ? 'SETTLED'
        : normalizedStatus;

      return await executeExpenseOperation(
        req, res, '/expenses', async connection => {
        const tx = await TransactionModel.create({
        userId,
        accountType: mode,
        type: 'DEBIT',
        category: category.trim(),
        amount: amtNum,
        accountId: accountId || null,
        paymentMode: paymentMode || 'BANK_TRANSFER',
        date: date || new Date().toISOString(),
        note: expenseTitle,
        referenceType: 'BUSINESS_EXPENSE',
        status: settledStatus,
        supplierId: supplierId || null,
        supplierName: supplierName || null,
        taxType,
        gstRate: rateNum,
        gstin: gstin || null,
        taxableAmount: calcTaxable,
        cgst: calcCgst,
        sgst: calcSgst,
        igst: calcIgst,
        totalGst: calcTotalGst,
        invoiceNumber: invoiceNumber || null,
        receiptUrl: receiptUrl || null,
      }, connection);

      const account = accountId && settledStatus === 'SETTLED'
        ? connection
          ? await FinanceAccountRepository.findById(
              accountId, userId, connection
            )
          : await FinanceProfileModel.getAccountById(
              accountId, userId
            )
        : null;

      return {
        statusCode: 201,
        body: {
          success: true,
          message: settledStatus === 'SETTLED'
            ? 'Business expense recorded and settled successfully'
            : 'Pending expense recorded successfully',
          data: {
            ...tx,
            status: settledStatus,
            updatedAccount: account ? {
              id: account.id,
              accountName: account.accountName || account.name,
              balance: account.balance,
              mode: account.mode,
              status: account.status,
            } : null,
          },
        },
      };
      });
    } catch (error) {
      console.error('[ExpensesController] createExpense error:', error);
      return res.status(400).json({ success: false, message: error.message });
    }
  }

  static async updateExpense(req, res) {
    try {
      const userId = req.user.id;
      const { id } = req.params;

      return await executeExpenseOperation(
        req, res, `/expenses/${id}`, async connection => {

      const tx = connection
        ? await FinanceTransactionRepository.findById(
            id, connection, true
          )
        : await TransactionModel.findById(id);
      if (!tx || String(tx.userId) !== String(userId) || tx.type !== 'DEBIT') {
        throw Object.assign(
          new Error('Expense not found'),
          { statusCode: 404 }
        );
      }

      const updates = { ...req.body };

      if (updates.amount !== undefined) {
        if (
          !Number.isFinite(Number(updates.amount)) ||
          Number(updates.amount) <= 0
        ) {
          throw Object.assign(
            new Error('Valid positive amount is required'),
            { statusCode: 400 }
          );
        }

        updates.amount = Number(
          Number(updates.amount).toFixed(2)
        );
      }

      if (updates.status !== undefined) {
        updates.status = String(updates.status).toUpperCase();

        if (!['PAID', 'SETTLED', 'PENDING', 'UNPAID'].includes(updates.status)) {
          throw Object.assign(
            new Error('Invalid expense payment status'),
            { statusCode: 400 }
          );
        }

        if (updates.status === 'PAID') {
          updates.status = 'SETTLED';
        }
      }

      const gstFields = [
        'gstRate', 'taxType', 'taxableAmount',
        'totalGst', 'cgst', 'sgst', 'igst'
      ];

      const hasGstUpdates = gstFields.some(
        field => updates[field] !== undefined
      );

      const existingHasGst =
        Number(tx.gstRate || 0) > 0 ||
        Number(tx.taxableAmount || 0) > 0 ||
        tx.taxType === 'INTERSTATE' ||
        tx.taxType === 'INTRASTATE';

      if (
        hasGstUpdates ||
        (updates.amount !== undefined && existingHasGst)
      ) {
        const taxType = resolveTaxType(updates, tx);

        const amount = updates.amount !== undefined
          ? updates.amount
          : tx.amount;

        const rate = updates.gstRate !== undefined
          ? updates.gstRate
          : tx.gstRate;

        const disableGst =
          updates.taxType === undefined &&
          updates.gstRate === 0 &&
          updates.gstin === '' &&
          updates.taxableAmount === 0 &&
          ['totalGst', 'cgst', 'sgst', 'igst'].every(
            field => updates[field] === 0
          );

        if (disableGst) {
          Object.assign(updates, {
            taxType: null,
            gstRate: 0,
            taxableAmount: 0,
            totalGst: 0,
            cgst: 0,
            sgst: 0,
            igst: 0,
          });
        } else {
          Object.assign(
            updates,
            calculateExpenseGst(amount, rate, taxType),
            { taxType }
          );
        }
      }

      if (updates.title && !updates.note) {
        updates.note = updates.title;
      }

      const updatedTx = await TransactionModel.update(
        id, userId, updates, connection
      );

      if (!updatedTx) {
        throw Object.assign(
          new Error('Expense not found'),
          { statusCode: 404 }
        );
      }

      return {
        statusCode: 200,
        body: {
          success: true,
          message: 'Expense updated successfully',
          data: updatedTx,
        },
      };
      });
    } catch (error) {
      console.error('[ExpensesController] updateExpense error:', error);
      return res.status(error.statusCode || 400).json({
        success: false,
        message: error.message,
      });
    }
  }

  static async deleteExpense(req, res) {
    try {
      const userId = req.user.id;
      const { id } = req.params;

      return await executeExpenseOperation(
        req, res, `/expenses/${id}`, async connection => {

      const tx = connection
        ? await FinanceTransactionRepository.findById(
            id, connection, true
          )
        : await TransactionModel.findById(id);
      if (!tx || String(tx.userId) !== String(userId) || tx.type !== 'DEBIT') {
        throw Object.assign(
          new Error('Expense not found'),
          { statusCode: 404 }
        );
      }

      const deleted = await TransactionModel.delete(
        id, userId, connection
      );
      if (!deleted) {
        throw Object.assign(
          new Error('Expense not found'),
          { statusCode: 404 }
        );
      }

      return {
        statusCode: 200,
        body: {
          success: true,
          message: 'Expense deleted successfully',
        },
      };
      });
    } catch (error) {
      console.error('[ExpensesController] deleteExpense error:', error);
      return res.status(error.statusCode || 500).json({
        success: false,
        message: error.message,
      });
    }
  }

  static async getCategories(req, res) {
    try {
      return res.status(200).json({
        success: true,
        data: ExpensesController.standardCategories,
      });
    } catch (error) {
      return res.status(500).json({ success: false, message: error.message });
    }
  }
}

module.exports = ExpensesController;
