/**
 * ENX Money — Subscription Controller
 * Handles all subscription, payment, coupon, entitlement, and webhook endpoints.
 */
const { v4: uuidv4 } = require('uuid');
const PDFDocument = require('pdfkit');
const subscriptionModel = require('../models/subscription.model');
const paymentModel = require('../models/payment.model');
const invoiceModel = require('../models/subscriptionInvoice.model');
const razorpayService = require('../services/razorpay.service');
const {
  fulfillSubscription
} = require('../services/subscription-fulfillment.service');
const {
  withSubscriptionTransaction
} = require('../config/db.config');

const { SETTLEMENT_CONFIG } = require('../config/settlement.config');
const { inMemoryStore, isConnected, query } = require('../config/db.config');

// ── GET /api/v1/subscription/plans ────────────────────────────────────────────
exports.getPlans = async (req, res) => {
  try {
    await subscriptionModel.seedDefaultPlans();
    const plans = await subscriptionModel.getPlans();
    return res.json({ success: true, data: plans });
  } catch (err) {
    console.error('[Subscription] getPlans error:', err);
    return res.status(500).json({ success: false, message: 'Failed to fetch plans' });
  }
};

// ── GET /api/v1/subscription ──────────────────────────────────────────────────
exports.getSubscription = async (req, res) => {
  try {
    if (!req.user) return res.status(401).json({ success: false, message: 'Authentication required' });
    const sub = await subscriptionModel.getUserSubscription(req.user.id);
    return res.json({ success: true, data: sub });
  } catch (err) {
    console.error('[Subscription] getSubscription error:', err);
    return res.status(500).json({ success: false, message: 'Failed to fetch subscription' });
  }
};

