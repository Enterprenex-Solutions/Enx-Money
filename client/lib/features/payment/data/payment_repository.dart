import '../../../core/network/api_client.dart';

class CheckoutOrder {
  final String intentId, order_id, razorpayKey, currency;
  final int amountInPaise;

  CheckoutOrder(this.intentId, this.order_id, this.razorpayKey, this.currency, this.amountInPaise);
}

class PaymentRepository {
  final _api = ApiClient();

  Future<CheckoutOrder?> createOrder({
    required int amountPaise,
    required String purpose,
    String? referenceId,
    String currency = 'INR',
  }) async {
    final res = await _api.post('/api/v1/payment/create-order', body: {
      'amount' : amountPaise,
      'currency': currency,
      'purpose': purpose,
      if (referenceId != null) 'referenceId': referenceId,
    });
    final d = res['data'] ?? res;
    if (d == null || d['success'] == false) return null;
    return CheckoutOrder(d['intentId'] ?? '', d['order_id'] ?? '', d['key_id'] ?? '', d['currency'] ?? 'INR', ((d['amount'] ?? 0) as num).toInt(),);
  }

  Future<bool> verify({
    required String order_id, required String paymentId, required String signature,
  }) async {
    final res = await _api.post('/api/v1/payment/verify', body: {
      'razorpay_order_id': order_id,
      'razorpay_payment_id':paymentId,
      'razorpay_signature':signature,
    });
    final d = res['data'] ?? res;
    return d != null && d['success'] != false && d['status'] == "PAID";
  }
}