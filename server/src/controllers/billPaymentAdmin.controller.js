/**
 * ENX Money — Admin Bill Payments & Reconciliation Controller
 * Protected by authenticateToken + requireAdmin.
 */
const BillPaymentModel = require('../models/billPayment.model');
const {
  getProviderAdapter,
  getAdminProviderConfig,
  updateAdminProviderConfig,
} = require('../services/billPayment/billProvider.adapter');
const { successResponse, errorResponse } = require('../utils/response.util');

function escapeCsvCell(val) {
  let str = String(val ?? '');
  if (/^[=+\-@]/.test(str)) {
    str = `'${str}`;
  }
  return `"${str.replace(/"/g, '""')}"`;
}

class BillPaymentAdminController {
  static async listTransactions(req, res, next) {
    try {
      const { category, status, from, to, search, pendingOnly, failedOnly } = req.query;
      const transactions = BillPaymentModel.listAll({
        category,
        status,
        from,
        to,
        search,
        pendingOnly,
        failedOnly,
      });

      return successResponse(res, {
        statusCode: 200,
        message: 'Admin bill payment transactions retrieved',
        data: { transactions, total: transactions.length },
      });
    } catch (error) {
      next(error);
    }
  }

  static async getSummary(req, res, next) {
    try {
      const startedAt = Date.now();
      const all = BillPaymentModel.listAll({});
      const statusCounts = {};
      let totalVolumePaise = 0;
      let successVolumePaise = 0;
      let providerCommissionPaise = 0;
      let providerChargesPaise = 0;
      let refundAdjustmentPaise = 0;

      const breakdown = {
        MOBILE_RECHARGE: { count: 0, volumePaise: 0 },
        ELECTRICITY: { count: 0, volumePaise: 0 },
        GAS: { count: 0, volumePaise: 0 },
        FINANCIAL: { count: 0, volumePaise: 0 },
        OTHER: { count: 0, volumePaise: 0 },
      };

      for (const tx of all) {
        statusCounts[tx.status] = (statusCounts[tx.status] || 0) + 1;
        const amt = Number(tx.amountPaise || 0);
        totalVolumePaise += amt;
        refundAdjustmentPaise += Number(tx.refundAdjustmentPaise || 0);
        if (tx.status === 'SUCCESS') {
          successVolumePaise += amt;
          providerCommissionPaise += Number(tx.providerCommissionPaise || 0);
          providerChargesPaise += Number(tx.providerChargesPaise || 0);
        }

        const bucket =
          tx.category === 'MOBILE_RECHARGE'
            ? 'MOBILE_RECHARGE'
            : tx.category === 'ELECTRICITY'
              ? 'ELECTRICITY'
              : ['LPG_GAS', 'PIPED_GAS'].includes(tx.category)
                ? 'GAS'
                : ['FASTAG', 'INSURANCE', 'LOAN_REPAYMENT', 'CREDIT_CARD'].includes(tx.category)
                  ? 'FINANCIAL'
                  : 'OTHER';
        breakdown[bucket].count += 1;
        breakdown[bucket].volumePaise += amt;
      }

      const pendingCount =
        (statusCounts.PAYMENT_PENDING || 0) +
        (statusCounts.PAYMENT_SUCCESS || 0) +
        (statusCounts.PROCESSING || 0);
      const refundCount = (statusCounts.REFUND_PENDING || 0) + (statusCounts.REFUNDED || 0);

      const providerConfig = getAdminProviderConfig();
      let providerHealthStatus = 'HEALTHY';
      try {
        const adapter = getProviderAdapter();
        if (!adapter.isConfigured()) providerHealthStatus = 'UNCONFIGURED';
      } catch (_) {
        providerHealthStatus = 'UNCONFIGURED';
      }

      return successResponse(res, {
        statusCode: 200,
        message: 'Admin bill payments summary retrieved',
        data: {
          totalTransactions: all.length,
          totalVolumePaise,
          successCount: statusCounts.SUCCESS || 0,
          successVolumePaise,
          pendingCount,
          failedCount: statusCounts.FAILED || 0,
          refundCount,
          convenienceFeePaise: 0,
          providerCommissionPaise,
          providerChargesPaise,
          netEarningsPaise: Math.max(0, providerCommissionPaise - providerChargesPaise),
          refundAdjustmentPaise,
          commissionSource: providerConfig.providerMode === 'live' ? 'PROVIDER_SETTLEMENT_REPORT' : 'SANDBOX_SIMULATED',
          categoryBreakdown: breakdown,
          statusCounts,
          providerConfig,
          providerHealth: {
            status: providerHealthStatus,
            mode: providerConfig.providerMode,
            providerName: providerConfig.providerName,
            latencyMs: Date.now() - startedAt,
            checkedAt: new Date().toISOString(),
          },
        },
      });
    } catch (error) {
      next(error);
    }
  }