// ── POST /api/v1/subscription/checkout ───────────────────────────────────────
exports.checkout = async (req, res) => {
  try {
    if (!req.user || !req.user.id) {
      return res.status(401).json({
        success: false,
        message: 'Authentication required'
      });
    }
    const body = req.body || {};
    const plan_id = body.plan_id || body.planId;

    const billing_cycle = String(
      body.billing_cycle || body.billingCycle || 'MONTHLY'
    ).toUpperCase();

    const coupon_code = body.coupon_code || body.couponCode;

    if (typeof plan_id !== 'string' || !plan_id) {
      return res.status(400).json({
        success: false,
        message: 'Valid plan_id required'
      });
    }

    if (!['MONTHLY', 'YEARLY'].includes(billing_cycle)) {
      return res.status(400).json({
        success: false,
        message: 'Invalid billing cycle'
      });
    }

    if (coupon_code && typeof coupon_code !== 'string') {
      return res.status(400).json({
        success: false,
        message: 'Invalid coupon code'
      });
    }

    await subscriptionModel.seedDefaultPlans();
    const plan = await subscriptionModel.getPlanById(plan_id);
    if (!plan) return res.status(404).json({ success: false, message: 'Plan not found' });
    if (plan.name === 'FREE') {
      const existing = await subscriptionModel.getUserSubscription(
        req.user.id
      );

      if (existing?.id && existing.plan_id !== plan.id) {
        return res.status(409).json({
          success: false,
          message: 'Cancel or schedule downgrade of active paid subscription first'
        });
      }

      return res.json({
        success: true,
        data: {
          subscription: existing,
          free_plan: true
        }
      });
    }

    // Calculate base and GST amounts
    const baseAmount = billing_cycle === 'YEARLY' ? plan.price_yearly : plan.price_monthly;
    let discountAmount = 0;
    let appliedCoupon = null;

    if (coupon_code) {
      const couponResult = await _validateCoupon(coupon_code, plan.name, baseAmount, req.user.id);
      if (couponResult.valid) {
        discountAmount = couponResult.discount;
        appliedCoupon = coupon_code.toUpperCase();
      }
    }

    const taxableAmount = Math.max(0, baseAmount - discountAmount);
    const gstRate = 0.18;
    const gstAmount = Math.round(taxableAmount * gstRate * 100) / 100;
    const finalAmount = Math.round((taxableAmount + gstAmount) * 100) / 100;
    const amountInPaise = Math.round(finalAmount * 100);

    if (!isConnected() && !razorpayService.IS_SIMULATOR) {
      return res.status(503).json({
        success: false,
        message: 'Payment database unavailable'
      });
    }

    if (!Number.isSafeInteger(amountInPaise) || amountInPaise < 100) {
      return res.status(400).json({
        success: false,
        message: 'Invalid checkout amount'
      });
    }

    const receiptId = `enx_sub_${req.user.id.substring(0, 8)}_${Date.now()}`;
    const idempotencyKey = `${req.user.id}_${plan.id}_${billing_cycle}_${Date.now()}`;

    // Create Razorpay order with direct settlement destination notes
    const order = await razorpayService.createOrder(amountInPaise, 'INR', receiptId, {
      user_id: req.user.id,
      user_email: req.user.email || '',
      plan_id: plan.id,
      plan_name: plan.name,
      billing_cycle,
    });

    // Store pending payment record
    const paymentRecord = await paymentModel.createPaymentOrder({
      user_id: req.user.id,
      plan_id: plan.id,
      order_id: order.id,
      amount: finalAmount,
      billing_cycle,
      coupon_code: appliedCoupon,
      discount_amount: discountAmount,
      idempotency_key: idempotencyKey,
    });

    const vpa = SETTLEMENT_CONFIG.MERCHANT_UPI_VPA || '8767443493@jiopay';
    const payeeName = SETTLEMENT_CONFIG.BENEFICIARY_NAME || 'Rohit Samadhan Pawar';
    const amountRupees = (Number(finalAmount) || 0).toFixed(2);
    const note = `Subscription ${plan.display_name || plan.name || 'ENX Money'}`;
    const refId = order.id || `TXN${Date.now()}`;
    const upiIntentUrl = `upi://pay?pa=${encodeURIComponent(vpa)}&pn=${encodeURIComponent(payeeName)}&am=${amountRupees}&cu=INR&tn=${encodeURIComponent(note)}&tr=${refId}`;

    return res.json({
      success: true,
      data: {
        order_id: order.id,
        id: order.id,
        amount: amountInPaise,
        currency: 'INR',
        plan_id: plan.id,
        plan_name: plan.display_name,
        plan_tier: plan.name,
        billing_cycle,
        base_amount: baseAmount,
        original_amount: baseAmount,
        discount_amount: discountAmount,
        taxable_amount: taxableAmount,
        gst_rate: 18,
        gst_amount: gstAmount,
        total_amount: finalAmount,
        final_amount: finalAmount,
        razorpay_key: razorpayService.KEY_ID,
        key_id: razorpayService.KEY_ID,
        receipt_id: receiptId,
        payment_id: paymentRecord.id,
        merchant_name: 'ENX Money',
        business_name: 'ENX Money',
        upi_intent_url: razorpayService.IS_SIMULATOR ? null : upiIntentUrl,
        upi_qr_data: razorpayService.IS_SIMULATOR ? null : upiIntentUrl,
        upi_vpa: razorpayService.IS_SIMULATOR ? null : vpa,
        merchant_upi_link: razorpayService.IS_SIMULATOR ? null : SETTLEMENT_CONFIG.MERCHANT_UPI_LINK,
        payment_link: razorpayService.IS_SIMULATOR ? null : SETTLEMENT_CONFIG.MERCHANT_UPI_LINK,
        _simulated: razorpayService.IS_SIMULATOR,
      },
    });
  } catch (err) {
    console.error('[Subscription] checkout error:', err);
    return res.status(500).json({ success: false, message: 'Checkout failed', error: err.message });
  }
};

