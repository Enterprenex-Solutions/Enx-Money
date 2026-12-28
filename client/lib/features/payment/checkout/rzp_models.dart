// Platform new-tral Razorpay checkout result
class RzpSuccess {
  final String? paymentId;
  final String? orderId;
  final String? signature;
  const RzpSuccess({this.paymentId, this.orderId, this.signature});
}

class RzpError {
  final String? code;
  final String? message;
  const RzpError({this.code, this.message});
}

class RzpExternalWallet {
  final String? walletName;
  const RzpExternalWallet({this.walletName});
}

typedef RzpSuccessCb = void Function(RzpSuccess response);
typedef RzpErrorCb = void Function(RzpError response);
typedef RzpExternalWalletCb = void Function(RzpExternalWallet response);