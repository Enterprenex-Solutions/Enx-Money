import 'rzp_models.dart';

class RazorpayCheckout {
  RazorpayCheckout._();

  static void open({
    required Map<String, dynamic> options,
    required RzpSuccessCb onSuccess,
    required RzpErrorCb onError,
    RzpExternalWalletCb? onExternalWallet,
  }) {
    onError(const RzpError(
      code: 'unsupported',
      message: 'Payments are not supported on this platform.',
    ));
  }
}