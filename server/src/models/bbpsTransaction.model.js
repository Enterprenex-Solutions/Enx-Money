const { randomUUID } = require('crypto');
const simulator = require('../services/bbpsSimulator.service');

const quotes = new Map();
const transactions = new Map();

function fail(message, statusCode = 400) {
  throw Object.assign(new Error(message), { statusCode });
}

class BbpsTransactionModel {
  static buildQuote(userId, data = {}) {
    if (!userId) fail('Authentication required', 401);

    let amountPaise;
    let reference;
    let providerId;

    if (data.type === 'MOBILE_RECHARGE') {
      if (
        typeof data.mobileNumber !== 'string' ||
        !/^900000000[123]$/.test(data.mobileNumber)
      ) {
        fail('Use test mobile 9000000001, 9000000002 or 9000000003');
      }

      const plan = simulator.getPlans(data.operator)
        .find(item => item.id === data.planId);

      if (!plan) fail('Invalid recharge plan');

      amountPaise = plan.amountPaise;
      reference = data.mobileNumber;
      providerId = data.operator;
    } else if (data.type === 'GAS_BILL') {
      if (typeof data.consumerNumber !== 'string') {
        fail('Invalid consumer number');
      }

      const bill = simulator.fetchGasBill(
        data.providerId,
        data.consumerNumber
      );

      amountPaise = bill.amountPaise;
      reference = data.consumerNumber;
      providerId = data.providerId;
    } else {
      fail('Unsupported bill payment type');
    }

    const quote = {
      id: randomUUID(),
      userId: String(userId),
      type: data.type,
      providerId,
      reference,
      amountPaise,
      currency: 'INR',
      transactionId: null,
      expiresAt: Date.now() + 5 * 60 * 1000,
      simulated: true,
    };

    return quote;
  }

  static createQuote(userId, data = {}) {
    const quote = this.buildQuote(userId, data);
    quotes.set(quote.id, quote);
    return this.publicQuote(quote);
  }

  static publicQuote(quote) {
    return {
      id: quote.id,
      type: quote.type,
      providerId: quote.providerId,
      amountPaise: quote.amountPaise,
      currency: quote.currency,
      expiresAt: quote.expiresAt,
      simulated: true,
    };
  }

  static createTransaction(userId, quoteId) {
    if (!userId) fail('Authentication required', 401);

    const quote = quotes.get(quoteId);

    if (!quote || quote.userId !== String(userId)) {
      fail('Quote not found', 404);
    }

    // Repeated requests using the same quote return the same transaction.
    if (quote.transactionId) {
      return transactions.get(quote.transactionId);
    }

    const transaction = this.buildTransaction(quote);

    transactions.set(transaction.id, transaction);
    quote.transactionId = transaction.id;

    return transaction;
  }

  static buildTransaction(quote) {
    if (Date.now() >= quote.expiresAt) {
      fail('Quote expired', 409);
    }

    const result = simulator.simulatePayment(quote.reference);

    const transaction = {
      id: randomUUID(),
      userId: quote.userId,
      quoteId: quote.id,
      type: quote.type,
      providerId: quote.providerId,
      maskedReference: '****' + quote.reference.slice(-4),
      amountPaise: quote.amountPaise,
      currency: 'INR',
      providerReference: result.providerReference,
      status: result.status,
      simulated: true,
      createdAt: new Date().toISOString(),
    };

    return transaction;
  }

  static getTransaction(userId, id) {
    const transaction = transactions.get(id);

    if (!transaction ||
        transaction.userId !== String(userId)) {
      fail('Transaction not found', 404);
    }

    return transaction;
  }

  static reconcile(userId, id) {
    return this.applyReconcile(this.getTransaction(userId, id));
  }

  static applyReconcile(transaction) {

    // Test-only provider outcome.
    // Real reconciliation must query the authorized provider.
    if (transaction.status === 'PENDING') {
      transaction.status = 'SUCCESS';
      transaction.reconciledAt = new Date().toISOString();
    }

    return transaction;
  }

  static refund(userId, id) {
    return this.applyRefund(this.getTransaction(userId, id));
  }

  static applyRefund(transaction) {

    if (transaction.refund) {
      return transaction;
    }

    if (transaction.status !== 'SUCCESS') {
      fail('Only successful simulated payments can be refunded', 409);
    }

    transaction.refund = {
      id: randomUUID(),
      amountPaise: transaction.amountPaise,
      status: 'REFUNDED',
      simulated: true,
      createdAt: new Date().toISOString(),
    };

    transaction.status = 'REFUNDED';

    return transaction;
  }

  static getReceipt(userId, id) {
    return this.buildReceipt(this.getTransaction(userId, id));
  }

  static buildReceipt(transaction) {

    if (!['SUCCESS', 'REFUNDED'].includes(transaction.status)) {
      fail('Receipt unavailable for this transaction', 409);
    }

    return {
      receiptNumber: `QA-${transaction.id}`,
      transactionId: transaction.id,
      providerReference: transaction.providerReference,
      type: transaction.type,
      providerId: transaction.providerId,
      maskedReference: transaction.maskedReference,
      amountPaise: transaction.amountPaise,
      currency: transaction.currency,
      status: transaction.status,
      createdAt: transaction.createdAt,
      refund: transaction.refund || null,
      simulated: true,
      notice: 'TEST RECEIPT - No actual money transferred',
    };
  }

  static getHistory(userId) {
    if (!userId) fail('Authentication required', 401);

    return Array.from(transactions.values())
      .filter(item => item.userId === String(userId))
      .reverse();
  }
}

module.exports = BbpsTransactionModel;
