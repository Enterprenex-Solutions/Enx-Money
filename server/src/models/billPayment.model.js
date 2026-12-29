/**
 * ENX Money — Bill Payments & Recharge Transaction Model
 * Persists quotes, transactions, status transitions, reconciliation & audit logs.
 * Uses MySQL when connected (via db.config.js) with In-Memory + disk resilience fallback.
 */
const fs = require('fs');
const path = require('path');
const { randomUUID } = require('crypto');
const db = require('../config/db.config');
const {
  TRANSACTION_STATUSES,
  maskAccountReference,
  hashAccountReference,
  calculateProviderCommissionPaise,
} = require('../services/billPayment/billProvider.adapter');

const STORE_FILE = process.env.NODE_ENV === 'test'
  ? path.join(__dirname, '../../database/bill_payments_store.test.json')
  : path.join(__dirname, '../../database/bill_payments_store.json');

const quotesStore = new Map();
const txStore = new Map();
const idempotencyStore = new Map();
const auditStore = new Map();
const savedBillersStore = new Map();

function loadDiskStore() {
  if (process.env.NODE_ENV === 'test') return;
  try {
    if (fs.existsSync(STORE_FILE)) {
      const parsed = JSON.parse(fs.readFileSync(STORE_FILE, 'utf8'));
      if (Array.isArray(parsed.transactions)) {
        for (const tx of parsed.transactions) {
          if (tx && tx.id) txStore.set(tx.id, tx);
        }
      }
      if (Array.isArray(parsed.auditLogs)) {
        for (const log of parsed.auditLogs) {
          const list = auditStore.get(log.transactionId) || [];
          list.push(log);
          auditStore.set(log.transactionId, list);
        }
      }
      if (Array.isArray(parsed.savedBillers)) {
        for (const sb of parsed.savedBillers) {
          if (sb && sb.id) savedBillersStore.set(sb.id, sb);
        }
      }
    }
  } catch (_) {
    // Ignore corrupt cache in fallback
  }
}

function saveDiskStore() {
  if (process.env.NODE_ENV === 'test') return;
  try {
    const dir = path.dirname(STORE_FILE);
    if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
    const allLogs = [];
    for (const logs of auditStore.values()) allLogs.push(...logs);
    fs.writeFileSync(
      STORE_FILE,
      JSON.stringify({
        transactions: Array.from(txStore.values()).slice(-1000),
        auditLogs: allLogs.slice(-3000),
        savedBillers: Array.from(savedBillersStore.values()).slice(-1000),
      }, null, 2)
    );
  } catch (_) {
    // Safe fallback
  }
}

loadDiskStore();

function fail(message, statusCode = 400, code = 'BILL_PAYMENT_ERROR') {
  const err = new Error(message);
  err.statusCode = statusCode;
  err.code = code;
  throw err;
}

function publicTransaction(tx) {
  if (!tx) return null;
  const copy = { ...tx };
  delete copy.rawAccountRef;
  delete copy.accountHash;
  return copy;
}

