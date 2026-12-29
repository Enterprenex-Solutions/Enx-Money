/**
 * ENX Money — Bill Payments & Recharge Controller
 * Strictly separates Razorpay/UPI payment collection from BBPS provider settlement.
 */
const razorpayService = require('../services/razorpay.service');
const paymentIntent = require('../models/paymentIntent.model');
const { SETTLEMENT_CONFIG } = require('../config/settlement.config');
const { getProviderAdapter } = require('../services/billPayment/billProvider.adapter');
const BillPaymentModel = require('../models/billPayment.model');
const { successResponse, errorResponse } = require('../utils/response.util');

const SUPPORTED_UPI_APPS = [
  { id: 'GPAY', name: 'Google Pay', packageHint: 'com.google.android.apps.nbu.paisa.user' },
  { id: 'PHONEPE', name: 'PhonePe', packageHint: 'com.phonepe.app' },
  { id: 'PAYTM', name: 'Paytm', packageHint: 'net.one97.paytm' },
  { id: 'OTHER_UPI', name: 'Other UPI Apps', packageHint: null },
];

class BillPaymentController {
  static async getCategories(req, res, next) {
    try {
      const adapter = getProviderAdapter();
      const categories = await adapter.getCategories();
      return successResponse(res, {
        statusCode: 200,
        message: 'Bill payment categories retrieved',
        data: {
          categories,
          providerMode: adapter.getMode(),
          simulated: adapter.getMode() !== 'LIVE',
        },
      });
    } catch (error) {
      next(error);
    }
  }

  static async getOperators(req, res, next) {
    try {
      const adapter = getProviderAdapter();
      const { category, state, search } = req.query;
      const result = await adapter.getOperators({ category, state, search });
      return successResponse(res, {
        statusCode: 200,
        message: 'Bill payment operators retrieved',
        data: result,
      });
    } catch (error) {
      next(error);
    }
  }

  static async getRechargeOperators(req, res, next) {
    try {
      const adapter = getProviderAdapter();
      const { search } = req.query;
      const result = await adapter.getOperators({ category: 'MOBILE_RECHARGE', search });
      return successResponse(res, {
        statusCode: 200,
        message: 'Mobile recharge operators retrieved',
        data: result,
      });
    } catch (error) {
      next(error);
    }
  }

  static async getBillerMetadata(req, res, next) {
    try {
      const adapter = getProviderAdapter();
      const result = await adapter.getBillerMetadata(req.params.biller_id);
      return successResponse(res, {
        statusCode: 200,
        message: 'Biller metadata retrieved',
        data: result,
      });
    } catch (error) {
      next(error);
    }
  }

  static async detectOperator(req, res, next) {
    try {
      const adapter = getProviderAdapter();
      const mobileNumber = req.body?.mobileNumber || req.query?.mobileNumber;
      const detected = await adapter.detectOperator(mobileNumber);
      return successResponse(res, {
        statusCode: 200,
        message: 'Operator detected',
        data: detected,
      });
    } catch (error) {
      next(error);
    }
  }

  static async getRechargePlans(req, res, next) {
    try {
      const adapter = getProviderAdapter();
      const { operator, type, rechargeType, planCategory, circle } = req.query;
      if (!operator) {
        return errorResponse(res, { statusCode: 400, message: 'operator query parameter is required' });
      }
      const plans = await adapter.getRechargePlans({
        operator,
        rechargeType: rechargeType || type || 'PREPAID',
        planCategory,
        circle,
      });
      return successResponse(res, {
        statusCode: 200,
        message: 'Recharge plans retrieved',
        data: plans,
      });
    } catch (error) {
      next(error);
    }
  }

  static async validateAccount(req, res, next) {
    try {
      const adapter = getProviderAdapter();
      const result = await adapter.validateAccount(req.body || {});
      return successResponse(res, {
        statusCode: 200,
        message: 'Customer account validated successfully',
        data: result,
      });
    } catch (error) {
      next(error);
    }
  }

