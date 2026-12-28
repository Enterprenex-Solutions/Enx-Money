const subscriptionModel = require('../models/subscription.model');
const paymentModel = require('../models/payment.model');
const invoiceModel = require('../models/subscriptionInvoice.model');
const razorpayService = require('./razorpay.service');

const {
  query,
  isConnected,
  inMemoryStore,
  withSubscriptionTransaction
} = require('../config/db.config');

function httpError(statusCode, message) {
  return Object.assign(new Error(message), { statusCode });
}

async function lockOrder(orderId) {
  if (!isConnected()) {
    return paymentModel.getPaymentByOrderId(orderId);
  }

  const [payment] = await query(
    'SELECT * FROM subscription_payments WHERE order_id = ? FOR UPDATE',
    [orderId]
  );

  return payment || null;
}

async function findInvoice(paymentId, userId) {
  if (!isConnected()) {
    return [...inMemoryStore.subscriptionInvoices.values()]
      .find(i => i.payment_id === paymentId &&
                 i.user_id === userId) || null;
  }

  const [invoice] = await query(
    'SELECT * FROM subscription_invoices WHERE payment_id = ? AND user_id = ?',
    [paymentId, userId]
  );

  return invoice || null;
}

async function findSubscription(id, userId) {
  if (!isConnected()) {
    const sub = inMemoryStore.subscriptions.get(id);
    return sub?.user_id === userId ? sub : null;
  }

  const [sub] = await query(
    'SELECT * FROM subscriptions WHERE id = ? AND user_id = ?',
    [id, userId]
  );

  return sub || null;
}

function periodEndFor(start, billingCycle) {
  const end = new Date(start);
  const originalDay = end.getDate();

  end.setDate(1);
  end.setMonth(
    end.getMonth() + (billingCycle === 'YEARLY' ? 12 : 1)
  );

  const lastDay = new Date(
    end.getFullYear(),
    end.getMonth() + 1,
    0
  ).getDate();

  end.setDate(Math.min(originalDay, lastDay));
  return end;
}

async function fulfillSubscription({
  orderId,
  paymentId,
  capturedPayment,
  actorUserId,
  user
}) {
  if (!isConnected() && !razorpayService.IS_SIMULATOR) {
    throw httpError(503, 'Payment database unavailable');
  }

  return withSubscriptionTransaction(async () => {
    const payment = await lockOrder(orderId);

    if (!payment) {
      throw httpError(404, 'Payment order not found');
    }

    if (actorUserId && payment.user_id !== actorUserId) {
      throw httpError(403, 'Payment ownership mismatch');
    }

    if (
      capturedPayment?.id !== paymentId ||
      capturedPayment?.order_id !== orderId ||
      capturedPayment?.status !== 'captured' ||
      capturedPayment?.currency !== payment.currency ||
      Number(capturedPayment?.amount) !==
        Math.round(Number(payment.amount) * 100)
    ) {
      throw httpError(400, 'Captured payment details mismatch');
    }

    // Idempotent response for previously completed payments.
    if (payment.status === 'SUCCESS') {
      if (payment.gateway_payment_id !== paymentId) {
        throw httpError(409, 'Payment ID mismatch');
      }

      const invoice = await findInvoice(
        payment.id, payment.user_id
      );

      const subscription = invoice &&
        await findSubscription(
          invoice.subscription_id, payment.user_id
        );

      if (!invoice || !subscription) {
        throw httpError(409, 'Payment reconciliation required');
      }

      return {
        subscription,
        invoice,
        idempotent: true
      };
    }

    if (!['CREATED', 'PENDING', 'FAILED'].includes(payment.status)) {
      throw httpError(409, 'Payment cannot be activated');
    }

    // Serialize activations for the same user in MySQL.
    if (isConnected()) {
      const [owner] = await query(
        'SELECT id FROM users WHERE id = ? FOR UPDATE',
        [payment.user_id]
      );

      if (!owner) {
        throw httpError(404, 'Subscription owner not found');
      }
    }

    const plan = await subscriptionModel.getPlanById(
      payment.plan_id
    );

    if (!plan || plan.name === 'FREE') {
      throw httpError(400, 'Invalid purchased plan');
    }

    if (!['MONTHLY', 'YEARLY'].includes(payment.billing_cycle)) {
      throw httpError(400, 'Invalid billing cycle');
    }

    // Stored payment amount already includes GST.
    const grossPaise = Math.round(Number(payment.amount) * 100);

    const discountPaise = Math.round(
      Number(payment.discount_amount || 0) * 100
    );

    if (
      !Number.isSafeInteger(grossPaise) ||
      grossPaise < 100 ||
      !Number.isSafeInteger(discountPaise) ||
      discountPaise < 0
    ) {
      throw httpError(400, 'Invalid stored payment amount');
    }

    const taxablePaise = Math.round(grossPaise / 1.18);
    const subtotal = (taxablePaise + discountPaise) / 100;

    const now = new Date();
    const periodEnd = periodEndFor(now, payment.billing_cycle);

    const existing = await subscriptionModel.getUserSubscription(
      payment.user_id
    );

    if (existing?.id) {
      await subscriptionModel.updateSubscription(existing.id, {
        status: 'CANCELLED'
      });
    }

    const subscription = await subscriptionModel.createSubscription({
      user_id: payment.user_id,
      plan_id: payment.plan_id,
      status: 'ACTIVE',
      billing_cycle: payment.billing_cycle,
      start_date: now,
      current_period_start: now,
      current_period_end: periodEnd,
      auto_renew: false
    });

    const invoice = await invoiceModel.createInvoice({
      user_id: payment.user_id,
      subscription_id: subscription.id,
      payment_id: payment.id,
      plan_name: plan.display_name,
      billing_cycle: payment.billing_cycle,
      subtotal,
      discount: discountPaise / 100,
      billing_name: user?.name || user?.email || 'Valued Customer',
      billing_email: user?.email || null
    });

    if (Math.round(Number(invoice.total) * 100) !== grossPaise) {
      throw httpError(409, 'Invoice total does not match payment');
    }

    const updated = await paymentModel.updatePaymentStatus(
      orderId,
      'SUCCESS',
      {
        payment_id: paymentId,
        method: capturedPayment.method
      }
    );

    if (!updated) {
      throw httpError(409, 'Payment update failed');
    }

    if (isConnected()) {
      await query(
        'UPDATE subscription_payments SET subscription_id = ? WHERE id = ?',
        [subscription.id, payment.id]
      );
    } else {
      inMemoryStore.subscriptionPayments.set(payment.id, {
        ...updated,
        subscription_id: subscription.id
      });
    }

    return {
      subscription,
      invoice,
      idempotent: false
    };
  });
}

module.exports = {
  fulfillSubscription,
  httpError
};