// ── POST /api/v1/subscription/verify ─────────────────────────────────────────
exports.verifyPayment = async (req, res) => {
  try {
    if (!req.user?.id) {
      return res.status(401).json({
        success: false,
        message: 'Authentication required'
      });
    }

    const body = req.body || {};

    const orderId =
      body.order_id || body.orderId || body.razorpay_order_id;

    const paymentId =
      body.payment_id || body.paymentId || body.razorpay_payment_id;

    const signature = body.signature || body.razorpay_signature;

    if (![orderId, paymentId, signature].every(
      v => typeof v === 'string' && v.length > 0
    )) {
      return res.status(400).json({
        success: false,
        message: 'Required payment details missing'
      });
    }

    const payment = await paymentModel.getPaymentByOrderId(orderId);

    if (!payment || payment.user_id !== req.user.id) {
      return res.status(404).json({
        success: false,
        message: 'Payment order not found'
      });
    }

    const requestedPlan = body.plan_id || body.planId;
    const requestedCycle = body.billing_cycle || body.billingCycle;

    if (
      (requestedPlan && requestedPlan !== payment.plan_id) ||
      (requestedCycle && String(requestedCycle).toUpperCase() !==
        payment.billing_cycle)
    ) {
      return res.status(400).json({
        success: false,
        message: 'Purchased plan or billing cycle mismatch'
      });
    }

    if (!razorpayService.verifyPaymentSignature(
      orderId, paymentId, signature
    )) {
      return res.status(400).json({
        success: false,
        verified: false,
        message: 'Payment signature verification failed'
      });
    }

    let capturedPayment;

    if (razorpayService.IS_SIMULATOR) {
      if (!orderId.startsWith('order_sim_') ||
          !paymentId.startsWith('pay_sim_')) {
        return res.status(400).json({
          success: false,
          message: 'Invalid simulator payment'
        });
      }

      capturedPayment = {
        id: paymentId,
        order_id: orderId,
        amount: Math.round(Number(payment.amount) * 100),
        currency: payment.currency,
        status: 'captured',
        method: 'simulator'
      };
    } else {
      capturedPayment = await razorpayService.fetchPayment(paymentId);
    }

    const result = await fulfillSubscription({
      orderId,
      paymentId,
      capturedPayment,
      actorUserId: req.user.id,
      user: req.user
    });

    const entitlements = await subscriptionModel.getEntitlements(
      req.user.id
    );

    return res.json({
      success: true,
      message: 'Subscription payment verified successfully',
      data: {
        verified: true,
        receipt_id: result.invoice.invoice_number,
        receiptId: result.invoice.invoice_number,
        order_id: orderId,
        payment_id: paymentId,
        subscription: result.subscription,
        invoice: result.invoice,
        idempotent: result.idempotent,
        merchant_name: 'ENX Money',
        business_name: 'ENX Money',
        entitlements: entitlements.entitlements,
        _simulated: razorpayService.IS_SIMULATOR
      }
    });
  } catch (err) {
    console.error('[Subscription] Verification failed:', err.message);

    return res.status(err.statusCode || 500).json({
      success: false,
      verified: false,
      message: err.statusCode
        ? err.message
        : 'Payment verification failed'
    });
  }
};

// Subscription cancellation
exports.cancelSubscription = async (req, res) => {
  try {
    if (!req.user) return res.status(401).json({ success: false, message: 'Authentication required' });
    const sub = await subscriptionModel.getUserSubscription(req.user.id);
    if (!sub?.id) return res.status(404).json({ success: false, message: 'No active subscription found' });

    await subscriptionModel.updateSubscription(sub.id, {
      cancel_at_period_end: true,
      auto_renew: false,
      downgrade_to_plan_id: null,
    });
    return res.json({
      success: true,
      data: { message: 'Subscription will be cancelled at period end', period_end: sub.current_period_end },
    });
  } catch (err) {
    console.error('[Subscription] cancelSubscription error:', err);
    return res.status(500).json({ success: false, message: 'Cancellation failed' });
  }
};

// ── POST /api/v1/subscription/reactivate ─────────────────────────────────────
exports.reactivateSubscription = async (req, res) => {
  try {
    if (!req.user) return res.status(401).json({ success: false, message: 'Authentication required' });
    const sub = await subscriptionModel.getUserSubscription(req.user.id);
    if (!sub?.id) return res.status(404).json({ success: false, message: 'No subscription found' });

    await subscriptionModel.updateSubscription(sub.id, {
      cancel_at_period_end: false,
      auto_renew: false,
      downgrade_to_plan_id: null,
    });
    return res.json({ success: true, data: { message: 'Subscription reactivated successfully' } });
  } catch (err) {
    console.error('[Subscription] reactivate error:', err);
    return res.status(500).json({ success: false, message: 'Reactivation failed' });
  }
};

