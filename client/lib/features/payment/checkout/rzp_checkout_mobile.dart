import 'package:razorpay_flutter/razorpay_flutter.dart';
import 'rzp_models.dart';

class RazorpayCheckout {
  RazorpayCheckout._();

  static Razorpay? _razorpay;

  static void open({
    required Map<String, dynamic> options,
    required RzpSuccessCb onSuccess,
    required RzpErrorCb onError,
    RzpExternalWalletCb? onExternalWallet,
  }) {
    _razorpay?.clear();
    final rzp = Razorpay();
    _razorpay = rzp;

    rzp.on(Razorpay.EVENT_PAYMENT_SUCCESS, (PaymentSuccessResponse r) {
      rzp.clear();
      onSuccess(RzpSuccess(
        paymentId: r.paymentId,
        orderId: r.orderId,
        signature: r.signature,
      ));
    });
    rzp.on(Razorpay.EVENT_PAYMENT_ERROR, (PaymentFailureResponse r) {
      rzp.clear();
      onError(RzpError(code: r.code?.toString(), message: r.message));
    });
    rzp.on(Razorpay.EVENT_EXTERNAL_WALLET, (ExternalWalletResponse r) {
      rzp.clear();
      onExternalWallet?.call(RzpExternalWallet(walletName: r.walletName));
    });

    rzp.open(options);
  }
}