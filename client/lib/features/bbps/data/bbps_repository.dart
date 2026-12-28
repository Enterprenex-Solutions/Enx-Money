import '../../../core/network/api_client.dart';

class BbpsRepository {
  final ApiClient _apiClient = ApiClient();

  dynamic _verifiedData(Map<String, dynamic> response) {
    if (response['success'] != true) {
      throw Exception(response['message'] ?? 'BBPS request failed');
    }

    if (response['simulated'] != true) {
      throw Exception('Unverified BBPS environment');
    }

    return response['data'];
  }

  List<Map<String, dynamic>> _list(Map<String, dynamic> response) {
    final data = _verifiedData(response);

    if (data is! List) {
      throw Exception('Invalid BBPS response');
    }

    return data.map((item) => Map<String, dynamic>.from(item as Map)).toList();
  }

  Map<String, dynamic> _object(Map<String, dynamic> response) {
    final data = _verifiedData(response);

    if (data is! Map) {
      throw Exception('Invalid BBPS response');
    }

    return Map<String, dynamic>.from(data);
  }

  Future<List<Map<String, dynamic>>> getOperators() async {
    return _list(await _apiClient.get('/bbps/operators'));
  }

  Future<List<Map<String, dynamic>>> getPlans(String operator) async {
    return _list(
      await _apiClient.get('/bbps/plans/${Uri.encodeComponent(operator)}'),
    );
  }

  Future<List<Map<String, dynamic>>> getGasProviders() async {
    return _list(await _apiClient.get('/bbps/gas-providers'));
  }

  Future<Map<String, dynamic>> createRechargeQuote({
    required String operator,
    required String mobileNumber,
    required String planId,
  }) async {
    return _object(
      await _apiClient.post(
        '/bbps/quotes',
        body: {
          'type': 'MOBILE_RECHARGE',
          'operator': operator,
          'mobileNumber': mobileNumber,
          'planId': planId,
        },
      ),
    );
  }

  Future<Map<String, dynamic>> fetchGasBill({
    required String providerId,
    required String consumerNumber,
  }) async {
    return _object(
      await _apiClient.post(
        '/bbps/quotes',
        body: {
          'type': 'GAS_BILL',
          'providerId': providerId,
          'consumerNumber': consumerNumber,
        },
      ),
    );
  }

  Future<Map<String, dynamic>> simulatePayment(String quoteId) async {
    return _object(
      await _apiClient.post('/bbps/transactions', body: {'quoteId': quoteId}),
    );
  }

  Future<List<Map<String, dynamic>>> getTransactions() async {
    return _list(await _apiClient.get('/bbps/transactions'));
  }

  Future<Map<String, dynamic>> getTransaction(String id) async {
    return _object(
      await _apiClient.get('/bbps/transactions/${Uri.encodeComponent(id)}'),
    );
  }

  Future<Map<String, dynamic>> reconcile(String id) async {
    return _object(
      await _apiClient.post(
        '/bbps/transactions/${Uri.encodeComponent(id)}/reconcile',
        body: {},
      ),
    );
  }

  Future<Map<String, dynamic>> refund(String id) async {
    return _object(
      await _apiClient.post(
        '/bbps/transactions/${Uri.encodeComponent(id)}/refund',
        body: {},
      ),
    );
  }

  Future<Map<String, dynamic>> getReceipt(String id) async {
    return _object(
      await _apiClient.get(
        '/bbps/transactions/${Uri.encodeComponent(id)}/receipt',
      ),
    );
  }
}