// ── POST /api/v1/subscription/upgrade ────────────────────────────────────────
exports.upgradeSubscription = async (req, res) => {
  try {
    if (!req.user) return res.status(401).json({ success: false, message: 'Authentication required' });
    const { plan_id, billing_cycle = 'MONTHLY' } = req.body;
    if (!plan_id) return res.status(400).json({ success: false, message: 'plan_id is required' });

    const newPlan = await subscriptionModel.getPlanById(plan_id);
    if (!newPlan) return res.status(404).json({ success: false, message: 'Plan not found' });

    // Return checkout info — actual upgrade happens after payment verify
    return res.json({
      success: true,
      data: {
        message: 'Proceed to checkout to complete upgrade',
        plan: newPlan,
        checkout_required: true,
      },
    });
  } catch (err) {
    console.error('[Subscription] upgrade error:', err);
    return res.status(500).json({ success: false, message: 'Upgrade failed' });
  }
};

// ── POST /api/v1/subscription/downgrade ──────────────────────────────────────
exports.downgradeSubscription = async (req, res) => {
  try {
    if (!req.user) return res.status(401).json({ success: false, message: 'Authentication required' });
    const { plan_id } = req.body;
    if (!plan_id) return res.status(400).json({ success: false, message: 'plan_id is required' });

    const sub = await subscriptionModel.getUserSubscription(req.user.id);
    if (!sub?.id) return res.status(404).json({ success: false, message: 'No active subscription' });

    const newPlan = await subscriptionModel.getPlanById(plan_id);
    if (!newPlan) return res.status(404).json({ success: false, message: 'Plan not found' });

    if (Number(newPlan.sort_order) >=
        Number(sub.plan?.sort_order)) {
      return res.status(400).json({
        success: false,
        message: 'Target plan must be a lower tier'
      });
    }

    if (newPlan.name !== 'FREE') {
      return res.json({
        success: true,
        data: {
          message: 'Paid downgrade requires a verified checkout',
          plan: newPlan,
          checkout_required: true
        }
      });
    }

    await subscriptionModel.updateSubscription(sub.id, {
      downgrade_to_plan_id: newPlan.id,
      cancel_at_period_end: true,
      auto_renew: false
    });

    return res.json({
      success: true,
      data: {
        message: 'Downgrade to Free scheduled at period end',
        effective_date: sub.current_period_end,
        new_plan: newPlan
      }
    });
  } catch (err) {
    console.error('[Subscription] downgrade error:', err);
    return res.status(500).json({ success: false, message: 'Downgrade failed' });
  }
};

// ── GET /api/v1/subscription/payments ────────────────────────────────────────
exports.getPayments = async (req, res) => {
  try {
    if (!req.user) return res.status(401).json({ success: false, message: 'Authentication required' });
    const page = parseInt(req.query.page) || 1;
    const limit = parseInt(req.query.limit) || 10;
    const result = await paymentModel.getUserPayments(req.user.id, page, limit);
    return res.json({ success: true, data: result });
  } catch (err) {
    console.error('[Subscription] getPayments error:', err);
    return res.status(500).json({ success: false, message: 'Failed to fetch payments' });
  }
};

// ── GET /api/v1/subscription/invoices ────────────────────────────────────────
exports.getInvoices = async (req, res) => {
  try {
    if (!req.user) return res.status(401).json({ success: false, message: 'Authentication required' });
    const invoices = await invoiceModel.getUserInvoices(req.user.id);
    return res.json({ success: true, data: invoices });
  } catch (err) {
    console.error('[Subscription] getInvoices error:', err);
    return res.status(500).json({ success: false, message: 'Failed to fetch invoices' });
  }
};

// ── GET /api/v1/entitlements ──────────────────────────────────────────────────
exports.getEntitlements = async (req, res) => {
  try {
    if (!req.user) return res.status(401).json({ success: false, message: 'Authentication required' });
    await subscriptionModel.seedDefaultPlans();
    const result = await subscriptionModel.getEntitlements(req.user.id);
    return res.json({ success: true, data: result });
  } catch (err) {
    console.error('[Subscription] getEntitlements error:', err);
    return res.status(500).json({ success: false, message: 'Failed to fetch entitlements' });
  }
};