  static async fetchBill(req, res, next) {
    try {
      const adapter = getProviderAdapter();
      const body = { ...(req.body || {}) };
      if (body.savedBillerId) {
        const sb = BillPaymentModel.getSavedBillerRaw(body.savedBillerId, req.user.id);
        if (!sb) {
          return errorResponse(res, { statusCode: 404, message: 'Saved biller not found' });
        }
        body.category = sb.category;
        body.billerId = sb.billerId;
        body.accountReference = sb.rawAccountRef;
        body.customerParams = { ...sb.customerParams, ...(body.customerParams || {}) };
      }

      const bill = await adapter.fetchBill(body);
      const accountReference =
        body.accountReference ||
        body.customerParams?.consumerNumber ||
        body.customerParams?.mobileNumber;

      const quote = BillPaymentModel.createQuote(req.user.id, {
        category: bill.category,
        billerId: bill.billerId,
        billerName: bill.billerName,
        accountReference,
        customerParams: body.customerParams || { consumerNumber: accountReference },
        billSummary: bill,
        amountPaise: bill.amountPaise,
        currency: bill.currency || 'INR',
        providerMode: adapter.getMode(),
      });

      return successResponse(res, {
        statusCode: 200,
        message: 'Outstanding bill fetched successfully',
        data: {
          ...bill,
          convenienceFeePaise: 0,
          quoteId: quote.id,
          expiresAt: quote.expiresAt,
        },
      });
    } catch (error) {
      next(error);
    }
  }

