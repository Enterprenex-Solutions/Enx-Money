const crypto = require('crypto');
const db = require('../config/db.config');

// temporarily storing and fetching intents
const store = db.inMemoryStore.paymentIntents;

// Setting a limit to transactions that can be performed through it
const MIN_PAISE = 100; // 1 rupee min
const MAX_PAISE = 10000000; // 1 lac rupee

function createIntent({ userId, amountPaise, currency = 'INR', purpose, referenceId = null }) {
    if (!userId) {
        const e = new Error('Authentication required.');
        e.statusCode = 401;
        throw e;
    }
    const amount = parseInt(amountPaise, 10);
    if (isNaN(amount) || amount < MIN_PAISE || amount > MAX_PAISE) {
        const e = new Error(`Amount must be inbetween ${MIN_PAISE} and ${MAX_PAISE} paise.`);
        e.statusCode = 400;
        throw e;
    }
    const intent = {
        id: `pi_${crypto.randomUUID()}`,
        userId,
        amount,
        currency,
        purpose: purpose || 'GENERIC',
        referenceId,
        providerOrderId: null,
        paymentId: null,
        status: 'CREATED',
        createdAt: new Date().toISOString(),
        paidAt: null,
    };
    store.set(intent.id, intent);
    return intent;
}

function attachProviderOrder(intentId, providerOrderId) {
    const intent = store.get(intentId);
    if (!intent) return null;
    intent.providerOrderId = providerOrderId;
    intent.status = 'PENDING';
    store.set(intentId, intent);
    return intent;
}

function findByProviderOrderId(orderId) {
    for (const intent of store.values()) if (intent.providerOrderId === orderId) return intent;
    return null;
}

// First successful payment verification triggers state change, this will stop duplicate payments
function markPaid(intentId, paymentId) {
    const intent = store.get(intentId);
    if (!intent) {
        return { ok: false, reason: 'NOT_FOUND' };
    }
    if (intent.status === 'PAID') {
        return { ok: true, alreadyPaid: true, intent };
    }
    intent.status = 'PAID';
    intent.paymentId = paymentId;
    intent.paidAt = new Date().toISOString();
    store.set(intentId, intent);
    return { ok: true, alreadyPaid: false, intent }
}

module.exports = { createIntent, attachProviderOrder, findByProviderOrderId, markPaid };