  static async getProviderConfig(req, res, next) {
    try {
      return successResponse(res, {
        statusCode: 200,
        message: 'Provider configuration retrieved',
        data: getAdminProviderConfig(),
      });
    } catch (error) {
      next(error);
    }
  }

  static async updateProviderConfig(req, res, next) {
    try {
      const updated = updateAdminProviderConfig(req.body || {}, req.user?.id);
      return successResponse(res, {
        statusCode: 200,
        message: 'Provider configuration updated',
        data: updated,
      });
    } catch (error) {
      next(error);
    }
  }

  static async reconcileTransaction(req, res, next) {
    try {
      const id = req.params.transaction_id || req.params.id;
      const rawTx = BillPaymentModel.getRawById(id);
      if (!rawTx) {
        return errorResponse(res, { statusCode: 404, message: 'Transaction not found' });
      }
      if (!['PAYMENT_SUCCESS', 'PROCESSING'].includes(rawTx.status)) {
        return successResponse(res, {
          statusCode: 200,
          message: 'No pending reconciliation required',
          data: { transaction: BillPaymentModel.getById(id, null, true) },
        });
      }

      const adapter = getProviderAdapter();
      const check = await adapter.checkStatus(rawTx.providerTxRef || rawTx.id);
      const nextStatus = check.status === 'FAILED' ? 'REFUND_PENDING' : (check.status === 'SUCCESS' ? 'SUCCESS' : 'PROCESSING');

      const updated = BillPaymentModel.updateStatus(rawTx.id, nextStatus, {
        providerResponseRef: check.providerResponseRef || rawTx.providerResponseRef,
        reconciledAt: new Date().toISOString(),
        refundStatus: nextStatus === 'REFUND_PENDING' ? 'REFUND_PENDING' : rawTx.refundStatus,
      }, { actorType: 'ADMIN', actorId: req.user?.id, eventName: 'ADMIN_RECONCILED', metadata: check });

      return successResponse(res, {
        statusCode: 200,
        message: 'Transaction reconciled by admin',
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
      if (!rawTx) {
        return errorResponse(res, { statusCode: 404, message: 'Transaction not found' });
      }
      if (rawTx.status === 'REFUNDED') {
        return successResponse(res, {
          statusCode: 200,
          message: 'Already refunded',
          data: { transaction: BillPaymentModel.getById(id, null, true) },
        });
      }
      if (!rawTx.gatewayPaymentId) {
        return errorResponse(res, { statusCode: 409, message: 'No captured gateway payment to refund' });
      }

      const adapter = getProviderAdapter();
      BillPaymentModel.updateStatus(rawTx.id, 'REFUND_PENDING', {
        refundStatus: 'REFUND_PENDING',
      }, { actorType: 'ADMIN', actorId: req.user?.id, eventName: 'ADMIN_REFUND_INITIATED' });

      const refundRes = await adapter.initiateRefund(rawTx, req.body?.reason || 'Admin refund');
      const updated = BillPaymentModel.updateStatus(rawTx.id, 'REFUNDED', {
        refundStatus: 'REFUNDED',
        refundRef: refundRes.refundRef,
      }, { actorType: 'ADMIN', actorId: req.user?.id, eventName: 'ADMIN_REFUND_COMPLETED', metadata: refundRes });

      return successResponse(res, {
        statusCode: 200,
        message: 'Refund completed by admin',
        data: { transaction: updated },
      });
    } catch (error) {
      next(error);
    }
  }

  static async exportCsv(req, res, next) {
    try {
      const { category, status, from, to, search } = req.query;
      const items = BillPaymentModel.listAll({ category, status, from, to, search });
      const headers = [
        'Transaction ID',
        'User ID',
        'Category',
        'Biller',
        'Masked Account',
        'Amount (INR)',
        'Status',
        'Payment Method',
        'Gateway Payment ID',
        'Provider Tx Ref',
        'Refund Status',
        'Refund Ref',
        'Created At',
      ];

      const rows = [
        headers.map(escapeCsvCell).join(','),
        ...items.map((tx) =>
          [
            tx.id,
            tx.userId,
            tx.category,
            tx.billerName,
            tx.maskedAccountRef,
            (Number(tx.amountPaise || 0) / 100).toFixed(2),
            tx.status,
            tx.paymentMethod,
            tx.gatewayPaymentId || '',
            tx.providerTxRef || '',
            tx.refundStatus || '',
            tx.refundRef || '',
            tx.createdAt,
          ]
            .map(escapeCsvCell)
            .join(',')
        ),
      ];

      res.setHeader('Content-Type', 'text/csv; charset=utf-8');
      res.setHeader('Content-Disposition', 'attachment; filename="enx_bill_payments_report.csv"');
      return res.status(200).send(rows.join('\n'));
    } catch (error) {
      next(error);
    }
  }
}

module.exports = BillPaymentAdminController;