  /**
   * POST /api/bill-payments/initiate
   * Step 1: Resolve authoritative amount server-side -> Create PaymentIntent & Razorpay Order -> Create Bill Transaction (PAYMENT_PENDING)
   */
  static async initiate(req, res, next) {
    try {
      const userId = req.user && req.user.id;
      if (!userId) {
        return errorResponse(res, { statusCode: 401, message: 'Authentication required' });
      }

      const adapter = getProviderAdapter();
      const body = { ...(req.body || {}) };
      if (body.savedBillerId && !body.quoteId) {
        const sb = BillPaymentModel.getSavedBillerRaw(body.savedBillerId, userId);
        if (!sb) {
          return errorResponse(res, { statusCode: 404, message: 'Saved biller not found' });
        }
        body.category = sb.category;
        body.billerId = sb.billerId;
        body.operator = sb.billerId;
        body.accountReference = sb.rawAccountRef;
        if (sb.category === 'MOBILE_RECHARGE') {
          body.mobileNumber = sb.rawAccountRef;
        }
        body.customerParams = { ...sb.customerParams, ...(body.customerParams || {}) };
      }

      const idempotencyKey =
        req.headers['x-idempotency-key'] ||
        req.headers['idempotency-key'] ||
        body.idempotencyKey ||
        null;

      const paymentMethod = String(body.paymentMethod || 'UPI_OTHER').trim().toUpperCase();

      let resolvedCategory;
      let resolvedBillerId;
      let resolvedBillerName;
      let resolvedAccountRef;
      let resolvedParams = body.customerParams || {};
      let resolvedAmountPaise;
      let resolvedQuoteId = null;

      const reqCat = String(body.category || '').toUpperCase();
      if (body.quoteId) {
        const quote = BillPaymentModel.getQuote(userId, body.quoteId);
        if (!quote) {
          return errorResponse(res, { statusCode: 404, message: 'Bill quote not found' });
        }
        resolvedCategory = quote.category;
        resolvedBillerId = quote.billerId;
        resolvedBillerName = quote.billerName;
        resolvedAccountRef = quote.rawAccountRef;
        resolvedParams = { ...quote.customerParams, customerName: quote.billSummary?.customerName || quote.customerParams?.customerName || null };
        resolvedAmountPaise = body.customAmountPaise && quote.billSummary?.partialPayAllowed
          ? Number(body.customAmountPaise)
          : quote.amountPaise;
        resolvedQuoteId = quote.id;
      } else if (['MOBILE_RECHARGE', 'DTH', 'DATA_CARD'].includes(reqCat)) {
        const cat = reqCat || 'MOBILE_RECHARGE';
        const op = String(body.operator || body.billerId || '').toUpperCase();
        const ref = String(body.mobileNumber || body.accountReference || body.customerParams?.consumerNumber || '').trim();

        const rechargeTypeVal = String(
          body.rechargeType || resolvedParams.rechargeType || (cat === 'MOBILE_RECHARGE' ? 'PREPAID' : cat)
        ).toUpperCase();
        const validation = await adapter.validateAccount({
          category: cat,
          billerId: op,
          accountReference: ref,
          customerParams: {
            ...resolvedParams,
            mobileNumber: ref,
            consumerNumber: ref,
            rechargeType: rechargeTypeVal,
          },
        });

        const plansPayload = await adapter.getRechargePlans({
          operator: op,
          rechargeType: rechargeTypeVal,
        });
        const selectedPlan = (plansPayload.plans || []).find((p) => p.id === body.planId);
        if (!selectedPlan && !body.amountPaise) {
          return errorResponse(res, { statusCode: 400, message: 'Valid recharge planId or amountPaise is required' });
        }

        resolvedCategory = cat;
        resolvedBillerId = validation.billerId;
        resolvedBillerName = validation.billerName;
        resolvedAccountRef = validation.accountReference;
        resolvedParams = { ...resolvedParams, planId: body.planId || null, rechargeType: rechargeTypeVal };
        resolvedAmountPaise = selectedPlan ? selectedPlan.amountPaise : Number(body.amountPaise);
      } else {
        // Direct bill payment initiation (validates + fetches bill server-side so client cannot tamper amount)
        const bill = await adapter.fetchBill(body);
        resolvedCategory = bill.category;
        resolvedBillerId = bill.billerId;
        resolvedBillerName = bill.billerName;
        resolvedAccountRef =
          body.accountReference ||
          body.customerParams?.consumerNumber ||
          body.customerParams?.mobileNumber;
        resolvedAmountPaise = body.customAmountPaise && bill.partialPayAllowed
          ? Number(body.customAmountPaise)
          : bill.amountPaise;
      }

      if (!Number.isFinite(Number(resolvedAmountPaise)) || Number(resolvedAmountPaise) < 100) {
        return errorResponse(res, { statusCode: 400, message: 'Amount must be at least 100 paise (₹1.00)' });
      }

      // Create paymentIntent in existing ENX Money payment infrastructure
      const intent = paymentIntent.createIntent({
        userId,
        amountPaise: resolvedAmountPaise,
        currency: 'INR',
        purpose: 'BILL_PAYMENT',
        referenceId: resolvedBillerId,
      });

      const rzp = razorpayService.getRazorpayInstance();
      const keyId = razorpayService.getKeyId();
      const isSim = razorpayService.isSimulator ? !rzp : Boolean(razorpayService.IS_SIMULATOR);

      let gatewayOrder;
      if (!rzp) {
        gatewayOrder = await razorpayService.createOrder(intent.amount, 'INR', intent.id, {
          category: resolvedCategory,
          biller_id: resolvedBillerId,
        });
      } else {
        gatewayOrder = await rzp.orders.create({
          amount: intent.amount,
          currency: 'INR',
          receipt: intent.id,
          payment_capture: 1,
          notes: {
            app: 'ENX Money',
            purpose: 'BILL_PAYMENT',
            category: resolvedCategory,
            biller_id: resolvedBillerId,
          },
        });
      }
      paymentIntent.attachProviderOrder(intent.id, gatewayOrder.id);

      const { transaction, deduplicated } = BillPaymentModel.createTransaction(userId, {
        quoteId: resolvedQuoteId,
        category: resolvedCategory,
        billerId: resolvedBillerId,
        billerName: resolvedBillerName,
        accountReference: resolvedAccountRef,
        customerParams: resolvedParams,
        amountPaise: intent.amount,
        currency: 'INR',
        paymentMethod,
        gatewayOrderId: gatewayOrder.id,
        paymentIntentId: intent.id,
        idempotencyKey,
        providerMode: adapter.getMode(),
        simulateOutcome: body.simulateOutcome || null,
      });

      const vpa = SETTLEMENT_CONFIG.MERCHANT_UPI_VPA || '8767443493@jiopay';
      const payeeName = SETTLEMENT_CONFIG.BENEFICIARY_NAME || 'ENX Money';
      const amountRupees = (intent.amount / 100).toFixed(2);
      const upiIntentUrl = `upi://pay?pa=${encodeURIComponent(vpa)}&pn=${encodeURIComponent(payeeName)}&am=${amountRupees}&cu=INR&tn=${encodeURIComponent(`${resolvedBillerName}`)}&tr=${gatewayOrder.id}`;

      return successResponse(res, {
        statusCode: deduplicated ? 200 : 201,
        message: deduplicated ? 'Existing payment session returned (idempotent)' : 'Bill payment initiated; complete UPI/Razorpay checkout to settle bill',
        data: {
          transaction,
          deduplicated,
          payment: {
            intent_id: intent.id,
            order_id: gatewayOrder.id,
            amount: intent.amount,
            bill_amount_paise: intent.amount,
            convenience_fee_paise: 0,
            total_payable_paise: intent.amount,
            currency: 'INR',
            key_id: isSim ? null : keyId,
            upi_apps: SUPPORTED_UPI_APPS,
            upi_intent_url: isSim ? null : upiIntentUrl,
            _simulated: isSim,
          },
        },
      });
    } catch (error) {
      next(error);
    }
  }

