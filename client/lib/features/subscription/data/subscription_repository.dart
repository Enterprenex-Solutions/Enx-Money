import 'package:flutter/foundation.dart';
import '../../../core/network/api_client.dart';
import '../models/plan_model.dart';
import '../models/subscription_model.dart';
import '../models/invoice_model.dart';

class SubscriptionRepository {
  static final SubscriptionRepository _instance = SubscriptionRepository._internal();
  factory SubscriptionRepository() => _instance;
  SubscriptionRepository._internal();

  final ApiClient _api = ApiClient();

  SubscriptionModel? _cachedSubscription;
  List<PlanModel>? _cachedPlans;
  Map<String, Map<String, dynamic>>? _cachedEntitlements;

  SubscriptionModel? get cachedSubscription => _cachedSubscription;

  // ── Plans ──────────────────────────────────────────────────────────────────
  Future<List<PlanModel>> getPlans({bool forceRefresh = false}) async {
    if (!forceRefresh && _cachedPlans != null) return _cachedPlans!;
    try {
      final response = await _api.get('/api/v1/subscription/plans');
      if (response['success'] == true && response['data'] != null) {
        final list = (response['data'] as List<dynamic>)
            .map((p) => PlanModel.fromJson(p as Map<String, dynamic>))
            .toList();
        _cachedPlans = list;
        return list;
      }
    } catch (e) {
      debugPrint('[SubscriptionRepo] getPlans error: $e');
    }
    _cachedPlans ??= PlanModel.defaultPlans;
    if (_cachedPlans!.isEmpty) _cachedPlans = PlanModel.defaultPlans;
    return _cachedPlans!;
  }

  // ── Current Subscription ───────────────────────────────────────────────────
  Future<SubscriptionModel> getCurrentSubscription({bool forceRefresh = false}) async {
    try {
      final response = await _api.get('/api/v1/subscription');
      if (response['success'] == true && response['data'] != null) {
        _cachedSubscription = SubscriptionModel.fromJson(
          response['data'] as Map<String, dynamic>,
        );
        return _cachedSubscription!;
      }
    } catch (e) {
      debugPrint('[SubscriptionRepo] getCurrentSubscription error: $e');
    }

    _cachedSubscription = SubscriptionModel.free();
    _cachedEntitlements = null;
    return _cachedSubscription!;
  }

  // ── Checkout / Order Creation (Payment Gateway) ───────────────────────────
  Future<CheckoutData?> checkout({
    required String planId,
    required String billingCycle,
    String? couponCode,
  }) async {
    return createPaymentOrder(
      planId: planId,
      billingCycle: billingCycle,
      couponCode: couponCode,
    );
  }

  Future<CheckoutData?> createPaymentOrder({
    required String planId,
    required String billingCycle,
    String? couponCode,
  }) async {
    try {
      final response = await _api.post(
        '/api/v1/subscription/create-order',
        body: {
          'plan_id': planId,
          'billing_cycle': billingCycle,
          if (couponCode != null && couponCode.isNotEmpty)
            'coupon_code': couponCode,
        },
      );

      if (response['success'] == true &&
          response['data'] is Map<String, dynamic>) {
        return CheckoutData.fromJson(
          response['data'] as Map<String, dynamic>,
        );
      }
    } catch (e) {
      debugPrint('[SubscriptionRepo] Server checkout failed');
    }

    return null;
  }

  // ── Verify Payment ─────────────────────────────────────────────────────────
  Future<bool> verifyPayment({
    required String orderId,
    required String paymentId,
    required String signature,
    required String planId,
    required String billingCycle,
  }) async {
    final result = await verifyPaymentWithDetails(
      orderId: orderId,
      paymentId: paymentId,
      signature: signature,
      planId: planId,
      billingCycle: billingCycle,
    );
    return result != null;
  }

  Future<Map<String, dynamic>?> verifyPaymentWithDetails({
    required String orderId,
    required String paymentId,
    required String signature,
    required String planId,
    required String billingCycle,
    String? method,
  }) async {
    try {
      final response = await _api.post(
        '/api/v1/subscription/verify',
        body: {
          'order_id': orderId,
          'payment_id': paymentId,
          'signature': signature,
          'plan_id': planId,
          'billing_cycle': billingCycle,
          if (method != null) 'method': method,
        },
      );

      final data = response['data'];

      if (response['success'] == true &&
          data is Map<String, dynamic> &&
          data['verified'] == true &&
          data['subscription'] is Map &&
          data['invoice'] is Map) {
        clearCache();
        return data;
      }
    } catch (e) {
      debugPrint('[SubscriptionRepo] Server verification failed');
    }

    return null;
  }