function appendAuditLog(transactionId, { actorType = 'SYSTEM', actorId = null, eventName, fromStatus = null, toStatus = null, metadata = {} }) {
  const entry = {
    id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    transactionId,
    actorType,
    actorId: actorId ? String(actorId) : null,
    eventName,
    fromStatus,
    toStatus,
    metadata,
    createdAt: new Date().toISOString(),
  };
  const logs = auditStore.get(transactionId) || [];
  logs.push(entry);
  auditStore.set(transactionId, logs);

  if (db.isConnected()) {
    db.query(
      `INSERT INTO bill_payment_audit_logs
       (transaction_id, actor_type, actor_id, event_name, from_status, to_status, metadata)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
      [transactionId, entry.actorType, entry.actorId, eventName, fromStatus, toStatus, JSON.stringify(metadata)]
    ).catch(() => {});
  }
  saveDiskStore();
  return entry;
}

class BillPaymentModel {
  static createQuote(userId, payload) {
    if (!userId) fail('Authentication required', 401);
    const id = randomUUID();
    const quote = {
      id,
      userId: String(userId),
      category: payload.category,
      billerId: payload.billerId,
      billerName: payload.billerName,
      maskedAccountRef: maskAccountReference(payload.accountReference),
      accountHash: hashAccountReference(payload.accountReference),
      rawAccountRef: String(payload.accountReference || '').trim(),
      customerParams: payload.customerParams || {},
      billSummary: payload.billSummary || null,
      amountPaise: Number(payload.amountPaise),
      currency: payload.currency || 'INR',
      providerMode: payload.providerMode || 'MOCK',
      expiresAt: Date.now() + 10 * 60 * 1000,
      createdAt: new Date().toISOString(),
    };
    quotesStore.set(id, quote);
    return {
      ...quote,
      rawAccountRef: undefined,
      accountHash: undefined,
    };
  }

  static getQuote(userId, quoteId) {
    const q = quotesStore.get(quoteId);
    if (!q || q.userId !== String(userId)) {
      return null;
    }
    if (Date.now() > q.expiresAt) {
      fail('Bill quote expired. Please fetch the bill or select plan again.', 409, 'QUOTE_EXPIRED');
    }
    return q;
  }

  static createTransaction(userId, {
    quoteId = null,
    category,
    billerId,
    billerName,
    accountReference,
    customerParams = {},
    amountPaise,
    currency = 'INR',
    paymentMethod = 'RAZORPAY_UPI',
    gatewayOrderId = null,
    paymentIntentId = null,
    idempotencyKey = null,
    providerMode = 'MOCK',
    simulateOutcome = null,
  }) {
    if (!userId) fail('Authentication required', 401);
    const uid = String(userId);
    const amount = parseInt(amountPaise, 10);
    if (!Number.isFinite(amount) || amount < 100) {
      fail('Bill payment amount must be at least ₹1.00 (100 paise).', 400);
    }

    const accountHash = hashAccountReference(accountReference);

    // 1. Idempotency protection by userId + idempotencyKey
    if (idempotencyKey) {
      const idemComposite = `${uid}:${idempotencyKey}`;
      const existingId = idempotencyStore.get(idemComposite);
      if (existingId && txStore.has(existingId)) {
        const existing = txStore.get(existingId);
        return { transaction: publicTransaction(existing), deduplicated: true };
      }
    }

    // 2. Duplicate in-flight protection (within 60s for same account, biller & amount)
    const nowMs = Date.now();
    for (const existing of txStore.values()) {
      if (
        existing.userId === uid &&
        existing.billerId === billerId &&
        existing.accountHash === accountHash &&
        existing.amountPaise === amount &&
        ['INITIATED', 'PAYMENT_PENDING', 'PAYMENT_SUCCESS', 'PROCESSING'].includes(existing.status) &&
        nowMs - new Date(existing.createdAt).getTime() < 60 * 1000
      ) {
        fail(
          'A payment for this account and amount is already in progress. Please check transaction history before retrying.',
          409,
          'DUPLICATE_PAYMENT_PREVENTED'
        );
      }
    }

    const id = randomUUID();
    const maskedAccountRef = maskAccountReference(accountReference);
    const nowIso = new Date().toISOString();

    const tx = {
      id,
      quoteId,
      userId: uid,
      category,
      billerId,
      billerName,
      maskedAccountRef,
      accountHash,
      rawAccountRef: String(accountReference || '').trim(),
      customerName: customerParams.customerName || null,
      customerParams: { ...customerParams },
      amountPaise: amount,
      convenienceFeePaise: 0,
      providerChargesPaise: 0,
      providerCommissionPaise: providerMode === 'LIVE' ? 0 : calculateProviderCommissionPaise(category, amount),
      netEarningsPaise: providerMode === 'LIVE' ? 0 : calculateProviderCommissionPaise(category, amount),
      refundAdjustmentPaise: 0,
      currency,
      paymentMethod,
      gatewayOrderId,
      gatewayPaymentId: null,
      paymentIntentId,
      providerTxRef: null,
      providerResponseRef: null,
      status: gatewayOrderId ? 'PAYMENT_PENDING' : 'INITIATED',
      settlementStatus: 'NOT_STARTED',
      refundStatus: null,
      refundRef: null,
      failureReason: null,
      idempotencyKey: idempotencyKey || null,
      providerMode,
      simulateOutcome,
      simulated: providerMode !== 'LIVE',
      paidAt: null,
      reconciledAt: null,
      createdAt: nowIso,
      updatedAt: nowIso,
    };

    txStore.set(id, tx);
    if (idempotencyKey) {
      idempotencyStore.set(`${uid}:${idempotencyKey}`, id);
    }

    appendAuditLog(id, {
      actorType: 'USER',
      actorId: uid,
      eventName: 'TRANSACTION_INITIATED',
      fromStatus: null,
      toStatus: tx.status,
      metadata: { category, billerId, amountPaise: amount, paymentMethod, gatewayOrderId },
    });

    if (db.isConnected()) {
      db.query(
        `INSERT INTO bill_payment_transactions
         (id, quote_id, user_id, category, biller_id, biller_name, masked_account_ref, account_hash,
          customer_params, amount_paise, currency, payment_method, gateway_order_id, payment_intent_id,
          status, idempotency_key, provider_mode)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          tx.id, tx.quoteId, tx.userId, tx.category, tx.billerId, tx.billerName,
          tx.maskedAccountRef, tx.accountHash, JSON.stringify(tx.customerParams),
          tx.amountPaise, tx.currency, tx.paymentMethod, tx.gatewayOrderId, tx.paymentIntentId,
          tx.status, tx.idempotencyKey, tx.providerMode,
        ]
      ).catch(() => {});
    }

    saveDiskStore();
    return { transaction: publicTransaction(tx), deduplicated: false };
  }

  static getRawById(id) {
    return txStore.get(id) || null;
  }

  static getById(id, userId = null, isAdmin = false) {
    const tx = txStore.get(id);
    if (!tx) return null;
    if (!isAdmin && userId !== null && tx.userId !== String(userId)) {
      return null;
    }
    return publicTransaction(tx);
  }

  static findByGatewayOrderId(orderId) {
    for (const tx of txStore.values()) {
      if (tx.gatewayOrderId === orderId) return tx;
    }
    return null;
  }

  static findByProviderTxRef(providerTxRef) {
    for (const tx of txStore.values()) {
      if (tx.providerTxRef === providerTxRef) return tx;
    }
    return null;
  }

  static updateStatus(id, nextStatus, updates = {}, audit = {}) {
    const tx = txStore.get(id);
    if (!tx) fail('Transaction not found', 404);
    if (!TRANSACTION_STATUSES.includes(nextStatus)) {
      fail(`Invalid bill payment status: ${nextStatus}`, 400);
    }

    const previousStatus = tx.status;
    tx.status = nextStatus;
    if (nextStatus === 'SUCCESS') tx.settlementStatus = 'SETTLED';
    else if (nextStatus === 'PROCESSING' || nextStatus === 'PAYMENT_SUCCESS') tx.settlementStatus = 'PENDING';
    else if (nextStatus === 'REFUNDED') {
      tx.settlementStatus = 'FAILED_REFUNDED';
      tx.refundAdjustmentPaise = tx.amountPaise;
    } else if (nextStatus === 'FAILED') tx.settlementStatus = 'FAILED';
    Object.assign(tx, updates);
    tx.updatedAt = new Date().toISOString();

    appendAuditLog(id, {
      actorType: audit.actorType || 'SYSTEM',
      actorId: audit.actorId || null,
      eventName: audit.eventName || `STATUS_${nextStatus}`,
      fromStatus: previousStatus,
      toStatus: nextStatus,
      metadata: audit.metadata || {},
    });

    if (db.isConnected()) {
      db.query(
        `UPDATE bill_payment_transactions
         SET status = ?, gateway_payment_id = ?, provider_tx_ref = ?, provider_response_ref = ?,
             refund_status = ?, refund_ref = ?, failure_reason = ?, paid_at = ?, reconciled_at = ?
         WHERE id = ?`,
        [
          tx.status,
          tx.gatewayPaymentId,
          tx.providerTxRef,
          tx.providerResponseRef,
          tx.refundStatus,
          tx.refundRef,
          tx.failureReason,
          tx.paidAt ? new Date(tx.paidAt) : null,
          tx.reconciledAt ? new Date(tx.reconciledAt) : null,
          tx.id,
        ]
      ).catch(() => {});
    }

    saveDiskStore();
    return publicTransaction(tx);
  }

  static listForUser(userId, filters = {}) {
    if (!userId) fail('Authentication required', 401);
    return BillPaymentModel.listAll({ ...filters, userId: String(userId) });
  }

  static listAll(filters = {}) {
    const { userId, category, status, from, to, search, pendingOnly, failedOnly } = filters;
    let items = Array.from(txStore.values());

    if (userId) {
      items = items.filter((t) => t.userId === String(userId));
    }
    if (category && category !== 'ALL') {
      const cat = String(category).trim().toUpperCase();
      items = items.filter((t) => t.category === cat);
    }
    if (status && status !== 'ALL') {
      const st = String(status).trim().toUpperCase();
      items = items.filter((t) => t.status === st);
    }
    if (pendingOnly === 'true' || pendingOnly === true) {
      items = items.filter((t) => ['PAYMENT_PENDING', 'PAYMENT_SUCCESS', 'PROCESSING', 'REFUND_PENDING'].includes(t.status));
    }
    if (failedOnly === 'true' || failedOnly === true) {
      items = items.filter((t) => t.status === 'FAILED');
    }
    if (from) {
      const fromMs = new Date(from).getTime();
      if (!Number.isNaN(fromMs)) {
        items = items.filter((t) => new Date(t.createdAt).getTime() >= fromMs);
      }
    }
    if (to) {
      const toDate = new Date(to);
      if (!Number.isNaN(toDate.getTime())) {
        toDate.setHours(23, 59, 59, 999);
        items = items.filter((t) => new Date(t.createdAt).getTime() <= toDate.getTime());
      }
    }
    if (search) {
      const q = String(search).trim().toLowerCase();
      items = items.filter(
        (t) =>
          t.id.toLowerCase().includes(q) ||
          (t.billerName && t.billerName.toLowerCase().includes(q)) ||
          (t.maskedAccountRef && t.maskedAccountRef.toLowerCase().includes(q)) ||
          (t.providerTxRef && t.providerTxRef.toLowerCase().includes(q)) ||
          (t.gatewayPaymentId && t.gatewayPaymentId.toLowerCase().includes(q))
      );
    }

    return items
      .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime())
      .map(publicTransaction);
  }

  static getAuditLogs(transactionId) {
    return auditStore.get(transactionId) || [];
  }

  static getReceipt(transactionId, userId = null, isAdmin = false) {
    const tx = BillPaymentModel.getById(transactionId, userId, isAdmin);
    if (!tx) fail('Transaction not found', 404);
    if (!['SUCCESS', 'PROCESSING', 'PAYMENT_SUCCESS', 'REFUND_PENDING', 'REFUNDED'].includes(tx.status)) {
      fail('Receipt is only available for paid or settled transactions.', 409, 'RECEIPT_UNAVAILABLE');
    }

    return {
      receiptNumber: `ENX-BBPS-${tx.id.slice(0, 8).toUpperCase()}`,
      transactionId: tx.id,
      category: tx.category,
      billerId: tx.billerId,
      billerName: tx.billerName,
      customerName: tx.customerName || null,
      maskedAccountRef: tx.maskedAccountRef,
      amountPaise: tx.amountPaise,
      amountRupees: Number((tx.amountPaise / 100).toFixed(2)),
      currency: tx.currency,
      paymentMethod: tx.paymentMethod,
      gatewayOrderId: tx.gatewayOrderId,
      gatewayPaymentId: tx.gatewayPaymentId,
      providerTxRef: tx.providerTxRef,
      providerResponseRef: tx.providerResponseRef,
      convenienceFeePaise: tx.convenienceFeePaise || 0,
      status: tx.status,
      settlementStatus: tx.settlementStatus || tx.status,
      refundStatus: tx.refundStatus,
      refundRef: tx.refundRef,
      paidAt: tx.paidAt,
      createdAt: tx.createdAt,
      simulated: tx.simulated,
      providerMode: tx.providerMode,
    };
  }

  static saveBiller(userId, { category, billerId, billerName, accountReference, customerParams = {}, nickname = '' }) {
    if (!userId) fail('Authentication required', 401);
    const uid = String(userId);
    const rawRef = String(accountReference || '').trim();
    if (!category || !billerId || !rawRef) {
      fail('category, billerId and accountReference are required to save a biller', 400);
    }

    const accountHash = hashAccountReference(rawRef);
    const nowIso = new Date().toISOString();

    for (const existing of savedBillersStore.values()) {
      if (existing.userId === uid && existing.billerId === billerId && existing.accountHash === accountHash) {
        existing.nickname = nickname ? String(nickname).trim().slice(0, 50) : existing.nickname;
        existing.customerParams = { ...customerParams };
        existing.updatedAt = nowIso;
        saveDiskStore();
        return publicTransaction(existing);
      }
    }

    const id = randomUUID();
    const record = {
      id,
      userId: uid,
      category: String(category).toUpperCase(),
      billerId: String(billerId).toUpperCase(),
      billerName: String(billerName || billerId),
      nickname: String(nickname || billerName || billerId).trim().slice(0, 50),
      maskedAccountRef: maskAccountReference(rawRef),
      accountHash,
      rawAccountRef: rawRef,
      customerParams: { ...customerParams },
      createdAt: nowIso,
      updatedAt: nowIso,
    };
    savedBillersStore.set(id, record);
    saveDiskStore();
    return publicTransaction(record);
  }

  static listSavedBillers(userId) {
    if (!userId) fail('Authentication required', 401);
    const uid = String(userId);
    return Array.from(savedBillersStore.values())
      .filter((sb) => sb.userId === uid)
      .sort((a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime())
      .map(publicTransaction);
  }

  static getSavedBillerRaw(id, userId) {
    const sb = savedBillersStore.get(id);
    if (!sb || sb.userId !== String(userId)) return null;
    return sb;
  }

  static deleteSavedBiller(id, userId) {
    const sb = savedBillersStore.get(id);
    if (!sb || sb.userId !== String(userId)) fail('Saved biller not found', 404);
    savedBillersStore.delete(id);
    saveDiskStore();
    return true;
  }

  static _resetTestStore() {
    if (process.env.NODE_ENV === 'test') {
      quotesStore.clear();
      txStore.clear();
      idempotencyStore.clear();
      auditStore.clear();
      savedBillersStore.clear();
    }
  }
}

module.exports = BillPaymentModel;