  /**
   * POST /api/bill-payments/payment/verify
   * Step 2: Verify Razorpay/UPI signature server-side -> Mark PAYMENT_SUCCESS -> Execute BBPS settlement -> Handle SUCCESS / PROCESSING / FAILED + Refund
   */
  static async verifyPayment(req, res, next) {
    try {
      const userId = req.user && req.user.id;
      if (!userId) {
        return errorResponse(res, { statusCode: 401, message: 'Authentication required' });
      }

      const body = req.body || {};
      const transactionId = body.transactionId || body.transaction_id;
      const orderId = body.order_id || body.orderId || body.razorpay_order_id;
      const paymentId = body.payment_id || body.paymentId || body.razorpay_payment_id;
      const signature = body.razorpay_signature || body.signature;

      if (!orderId || !paymentId || !signature) {
        return errorResponse(res, {
          statusCode: 400,
          message: 'order_id, payment_id, and razorpay_signature are required for server-side verification.',
        });
      }

      const rawTx = transactionId
        ? BillPaymentModel.getRawById(transactionId)
        : BillPaymentModel.findByGatewayOrderId(orderId);

      if (!rawTx || rawTx.userId !== String(userId)) {
        return errorResponse(res, { statusCode: 404, message: 'Bill payment transaction not found' });
      }

      if (rawTx.gatewayOrderId !== orderId) {
        return errorResponse(res, { statusCode: 400, message: 'Order ID does not match this bill transaction' });
      }

      // Idempotent return if already verified/settled
      if (['SUCCESS', 'PROCESSING', 'REFUND_PENDING', 'REFUNDED'].includes(rawTx.status)) {
        return successResponse(res, {
          statusCode: 200,
          message: 'Bill payment already verified',
          data: {
            transaction: BillPaymentModel.getById(rawTx.id, userId),
            idempotentReplay: true,
          },
        });
      }

      const intent = paymentIntent.findByProviderOrderId(orderId);
      if (!intent || String(intent.userId) !== String(userId)) {
        return errorResponse(res, { statusCode: 403, message: 'Payment intent ownership check failed' });
      }

      // Verify HMAC signature
      const sigValid = razorpayService.verifyPaymentSignature(orderId, paymentId, signature);
      if (!sigValid) {
        BillPaymentModel.updateStatus(rawTx.id, 'FAILED', {
          failureReason: 'Gateway signature verification failed',
        }, { actorType: 'SYSTEM', eventName: 'SIGNATURE_VERIFICATION_FAILED' });

        return errorResponse(res, { statusCode: 400, message: 'Payment signature verification failed' });
      }

      // When live Razorpay keys are active, confirm payment status directly with Razorpay API
      const rzp = razorpayService.getRazorpayInstance();
      if (rzp) {
        const payment = await razorpayService.fetchPayment(paymentId);
        if (!payment || payment.order_id !== orderId) {
          return errorResponse(res, { statusCode: 400, message: 'Payment details mismatch with gateway' });
        }
        if (payment.status === 'created' || payment.status === 'authorized') {
          return successResponse(res, {
            statusCode: 202,
            message: 'Payment is still pending confirmation from bank/UPI app.',
            data: { transaction: BillPaymentModel.getById(rawTx.id, userId), pending: true },
          });
        }
        if (payment.status !== 'captured') {
          const failedTx = BillPaymentModel.updateStatus(rawTx.id, 'FAILED', {
            gatewayPaymentId: paymentId,
            failureReason: `Gateway payment status: ${payment.status}`,
          }, { actorType: 'GATEWAY', eventName: 'PAYMENT_NOT_CAPTURED' });
          return errorResponse(res, { statusCode: 400, message: 'Payment was not captured', data: { transaction: failedTx } });
        }
      }

      // Mark Razorpay intent paid (idempotent)
      paymentIntent.markPaid(intent.id, paymentId);

      // Transition: PAYMENT_PENDING -> PAYMENT_SUCCESS
      const paidIso = new Date().toISOString();
      BillPaymentModel.updateStatus(rawTx.id, 'PAYMENT_SUCCESS', {
        gatewayPaymentId: paymentId,
        paidAt: paidIso,
      }, { actorType: 'GATEWAY', eventName: 'RAZORPAY_PAYMENT_VERIFIED', metadata: { paymentId } });

      // Transition: PAYMENT_SUCCESS -> PROCESSING (before contacting BBPS biller)
      BillPaymentModel.updateStatus(rawTx.id, 'PROCESSING', {}, {
        actorType: 'SYSTEM',
        eventName: 'BBPS_SETTLEMENT_SUBMITTED',
      });

      const adapter = getProviderAdapter();
      const settlement = await adapter.executeBillPayment({
        ...rawTx,
        gatewayPaymentId: paymentId,
      });

      if (settlement.status === 'SUCCESS') {
        const finalTx = BillPaymentModel.updateStatus(rawTx.id, 'SUCCESS', {
          providerTxRef: settlement.providerTxRef,
          providerResponseRef: settlement.providerResponseRef,
        }, { actorType: 'PROVIDER', eventName: 'BBPS_SETTLEMENT_SUCCESS', metadata: { providerTxRef: settlement.providerTxRef } });

        return successResponse(res, {
          statusCode: 200,
          message: 'Payment verified and bill settled successfully',
          data: { transaction: finalTx },
        });
      }

      if (settlement.status === 'PROCESSING' || settlement.status === 'PENDING') {
        const pendingTx = BillPaymentModel.updateStatus(rawTx.id, 'PROCESSING', {
          providerTxRef: settlement.providerTxRef,
          providerResponseRef: settlement.providerResponseRef,
          failureReason: settlement.message,
        }, { actorType: 'PROVIDER', eventName: 'BBPS_SETTLEMENT_PENDING', metadata: { providerTxRef: settlement.providerTxRef } });

        return successResponse(res, {
          statusCode: 202,
          message: 'Payment succeeded; bill settlement is pending provider confirmation.',
          data: { transaction: pendingTx, pendingSettlement: true },
        });
      }

      // Bill failed AFTER payment collection -> mark FAILED then automatically trigger REFUND_PENDING -> REFUNDED
      BillPaymentModel.updateStatus(rawTx.id, 'FAILED', {
        providerTxRef: settlement.providerTxRef,
        providerResponseRef: settlement.providerResponseRef,
        failureReason: settlement.message || 'Biller rejected payment',
      }, { actorType: 'PROVIDER', eventName: 'BBPS_SETTLEMENT_FAILED' });

      BillPaymentModel.updateStatus(rawTx.id, 'REFUND_PENDING', {
        refundStatus: 'REFUND_PENDING',
      }, { actorType: 'SYSTEM', eventName: 'AUTO_REFUND_INITIATED', metadata: { reason: settlement.message } });

      const refundRes = await adapter.initiateRefund(rawTx, settlement.message);
      const refundedTx = BillPaymentModel.updateStatus(
        rawTx.id,
        refundRes.refundStatus === 'REFUNDED' ? 'REFUNDED' : 'REFUND_PENDING',
        {
          refundStatus: refundRes.refundStatus,
          refundRef: refundRes.refundRef,
        },
        { actorType: 'PROVIDER', eventName: 'AUTO_REFUND_PROCESSED', metadata: refundRes }
      );

      return successResponse(res, {
        statusCode: 200,
        message: 'Bill settlement failed after payment; automatic refund initiated.',
        data: { transaction: refundedTx, billFailed: true },
      });
    } catch (error) {
      next(error);
    }
  }