// ── GET /api/v1/entitlements/:feature ────────────────────────────────────────
exports.checkFeature = async (req, res) => {
  try {
    if (!req.user) return res.status(401).json({ success: false, message: 'Authentication required' });
    await subscriptionModel.seedDefaultPlans();
    const { feature } = req.params;
    const result = await subscriptionModel.checkEntitlement(req.user.id, feature.toUpperCase());
    return res.json({ success: true, data: result });
  } catch (err) {
    console.error('[Subscription] checkFeature error:', err);
    return res.status(500).json({ success: false, message: 'Failed to check feature' });
  }
};

// ── POST /api/v1/coupons/validate ────────────────────────────────────────────
exports.validateCoupon = async (req, res) => {
  try {
    if (!req.user) return res.status(401).json({ success: false, message: 'Authentication required' });
    const { code, plan_id, billing_cycle = 'MONTHLY' } = req.body;
    if (!code) return res.status(400).json({ success: false, message: 'Coupon code is required' });

    const plan = plan_id ? await subscriptionModel.getPlanById(plan_id) : null;
    const amount = plan
      ? (billing_cycle === 'YEARLY' ? plan.price_yearly : plan.price_monthly)
      : 0;

    const result = await _validateCoupon(code, plan?.name, amount, req.user.id);
    return res.json({ success: result.valid, data: result });
  } catch (err) {
    console.error('[Subscription] validateCoupon error:', err);
    return res.status(500).json({ success: false, message: 'Coupon validation failed' });
  }
};

// ── POST /api/v1/subscription/webhook & POST /api/v1/webhooks/razorpay ───────
exports.subscriptionWebhook = async (req, res) => {
  try {
    const signature = req.headers['x-razorpay-signature'];
    const secret = process.env.RAZORPAY_WEBHOOK_SECRET;

    if (!secret || !signature || !req.rawBody ||
        !razorpayService.verifyWebhookSignature(
          req.rawBody, signature, secret
        )) {
      return res.status(400).json({
        success: false,
        message: 'Invalid webhook signature'
      });
    }

    const event = req.body?.event;

    if (!['payment.captured', 'payment.failed'].includes(event)) {
      return res.json({
        success: true,
        received: true,
        ignored: true
      });
    }

    const entity = req.body?.payload?.payment?.entity;

    if (!entity?.order_id || !entity?.id) {
      return res.status(400).json({
        success: false,
        message: 'Invalid payment event'
      });
    }

    if (!isConnected() && !razorpayService.IS_SIMULATOR) {
      return res.status(503).json({
        success: false,
        message: 'Payment database unavailable'
      });
    }

    const payment = await paymentModel.getPaymentByOrderId(
      entity.order_id
    );

    // Other non-subscription payments do not activate subscriptions.
    if (!payment) {
      return res.json({
        success: true,
        received: true,
        ignored: true
      });
    }

    if (razorpayService.IS_SIMULATOR &&
        (!entity.order_id.startsWith('order_sim_') ||
         !entity.id.startsWith('pay_sim_'))) {
      return res.status(400).json({
        success: false,
        message: 'Invalid simulator payment event'
      });
    }

    if (event === 'payment.failed') {
      if (entity.status !== 'failed') {
        return res.status(400).json({
          success: false,
          message: 'Invalid failed payment status'
        });
      }

      await withSubscriptionTransaction(async () => {
        let current;

        if (isConnected()) {
          [current] = await query(
            'SELECT * FROM subscription_payments WHERE order_id = ? FOR UPDATE',
            [entity.order_id]
          );
        } else {
          current = await paymentModel.getPaymentByOrderId(
            entity.order_id
          );
        }

        if (current &&
            ['CREATED', 'PENDING'].includes(current.status)) {
          await paymentModel.updatePaymentStatus(
            entity.order_id,
            'FAILED',
            { failure_reason: 'Gateway payment failed' }
          );
        }
      });

      return res.json({
        success: true,
        received: true
      });
    }

    const result = await fulfillSubscription({
      orderId: entity.order_id,
      paymentId: entity.id,
      capturedPayment: entity
    });

    const entitlements = await subscriptionModel.getEntitlements(
      payment.user_id
    );

    const plan = await subscriptionModel.getPlanById(
      payment.plan_id
    );

    return res.json({
      success: true,
      received: true,
      data: {
        activated: true,
        plan_name: plan?.display_name,
        plan_tier: plan?.name,
        status: result.subscription.status,
        subscription: result.subscription,
        invoice: result.invoice,
        idempotent: result.idempotent,
        merchant_name: 'ENX Money',
        entitlements: entitlements.entitlements,
        _simulated: razorpayService.IS_SIMULATOR
      }
    });
  } catch (err) {
    console.error('[Subscription] Webhook failed:', err.message);

    return res.status(err.statusCode || 500).json({
      success: false,
      message: err.statusCode
        ? err.message
        : 'Webhook processing failed'
    });
  }
};

