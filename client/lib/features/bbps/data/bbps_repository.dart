import '../../../core/network/api_client.dart';

class BbpsRepository {
  final ApiClient _apiClient = ApiClient();

  dynamic _verifiedData(Map<String, dynamic> response) {
    if (response['success'] != true) {
      throw Exception(response['message'] ?? response['error'] ?? 'Bill payment request failed');
    }
    return response['data'] ?? response;
  }

  Future<Map<String, dynamic>> getCategories() async {
    final data = _verifiedData(await _apiClient.get('/api/v1/bill-payments/categories'));
    return Map<String, dynamic>.from(data as Map);
  }

  Future<Map<String, dynamic>> getOperators({String? category, String? state}) async {
    final params = <String, String>{};
    if (category != null && category.isNotEmpty) params['category'] = category;
    if (state != null && state.isNotEmpty && state != 'ALL') params['state'] = state;
    final query = Uri(queryParameters: params).query;
    final path = query.isEmpty ? '/api/v1/bill-payments/operators' : '/api/v1/bill-payments/operators?$query';
    final data = _verifiedData(await _apiClient.get(path));
    return Map<String, dynamic>.from(data as Map);
  }

  Future<Map<String, dynamic>> detectOperator(String mobileNumber) async {
    final data = _verifiedData(
      await _apiClient.post('/api/v1/bill-payments/detect-operator', body: {'mobileNumber': mobileNumber}),
    );
    return Map<String, dynamic>.from(data as Map);
  }

  Future<Map<String, dynamic>> getRechargePlans({
    required String operator,
    String rechargeType = 'PREPAID',
    String? planCategory,
  }) async {
    final params = <String, String>{
      'operator': operator,
      'type': rechargeType,
      if (planCategory != null && planCategory.isNotEmpty) 'planCategory': planCategory,
    };
    final query = Uri(queryParameters: params).query;
    final data = _verifiedData(await _apiClient.get('/api/v1/recharge/plans?$query'));
    return Map<String, dynamic>.from(data as Map);
  }

  Future<Map<String, dynamic>> getBillerMetadata(String billerId) async {
    final data = _verifiedData(
      await _apiClient.get('/api/v1/bill-payments/billers/${Uri.encodeComponent(billerId)}/metadata'),
    );
    return Map<String, dynamic>.from(data as Map);
  }

  Future<Map<String, dynamic>> validateAccount(Map<String, dynamic> payload) async {
    final data = _verifiedData(await _apiClient.post('/api/v1/bill-payments/customer/validate', body: payload));
    return Map<String, dynamic>.from(data as Map);
  }

  Future<Map<String, dynamic>> validateCustomer(Map<String, dynamic> payload) => validateAccount(payload);

  Future<Map<String, dynamic>> fetchBill(Map<String, dynamic> payload) async {
    final data = _verifiedData(await _apiClient.post('/api/v1/bill-payments/fetch-bill', body: payload));
    return Map<String, dynamic>.from(data as Map);
  }

  Future<Map<String, dynamic>> initiatePayment(Map<String, dynamic> payload) async {
    final data = _verifiedData(await _apiClient.post('/api/v1/bill-payments/initiate', body: payload));
    return Map<String, dynamic>.from(data as Map);
  }

  Future<Map<String, dynamic>> verifyPayment({
    required String transactionId,
    required String orderId,
    required String paymentId,
    required String signature,
  }) async {
    final data = _verifiedData(
      await _apiClient.post(
        '/api/v1/bill-payments/payment/verify',
        body: {
          'transactionId': transactionId,
          'order_id': orderId,
          'payment_id': paymentId,
          'razorpay_signature': signature,
        },
      ),
    );
    return Map<String, dynamic>.from(data as Map);
  }

  Future<Map<String, dynamic>> sandboxSimulatePayment({
    required String transactionId,
    required String orderId,
  }) async {
    final data = _verifiedData(
      await _apiClient.post(
        '/api/v1/bill-payments/payment/sandbox-simulate',
        body: {'transactionId': transactionId, 'order_id': orderId},
      ),
    );
    return Map<String, dynamic>.from(data as Map);
  }

  Future<Map<String, dynamic>> cancelPayment({
    required String transactionId,
    String? orderId,
    String? reason,
  }) async {
    final data = _verifiedData(
      await _apiClient.post(
        '/api/v1/bill-payments/payment/cancel',
        body: {'transactionId': transactionId, 'order_id': orderId, 'reason': reason},
      ),
    );
    return Map<String, dynamic>.from(data as Map);
  }

  Future<List<Map<String, dynamic>>> getTransactions({String? status}) async {
    final qs = (status != null && status != 'ALL') ? '?status=${Uri.encodeComponent(status)}' : '';
    final data = _verifiedData(await _apiClient.get('/api/v1/bill-payments/transactions$qs'));
    final list = (data as Map)['transactions'] as List? ?? const [];
    return list.map((item) => Map<String, dynamic>.from(item as Map)).toList();
  }

  Future<Map<String, dynamic>> reconcile(String id) async {
    final data = _verifiedData(
      await _apiClient.post('/api/v1/bill-payments/transactions/${Uri.encodeComponent(id)}/reconcile', body: {}),
    );
    return Map<String, dynamic>.from(data as Map);
  }

  Future<Map<String, dynamic>> refund(String id, {String? reason}) async {
    final data = _verifiedData(
      await _apiClient.post('/api/v1/bill-payments/transactions/${Uri.encodeComponent(id)}/refund', body: {'reason': reason}),
    );
    return Map<String, dynamic>.from(data as Map);
  }

  Future<Map<String, dynamic>> getReceipt(String id) async {
    final data = _verifiedData(
      await _apiClient.get('/api/v1/bill-payments/transactions/${Uri.encodeComponent(id)}/receipt'),
    );
    return Map<String, dynamic>.from(data as Map);
  }

  Future<List<Map<String, dynamic>>> getSavedBillers() async {
    final data = _verifiedData(await _apiClient.get('/api/v1/bill-payments/saved-billers'));
    final list = (data as Map)['savedBillers'] as List? ?? const [];
    return list.map((item) => Map<String, dynamic>.from(item as Map)).toList();
  }

  Future<Map<String, dynamic>> saveBiller({
    required String category,
    required String billerId,
    String? billerName,
    required String accountReference,
    Map<String, dynamic>? customerParams,
    String? nickname,
  }) async {
    final data = _verifiedData(
      await _apiClient.post(
        '/api/v1/bill-payments/saved-billers',
        body: {
          'category': category,
          'billerId': billerId,
          if (billerName != null) 'billerName': billerName,
          'accountReference': accountReference,
          if (customerParams != null) 'customerParams': customerParams,
          if (nickname != null && nickname.trim().isNotEmpty) 'nickname': nickname.trim(),
        },
      ),
    );
    return Map<String, dynamic>.from((data as Map)['savedBiller'] as Map);
  }

  Future<void> deleteSavedBiller(String id) async {
    _verifiedData(
      await _apiClient.delete('/api/v1/bill-payments/saved-billers/${Uri.encodeComponent(id)}'),
    );
  }
}
