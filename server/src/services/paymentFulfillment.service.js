/**
 * Payment Fulfilment Service for ENX Money
 */

const paymentIntent = require('../models/paymentIntent.model');
const MultiAssetWalletModel = require('../models/multiAssetWallet.model');

const handlers = {
    WALLET_TOPUP: (intent, paymentId) => MultiAssetWalletModel.addMoney(intent.userId, {
        method: 'RAZORPAY',
        amount: intent.amount / 100, // paise to rupees
        assetType: 'INR',
        sourceDetails: { sourceName: `Razorpay ${paymentId}` },
    }),
};

class PaymentFulfillmentService {
    // For marking payment as paid and calling this only after payment signature has been verified.
    static complete(intent, paymentId) {
        const result = paymentIntent.markPaid(intent.id, paymentId);
        if (result.ok && !result.alreadyPaid) {
            const handler = handlers[intent.purpose];
            if (handler) handler(intent, paymentId);
        }
        return result;
    }
}

module.exports = PaymentFulfillmentService;