  /**
   * POST /api/bill-payments/payment/sandbox-simulate
   * Strictly blocked in production or when live Razorpay keys are active.
   * Allows testing full UPI checkout states in local development without exposing secrets to the browser.
   */
  static async sandboxSimulatePayment(req, res, next) {
    try {
      if (process.env.NODE_ENV === 'production' || razorpayService.getRazorpayInstance()) {
        return errorResponse(res, {
          statusCode: 403,
          message: 'Sandbox payment simulation is disabled in production or live gateway mode.',
        });
      }

      const { transactionId, order_id } = req.body || {};
      const rawTx = transactionId
        ? BillPaymentModel.getRawById(transactionId)
        : BillPaymentModel.findByGatewayOrderId(order_id);

      if (!rawTx || rawTx.userId !== String(req.user.id)) {
        return errorResponse(res, { statusCode: 404, message: 'Transaction not found' });
      }

      const secret = razorpayService.getKeySecret();
      if (!secret) {
        return errorResponse(res, {
          statusCode: 503,
          message: 'RAZORPAY_KEY_SECRET must be set in server/.env for sandbox signature simulation.',
        });
      }

      const crypto = require('crypto');
      const simPaymentId = `pay_sim_${Date.now()}`;
      const simSignature = crypto
        .createHmac('sha256', secret)
        .update(`${rawTx.gatewayOrderId}|${simPaymentId}`)
        .digest('hex');

      req.body = {
        transactionId: rawTx.id,
        order_id: rawTx.gatewayOrderId,
        payment_id: simPaymentId,
        razorpay_signature: simSignature,
      };
      return BillPaymentController.verifyPayment(req, res, next);
    } catch (error) {
      next(error);
    }
  }