  // ── Payment History ────────────────────────────────────────────────────────
  Future<List<Map<String, dynamic>>> getPayments() async {
    List<Map<String, dynamic>> remoteList = [];
    try {
      final response = await _api.get('/api/v1/subscription/payments');
      if (response['success'] == true && response['data'] != null) {
        final data = response['data'];
        if (data is Map && data['payments'] is List) {
          remoteList = List<Map<String, dynamic>>.from(data['payments'] as List);
        }
      }
    } catch (e) {
      debugPrint('[SubscriptionRepo] getPayments error: $e');
    }

    return remoteList;
  }

  // ── Trigger Webhook Activation ─────────────────────────────────────────────
  // Webhook activation is restricted to the payment provider.
  @Deprecated('Use server-side payment verification instead.')
  Future<Map<String, dynamic>?> triggerWebhookActivation({
    required String orderId,
    required String paymentId,
    required String planId,
    required String billingCycle,
    String method = 'upi',
    String? billingName,
    String? billingEmail,
  }) async {
    return null;
  }

  // ── Cancel ─────────────────────────────────────────────────────────────────
  Future<bool> cancelSubscription() async {
    try {
      final response = await _api.post('/api/v1/subscription/cancel', body: {});
      if (response['success'] == true) {
        _cachedSubscription = null;
        return true;
      }
    } catch (e) {
      debugPrint('[SubscriptionRepo] cancel error: $e');
    }
    return false;
  }

  // ── Reactivate ─────────────────────────────────────────────────────────────
  Future<bool> reactivateSubscription() async {
    try {
      final response = await _api.post('/api/v1/subscription/reactivate', body: {});
      if (response['success'] == true) {
        _cachedSubscription = null;
        return true;
      }
    } catch (e) {
      debugPrint('[SubscriptionRepo] reactivate error: $e');
    }
    return false;
  }

  // ── Invoices ───────────────────────────────────────────────────────────────
  Future<List<SubscriptionInvoice>> getInvoices() async {
    try {
      final response = await _api.get('/api/v1/subscription/invoices');
      if (response['success'] == true && response['data'] != null) {
        return (response['data'] as List<dynamic>)
            .map((i) => SubscriptionInvoice.fromJson(i as Map<String, dynamic>))
            .toList();
      }
    } catch (e) {
      debugPrint('[SubscriptionRepo] getInvoices error: $e');
    }
    return [];
  }

  // ── Entitlements ───────────────────────────────────────────────────────────
  Future<Map<String, Map<String, dynamic>>> getEntitlements({
    bool forceRefresh = false,
  }) async {
    try {
      final response = await _api.get('/api/v1/entitlements');

      if (response['success'] == true &&
          response['data'] is Map<String, dynamic>) {
        final data = response['data'] as Map<String, dynamic>;
        final raw = data['entitlements'];

        if (raw is Map<String, dynamic>) {
          _cachedEntitlements = raw.map(
            (k, v) => MapEntry(k, v as Map<String, dynamic>),
          );
          return _cachedEntitlements!;
        }
      }
    } catch (e) {
      debugPrint('[SubscriptionRepo] Entitlement request failed');
    }

    _cachedEntitlements = null;
    return {};
  }

  Future<bool> canAccess(String featureCode) async {
    try {
      final entitlements = await getEntitlements(
        forceRefresh: true,
      );

      return entitlements[
        featureCode.trim().toUpperCase()
      ]?['allowed'] == true;
    } catch (_) {
      return false;
    }
  }

  // ── Coupon Validation ──────────────────────────────────────────────────────
  Future<Map<String, dynamic>?> validateCoupon({
    required String code,
    required String planId,
    required String billingCycle,
  }) async {
    try {
      final response = await _api.post('/api/v1/coupons/validate', body: {
        'code': code,
        'plan_id': planId,
        'billing_cycle': billingCycle,
      });
      return response;
    } catch (e) {
      debugPrint('[SubscriptionRepo] validateCoupon error: $e');
      return null;
    }
  }

  void clearCache() {
    _cachedSubscription = null;
    _cachedPlans = null;
    _cachedEntitlements = null;
  }
}
