import 'dart:convert';
import 'dart:js_interop';
import 'rzp_models.dart';


@JS('enxOpenRazorpay')
external void _enxOpenRazorpay(
  JSString optionsJson,
  JSFunction onSuccess,
  JSFunction onError,
);

class RazorpayCheckout {
  RazorpayCheckout._();

  static void open({
    required Map<String, dynamic> options,
    required RzpSuccessCb onSuccess,
    required RzpErrorCb onError,
    RzpExternalWalletCb? onExternalWallet,
  }) {
    final webOptions = Map<String, dynamic>.of(options);

    // The mobile SDK takes method: 'upi'.
    if (webOptions['method'] == 'upi') {
      webOptions['method'] = {
        'upi': true,
        'card': false,
        'netbanking': false,
        'wallet': false,
      };
      webOptions.remove('upi');
    }

    void success(JSString paymentId, JSString orderId, JSString signature) {
      onSuccess(RzpSuccess(
        paymentId: paymentId.toDart,
        orderId: orderId.toDart,
        signature: signature.toDart,
      ));
    }

    void failure(JSString code, JSString message) {
      onError(RzpError(code: code.toDart, message: message.toDart));
    }

    _enxOpenRazorpay(jsonEncode(webOptions).toJS, success.toJS, failure.toJS);
  }
}