  /**
   * POST /api/bill-payments/payment/cancel
   * Record checkout cancellation cleanly without faking success.
   */
  static async cancelPayment(req, res, next) {
    try {
      const userId = req.user && req.user.id;
      if (!userId) {
        return errorResponse(res, { statusCode: 401, message: 'Authentication required' });
      }
      const { transactionId, transaction_id, order_id, reason } = req.body || {};
      const id = transactionId || transaction_id;
      const rawTx = id
        ? BillPaymentModel.getRawById(id)
        : BillPaymentModel.findByGatewayOrderId(order_id);

      if (!rawTx || rawTx.userId !== String(userId)) {
        return errorResponse(res, { statusCode: 404, message: 'Transaction not found' });
      }
      if (!['INITIATED', 'PAYMENT_PENDING'].includes(rawTx.status)) {
        return errorResponse(res, { statusCode: 409, message: `Cannot cancel transaction in ${rawTx.status} state` });
      }

      const updated = BillPaymentModel.updateStatus(rawTx.id, 'FAILED', {
        failureReason: reason || 'Payment cancelled by user in UPI/Razorpay checkout',
      }, { actorType: 'USER', actorId: userId, eventName: 'PAYMENT_CANCELLED' });

      return successResponse(res, {
        statusCode: 200,
        message: 'Payment cancelled cleanly',
        data: { transaction: updated },
      });
    } catch (error) {
      next(error);
    }
  }

  static async getTransactions(req, res, next) {
    try {
      const { category, status, from, to, search } = req.query;
      const transactions = BillPaymentModel.listForUser(req.user.id, { category, status, from, to, search });
      return successResponse(res, {
        statusCode: 200,
        message: 'Bill payment transactions retrieved',
        data: { transactions, total: transactions.length },
      });
    } catch (error) {
      next(error);
    }
  }

  static async getTransactionById(req, res, next) {
    try {
      const id = req.params.transaction_id || req.params.id;
      const tx = BillPaymentModel.getById(id, req.user.id);
      if (!tx) {
        return errorResponse(res, { statusCode: 404, message: 'Transaction not found' });
      }
      return successResponse(res, {
        statusCode: 200,
        message: 'Transaction retrieved',
        data: {
          transaction: tx,
          auditLogs: BillPaymentModel.getAuditLogs(tx.id),
        },
      });
    } catch (error) {
      next(error);
    }
  }