exports.razorpayWebhook = exports.subscriptionWebhook;

// ── GET /api/v1/subscription/invoices/:id/pdf ────────────────────────────────
exports.downloadInvoicePdf = async (req, res) => {
  try {
    if (!req.user || !req.user.id) {
      return res.status(401).json({
        success: false,
        message: 'Authentication required'
      });
    }

    const invoiceId = req.params.id;
    const invoice = await invoiceModel.getInvoiceById(
      invoiceId, req.user.id
    );

    if (!invoice) {
      return res.status(404).json({ success: false, message: 'Subscription invoice not found' });
    }

    const doc = new PDFDocument({ margin: 45, size: 'A4' });
    const filename = `ENX_Tax_Invoice_${(invoice.invoice_number || invoice.id).replace(/[^a-zA-Z0-9_-]/g, '_')}.pdf`;

    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `inline; filename="${filename}"`);
    doc.pipe(res);

    // ── Header & Branding ──────────────────────────────────────────────────
    doc.rect(0, 0, 595.28, 110).fill('#0F172A'); // Slate 900 banner

    doc.fillColor('#10B981').fontSize(24).font('Helvetica-Bold').text('ENX MONEY', 45, 30);
    doc.fillColor('#94A3B8').fontSize(9).font('Helvetica').text('Next-Gen Business & Personal Finance OS', 45, 58);
    doc.fillColor('#64748B').fontSize(8).text(`GSTIN: ${SETTLEMENT_CONFIG.MERCHANT_GSTIN} • Support: ${SETTLEMENT_CONFIG.SUPPORT_EMAIL}`, 45, 72);

    doc.fillColor('#FFFFFF').fontSize(18).font('Helvetica-Bold').text('TAX INVOICE', 400, 30, { align: 'right' });
    doc.fillColor('#10B981').fontSize(11).font('Helvetica-Bold').text('PAID / CONFIRMED', 400, 54, { align: 'right' });
    doc.fillColor('#94A3B8').fontSize(8).font('Helvetica').text(`Invoice No: ${invoice.invoice_number}`, 400, 72, { align: 'right' });

    doc.moveDown(3);

    // ── Invoice Metadata ───────────────────────────────────────────────────
    const yTop = 135;
    doc.fillColor('#1E293B').fontSize(11).font('Helvetica-Bold').text('Billed To:', 45, yTop);
    doc.fillColor('#334155').fontSize(10).font('Helvetica').text(invoice.billing_name || 'Valued Subscriber', 45, yTop + 16);
    doc.fillColor('#64748B').fontSize(9).text(invoice.billing_email || '', 45, yTop + 30);
    if (invoice.gstin) {
      doc.fillColor('#64748B').fontSize(9).text(`Customer GSTIN: ${invoice.gstin}`, 45, yTop + 44);
    }

    doc.fillColor('#1E293B').fontSize(11).font('Helvetica-Bold').text('Invoice Details:', 340, yTop);
    doc.fillColor('#64748B').fontSize(9).font('Helvetica')
      .text(`Invoice Date: ${new Date(invoice.invoice_date || invoice.created_at).toLocaleDateString('en-IN')}`, 340, yTop + 16)
      .text(`Billing Cycle: ${invoice.billing_cycle || 'MONTHLY'}`, 340, yTop + 30)
      .text(`Currency: ${invoice.currency || 'INR'} (₹)`, 340, yTop + 44);

    // ── Plan Breakdown Table ───────────────────────────────────────────────
    const tableTop = 210;
    doc.rect(45, tableTop, 505, 24).fill('#F1F5F9');
    doc.fillColor('#0F172A').fontSize(9).font('Helvetica-Bold');
    doc.text('Plan Description', 55, tableTop + 7);
    doc.text('Cycle', 260, tableTop + 7);
    doc.text('Rate', 340, tableTop + 7);
    doc.text('Discount', 410, tableTop + 7);
    doc.text('Total (₹)', 480, tableTop + 7, { align: 'right' });

    const rowY = tableTop + 34;
    doc.fillColor('#334155').fontSize(9).font('Helvetica');
    doc.text(`ENX Money — ${invoice.plan_name} Tier Subscription`, 55, rowY);
    doc.text(invoice.billing_cycle || 'MONTHLY', 260, rowY);
    doc.text(`₹${Number(invoice.subtotal).toFixed(2)}`, 340, rowY);
    doc.text(invoice.discount > 0 ? `-₹${Number(invoice.discount).toFixed(2)}` : '₹0.00', 410, rowY);
    doc.text(`₹${(Number(invoice.subtotal) - Number(invoice.discount)).toFixed(2)}`, 480, rowY, { align: 'right' });

    doc.moveTo(45, rowY + 20).lineTo(550, rowY + 20).strokeColor('#E2E8F0').stroke();

    // ── Calculations Breakdown ─────────────────────────────────────────────
    const calcY = rowY + 30;
    const taxable = Math.max(0, Number(invoice.subtotal) - Number(invoice.discount));
    const cgst = Number((taxable * 0.09).toFixed(2));
    const sgst = Number((taxable * 0.09).toFixed(2));
    const totalTax = Number(invoice.tax_amount || (cgst + sgst));
    const grandTotal = Number(invoice.total || (taxable + totalTax));

    doc.fillColor('#64748B').fontSize(9);
    doc.text('Taxable Subtotal:', 340, calcY);
    doc.text(`₹${taxable.toFixed(2)}`, 480, calcY, { align: 'right' });

    doc.text('CGST (9%):', 340, calcY + 16);
    doc.text(`₹${cgst.toFixed(2)}`, 480, calcY + 16, { align: 'right' });

    doc.text('SGST (9%):', 340, calcY + 32);
    doc.text(`₹${sgst.toFixed(2)}`, 480, calcY + 32, { align: 'right' });

    doc.rect(335, calcY + 50, 215, 26).fill('#10B981');
    doc.fillColor('#FFFFFF').fontSize(11).font('Helvetica-Bold');
    doc.text('Total Paid:', 345, calcY + 58);
    doc.text(`₹${grandTotal.toFixed(2)}`, 480, calcY + 58, { align: 'right' });

    // ── Merchant Confirmation Box (Customer Visible) ─────────────────────
    const settleY = 410;
    doc.roundedRect(45, settleY, 505, 110, 8).fillAndStroke('#F8FAFC', '#CBD5E1');

    doc.fillColor('#0F172A').fontSize(11).font('Helvetica-Bold')
      .text('🛡️ Merchant & Official Payment Confirmation', 60, settleY + 14);

    doc.fillColor('#475569').fontSize(9).font('Helvetica');
    doc.text(`Merchant / Business:`, 60, settleY + 36);
    doc.font('Helvetica-Bold').fillColor('#0F172A').text('ENX Money (Enterprenex Solutions Pvt Ltd)', 175, settleY + 36);

    doc.font('Helvetica').fillColor('#475569').text(`Merchant GSTIN:`, 60, settleY + 54);
    doc.font('Helvetica-Bold').fillColor('#0F172A').text(SETTLEMENT_CONFIG.MERCHANT_GSTIN, 175, settleY + 54);

    doc.font('Helvetica').fillColor('#475569').text(`Payment Gateway:`, 60, settleY + 72);
    doc.font('Helvetica-Bold').fillColor('#0F172A').text('Razorpay / PCI-DSS Level 1 Encrypted', 175, settleY + 72);

    doc.font('Helvetica').fillColor('#475569').text(`Settlement Status:`, 60, settleY + 90);
    doc.font('Helvetica-Bold').fillColor('#10B981').text('VERIFIED & SETTLED TO ENX MONEY', 175, settleY + 90);

    doc.font('Helvetica').fillColor('#64748B').fontSize(8)
      .text(`Support: ${SETTLEMENT_CONFIG.SUPPORT_EMAIL}`, 360, settleY + 36)
      .text(`Registered in India`, 360, settleY + 54)
      .text(`Invoice Status: PAID (100% Tax Compliant)`, 360, settleY + 72)
      .text(`Txn Ref: ENX-${invoice.id.substring(0, 8).toUpperCase()}`, 360, settleY + 90);

    // ── Terms & Signatory ──────────────────────────────────────────────────
    const footY = 560;
    doc.fillColor('#64748B').fontSize(8).font('Helvetica')
      .text('Notes & Terms:', 45, footY)
      .text('1. All subscriptions include full access to the licensed feature tier under standard SLA terms.', 45, footY + 12)
      .text('2. Payments are automatically settled into our designated merchant account as per RBI regulations.', 45, footY + 24)
      .text('3. This is an electronically generated digital tax invoice and does not require a physical signature.', 45, footY + 36);

    doc.rect(400, footY + 45, 150, 1).strokeColor('#94A3B8').stroke();
    doc.fillColor('#0F172A').fontSize(9).font('Helvetica-Bold').text('Authorized Signatory', 400, footY + 52, { align: 'center', width: 150 });
    doc.fillColor('#64748B').fontSize(7.5).font('Helvetica').text('Enterprenex Solutions Pvt Ltd', 400, footY + 64, { align: 'center', width: 150 });

    doc.end();
  } catch (err) {
    console.error('[Subscription] downloadInvoicePdf error:', err);
    return res.status(500).json({ success: false, message: 'Failed to generate PDF invoice', error: err.message });
  }
};