  static async getReceipt(req, res, next) {
    try {
      const id = req.params.transaction_id || req.params.id;
      const receipt = BillPaymentModel.getReceipt(id, req.user.id);
      return successResponse(res, {
        statusCode: 200,
        message: 'Receipt retrieved',
        data: receipt,
      });
    } catch (error) {
      next(error);
    }
  }

  static async reconcileTransaction(req, res, next) {
    try {
      const id = req.params.transaction_id || req.params.id;
      const rawTx = BillPaymentModel.getRawById(id);
      if (!rawTx || rawTx.userId !== String(req.user.id)) {
        return errorResponse(res, { statusCode: 404, message: 'Transaction not found' });
      }
      if (!['PAYMENT_SUCCESS', 'PROCESSING'].includes(rawTx.status)) {
        return successResponse(res, {
          statusCode: 200,
          message: 'Transaction does not require settlement reconciliation',
          data: { transaction: BillPaymentModel.getById(id, req.user.id) },
        });
      }

      const adapter = getProviderAdapter();
      const statusCheck = await adapter.checkStatus(rawTx.providerTxRef || rawTx.id);
      const nextStatus = statusCheck.status === 'FAILED' ? 'REFUND_PENDING' : (statusCheck.status === 'SUCCESS' ? 'SUCCESS' : 'PROCESSING');

      const updated = BillPaymentModel.updateStatus(rawTx.id, nextStatus, {
        providerResponseRef: statusCheck.providerResponseRef || rawTx.providerResponseRef,
        reconciledAt: new Date().toISOString(),
        refundStatus: nextStatus === 'REFUND_PENDING' ? 'REFUND_PENDING' : rawTx.refundStatus,
      }, { actorType: 'SYSTEM', eventName: 'RECONCILIATION_CHECK', metadata: statusCheck });

      return successResponse(res, {
        statusCode: 200,
        message: `Reconciliation complete: ${updated.status}`,
        data: { transaction: updated },
      });
    } catch (error) {
      next(error);
    }
  }

  static async refundTransaction(req, res, next) {
    try {
      const id = req.params.transaction_id || req.params.id;
      const rawTx = BillPaymentModel.getRawById(id);
      if (!rawTx || rawTx.userId !== String(req.user.id)) {
        return errorResponse(res, { statusCode: 404, message: 'Transaction not found' });
      }
      if (rawTx.status === 'REFUNDED') {
        return successResponse(res, {
          statusCode: 200,
          message: 'Transaction already refunded',
          data: { transaction: BillPaymentModel.getById(id, req.user.id) },
        });
      }
      if (!['FAILED', 'PAYMENT_SUCCESS', 'PROCESSING', 'REFUND_PENDING'].includes(rawTx.status) || !rawTx.gatewayPaymentId) {
        return errorResponse(res, { statusCode: 409, message: `Refund not eligible for status ${rawTx.status}` });
      }

      const adapter = getProviderAdapter();
      BillPaymentModel.updateStatus(rawTx.id, 'REFUND_PENDING', {
        refundStatus: 'REFUND_PENDING',
      }, { actorType: 'USER', actorId: req.user.id, eventName: 'REFUND_REQUESTED' });

      const refundRes = await adapter.initiateRefund(rawTx, req.body?.reason || 'User refund request');
      const updated = BillPaymentModel.updateStatus(rawTx.id, 'REFUNDED', {
        refundStatus: 'REFUNDED',
        refundRef: refundRes.refundRef,
      }, { actorType: 'PROVIDER', eventName: 'REFUND_COMPLETED', metadata: refundRes });

      return successResponse(res, {
        statusCode: 200,
        message: 'Refund processed successfully',
        data: { transaction: updated },
      });
    } catch (error) {
      next(error);
    }
  }

  /**
   * POST /api/bill-payments/webhook
   * Verifies provider HMAC signature before mutating asynchronous bill settlement or refund state.
   */
  static async handleWebhook(req, res, next) {
    try {
      const adapter = getProviderAdapter();
      const rawBody = req.rawBody || Buffer.from(JSON.stringify(req.body || {}));
      const valid = adapter.verifyWebhookSignature(rawBody, req.headers);

      if (!valid) {
        return errorResponse(res, { statusCode: 401, message: 'Invalid provider webhook signature' });
      }

      const { transactionId, providerTxRef, status, providerResponseRef, refundRef, reason } = req.body || {};
      const rawTx = transactionId
        ? BillPaymentModel.getRawById(transactionId)
        : BillPaymentModel.findByProviderTxRef(providerTxRef);

      if (!rawTx) {
        return errorResponse(res, { statusCode: 404, message: 'Referenced transaction not found' });
      }

      const normalized = String(status || '').toUpperCase();
      let updated;

      if (normalized === 'SUCCESS') {
        updated = BillPaymentModel.updateStatus(rawTx.id, 'SUCCESS', {
          providerResponseRef: providerResponseRef || rawTx.providerResponseRef,
          reconciledAt: new Date().toISOString(),
        }, { actorType: 'WEBHOOK', eventName: 'WEBHOOK_SETTLEMENT_SUCCESS' });
      } else if (normalized === 'FAILED') {
        BillPaymentModel.updateStatus(rawTx.id, 'FAILED', {
          failureReason: reason || 'Async provider settlement failure',
          providerResponseRef: providerResponseRef || rawTx.providerResponseRef,
        }, { actorType: 'WEBHOOK', eventName: 'WEBHOOK_SETTLEMENT_FAILED' });

        updated = BillPaymentModel.updateStatus(rawTx.id, 'REFUND_PENDING', {
          refundStatus: 'REFUND_PENDING',
        }, { actorType: 'WEBHOOK', eventName: 'WEBHOOK_REFUND_PENDING' });
      } else if (normalized === 'REFUNDED') {
        updated = BillPaymentModel.updateStatus(rawTx.id, 'REFUNDED', {
          refundStatus: 'REFUNDED',
          refundRef: refundRef || rawTx.refundRef,
        }, { actorType: 'WEBHOOK', eventName: 'WEBHOOK_REFUND_COMPLETED' });
      } else {
        return errorResponse(res, { statusCode: 400, message: `Unsupported webhook status: ${status}` });
      }

      return successResponse(res, {
        statusCode: 200,
        message: 'Webhook processed',
        data: { transaction: updated },
      });
    } catch (error) {
      next(error);
    }
  }

  static async listSavedBillers(req, res, next) {
    try {
      const savedBillers = BillPaymentModel.listSavedBillers(req.user.id);
      return successResponse(res, {
        statusCode: 200,
        message: 'Saved billers retrieved',
        data: { savedBillers, total: savedBillers.length },
      });
    } catch (error) {
      next(error);
    }
  }

  static async saveBiller(req, res, next) {
    try {
      const body = req.body || {};
      const accountRef =
        body.accountReference ||
        body.mobileNumber ||
        body.customerParams?.consumerNumber ||
        body.customerParams?.mobileNumber;

      const adapter = getProviderAdapter();
      const validated = await adapter.validateAccount({
        category: body.category,
        billerId: body.billerId || body.operator,
        accountReference: accountRef,
        customerParams: body.customerParams || { consumerNumber: accountRef },
      });

      const saved = BillPaymentModel.saveBiller(req.user.id, {
        category: validated.category,
        billerId: validated.billerId,
        billerName: body.billerName || validated.billerName,
        accountReference: validated.accountReference,
        customerParams: body.customerParams || { consumerNumber: validated.accountReference },
        nickname: body.nickname || validated.customerName || validated.billerName,
      });

      return successResponse(res, {
        statusCode: 201,
        message: 'Biller saved for quick payments',
        data: { savedBiller: saved },
      });
    } catch (error) {
      next(error);
    }
  }

  static async deleteSavedBiller(req, res, next) {
    try {
      BillPaymentModel.deleteSavedBiller(req.params.id, req.user.id);
      return successResponse(res, {
        statusCode: 200,
        message: 'Saved biller removed',
        data: { id: req.params.id },
      });
    } catch (error) {
      next(error);
    }
  }
}

module.exports = BillPaymentController;