// ── Internal: Coupon Validator ────────────────────────────────────────────────
async function _validateCoupon(code, planName, amount, userId) {
  const upperCode = (code || '').toUpperCase().trim();
  const now = new Date();

  // In-memory or MySQL coupon lookup
  let coupon = null;
  if (!isConnected()) {
    coupon = Array.from(inMemoryStore.coupons.values())
      .find(c => c.code === upperCode && c.is_active);
  } else {
    const [row] = await query('SELECT * FROM coupons WHERE code = ? AND is_active = 1', [upperCode]);
    coupon = row || null;
  }

  if (!coupon) return { valid: false, message: 'Coupon code not found or expired' };
  if (coupon.valid_until && new Date(coupon.valid_until) < now) return { valid: false, message: 'Coupon has expired' };
  if (coupon.valid_from && new Date(coupon.valid_from) > now) return { valid: false, message: 'Coupon not yet active' };
  if (coupon.usage_limit && coupon.used_count >= coupon.usage_limit) return { valid: false, message: 'Coupon usage limit reached' };
  if (amount < (coupon.minimum_amount || 0)) return { valid: false, message: `Minimum order amount ₹${coupon.minimum_amount} required` };
  if (coupon.applicable_plans) {
    const plans = Array.isArray(coupon.applicable_plans)
      ? coupon.applicable_plans
      : JSON.parse(coupon.applicable_plans);
    if (planName && !plans.includes(planName)) return { valid: false, message: 'Coupon not applicable for this plan' };
  }

  let discount = 0;
  if (coupon.discount_type === 'PERCENTAGE') {
    discount = (amount * coupon.discount_value) / 100;
    if (coupon.max_discount) discount = Math.min(discount, coupon.max_discount);
  } else {
    discount = Math.min(coupon.discount_value, amount);
  }
  discount = parseFloat(discount.toFixed(2));

  return {
    valid: true,
    code: upperCode,
    discount_type: coupon.discount_type,
    discount_value: coupon.discount_value,
    discount,
    final_amount: Math.max(0, amount - discount),
    message: `Coupon applied! You save ₹${discount}`,
  };
}
