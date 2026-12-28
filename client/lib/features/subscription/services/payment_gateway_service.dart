import '../../../core/network/api_config.dart';
// ENX Money — Real Payment Gateway Checkout Service
// Production Payment Gateway Integration via Razorpay Native SDK

import 'dart:async';
import 'package:flutter/material.dart';
import '../../payment/checkout/rzp_checkout.dart';
import '../data/subscription_repository.dart';
import '../../payment/data/payment_repository.dart';
import '../../../core/network/api_client.dart';
import '../models/invoice_model.dart';
import '../models/plan_model.dart';
import '../presentation/widgets/subscription_success_dialog.dart';

// /// Real Production Payment Gateway Integration via Razorpay Native SDK
// class RazorpayCheckout {
//   RazorpayCheckout._();

//   static Razorpay? _razorpay;

//   /// Launch the real native Razorpay checkout
//   static void open({
//     required Map<String, dynamic> options,
//     required void Function(PaymentSuccessResponse) onSuccess,
//     required void Function(PaymentFailureResponse) onError,
//     void Function(ExternalWalletResponse)? onExternalWallet,
//   }) {
//     try {
//       _razorpay?.clear();
//     } catch (_) {}

//     _razorpay = Razorpay();

//     _razorpay!.on(Razorpay.EVENT_PAYMENT_SUCCESS, (PaymentSuccessResponse response) {
//       try {
//         _razorpay?.clear();
//       } catch (_) {}
//       onSuccess(response);
//     });

//     _razorpay!.on(Razorpay.EVENT_PAYMENT_ERROR, (PaymentFailureResponse response) {
//       try {
//         _razorpay?.clear();
//       } catch (_) {}
//       onError(response);
//     });

//     _razorpay!.on(Razorpay.EVENT_EXTERNAL_WALLET, (ExternalWalletResponse response) {
//       try {
//         _razorpay?.clear();
//       } catch (_) {}
//       if (onExternalWallet != null) {
//         onExternalWallet(response);
//       }
//     });

//     _razorpay!.open(options);
//   }

//   static void dispose() {
//     try {
//       _razorpay?.clear();
//     } catch (_) {}
//     _razorpay = null;
//   }
// }

/// High-Level Payment Gateway Orchestration Service
class PaymentGatewayService {
  PaymentGatewayService._();

  static final SubscriptionRepository _repo = SubscriptionRepository();
  static final PaymentRepository _paymentRepo = PaymentRepository();

  /// Start the complete, real payment gateway checkout flow
  static Future<bool> startSubscriptionCheckout({
    required BuildContext context,
    required PlanModel plan,
    required String billingCycle,
    double discount = 0,
    String? couponCode,
    bool isUpiIntentOnly = false,
    VoidCallback? onSuccess,
    ValueChanged<String>? onQaOrderCreated,
  }) async {
    final messenger = ScaffoldMessenger.of(context);

    // 1. Order Creation via POST /api/v1/subscription/create-order
    messenger.showSnackBar(
      const SnackBar(
        duration: Duration(milliseconds: 1200),
        backgroundColor: Color(0xFF1E293B),
        content: Row(
          children: [
            SizedBox(
              width: 16,
              height: 16,
              child: CircularProgressIndicator(strokeWidth: 2, color: Color(0xFF10B981)),
            ),
            SizedBox(width: 12),
            Text(
              'Connecting to ENX Money Secure Gateway...',
              style: TextStyle(color: Colors.white, fontSize: 12),
            ),
          ],
        ),
      ),
    );

    final checkoutData = await _repo.createPaymentOrder(
      planId: plan.id,
      billingCycle: billingCycle,
      couponCode: couponCode,
    );

    if (checkoutData == null || checkoutData.amountInPaise <= 0 || checkoutData.razorpayKey.isEmpty) {
      if (context.mounted) {
        messenger.showSnackBar(
          const SnackBar(
            backgroundColor: Color(0xFFEF4444),
            content: Text('Payment gateway order initialization failed. Please check network and try again.'),
          ),
        );
      }
      return false;
    }

    if (!context.mounted) return false;

    if (ApiConfig.subscriptionQaEnabled &&
        checkoutData.simulated &&
        checkoutData.orderId.startsWith('order_sim_')) {
      onQaOrderCreated?.call(checkoutData.orderId);
      messenger.showSnackBar(
        const SnackBar(
          content: Text(
            'QA order created. Awaiting simulated payment confirmation.',
          ),
        ),
      );
      return false;
    }

    if (checkoutData.simulated ||
        checkoutData.orderId.isEmpty ||
        checkoutData.razorpayKey.isEmpty ||
        checkoutData.orderId.startsWith('order_sim_') ||
        checkoutData.razorpayKey.startsWith('rzp_test_sim')) {
      messenger.showSnackBar(
        const SnackBar(
          content: Text(
            'Live checkout unavailable for this payment order.',
          ),
        ),
      );
      return false;
    }

    final completer = Completer<bool>();

    // 2. Prepare Razorpay Native SDK Checkout Options
    final options = <String, dynamic>{
      'key': checkoutData.razorpayKey,
      'amount': checkoutData.amountInPaise,
      'currency': checkoutData.currency,
      'name': 'ENX Money',
      'display_name': 'ENX Money',
      'description': 'Subscription: ${plan.displayName}',
      'prefill': {
        'contact': '9876543210',
        'email': 'billing@enxmoney.com',
      },
      'theme': {
        'color': '#10B981',
      },
      'modal': {
        'confirm_close': true,
      },
      'retry': {
        'enabled': false,
      },
    };

    // Attach order_id received from backend API (/api/v1/subscription/create-order)
    if (checkoutData.orderId.isNotEmpty) {
      options['order_id'] = checkoutData.orderId;
    }

    if (isUpiIntentOnly) {
      // Direct Native UPI Intent (Google Pay, PhonePe, Paytm apps directly detected by device OS)
      options['display_name'] = 'ENX Money';
      options['method'] = 'upi';
      options['upi'] = {
        'flow': 'intent',
      };
    } else {
      // Standard Gateway (Cards, NetBanking, AutoPay/Wallets, UPI)
      options['method'] = {
        'card': true,
        'netbanking': true,
        'wallet': true,
        'upi': true,
      };
      options['config'] = {
        'display': {
          'blocks': {
            'gateway': {
              'name': 'Cards, NetBanking, AutoPay & UPI',
              'instruments': [
                {'method': 'card'},
                {'method': 'netbanking'},
                {'method': 'wallet'},
                {'method': 'upi'},
              ],
            },
          },
          'sequence': ['block.gateway'],
          'preferences': {
            'show_default_blocks': true,
          },
        },
      };
    }

    // 3. Open Real Native Razorpay Gateway Sheet
    try {
      RazorpayCheckout.open(
        options: options,
        onError: (failure) {
          debugPrint('[Razorpay] Payment Failed/Cancelled: code=${failure.code}, message=${failure.message}');
          if (context.mounted) {
            messenger.showSnackBar(
              const SnackBar(
                backgroundColor: Color(0xFFEF4444),
                behavior: SnackBarBehavior.floating,
                content: Text('Transaction cancelled or failed. Please try again.'),
              ),
            );
          }
          if (!completer.isCompleted) completer.complete(false);
        },
        onExternalWallet: (wallet) {
          debugPrint('[Razorpay] External Wallet Selected: ${wallet.walletName}');
          if (context.mounted) {
            messenger.showSnackBar(
              SnackBar(
                backgroundColor: const Color(0xFF1E293B),
                content: Text('External wallet chosen: ${wallet.walletName ?? 'Wallet'}.'),
              ),
            );
          }
          if (!completer.isCompleted) completer.complete(false);
        },
        onSuccess: (paymentResponse) async {
          debugPrint('[Razorpay] Payment Success: paymentId=${paymentResponse.paymentId}, orderId=${paymentResponse.orderId}');

          if (context.mounted) {
            messenger.showSnackBar(
              const SnackBar(
                duration: Duration(milliseconds: 1500),
                backgroundColor: Color(0xFF1E293B),
                content: Row(
                  children: [
                    SizedBox(
                      width: 16,
                      height: 16,
                      child: CircularProgressIndicator(strokeWidth: 2, color: Color(0xFF10B981)),
                    ),
                    SizedBox(width: 12),
                    Text(
                      'Verifying payment signature with ENX Money server...',
                      style: TextStyle(color: Colors.white, fontSize: 12),
                    ),
                  ],
                ),
              ),
            );
          }

          // 4. Cryptographic Server-side Verification via POST /api/v1/subscription/verify
          final verifyResult = await _repo.verifyPaymentWithDetails(
            orderId: paymentResponse.orderId ?? checkoutData.orderId,
            paymentId: paymentResponse.paymentId ?? '',
            signature: paymentResponse.signature ?? '',
            planId: plan.id,
            billingCycle: billingCycle,
          );

          if (verifyResult == null || (verifyResult['verified'] != true && verifyResult['status'] != 'SUCCESS')) {
            debugPrint('[Razorpay] Verification rejected by server: $verifyResult');
            if (context.mounted) {
              messenger.showSnackBar(
                const SnackBar(
                  backgroundColor: Color(0xFFEF4444),
                  behavior: SnackBarBehavior.floating,
                  content: Text(
                    'Payment was not completed. No changes were made to your subscription.',
                  ),
                ),
              );
            }
            if (!completer.isCompleted) completer.complete(false);
            return;
          }

          // 5. Verification 200 OK — Activate subscription!
          onSuccess?.call();

          final receiptId = (verifyResult['receipt_id'] ?? verifyResult['receiptId']) as String? ??
              'ENXI-${DateTime.now().year}-0001';
          final invoiceJson = verifyResult['invoice'] as Map<String, dynamic>?;
          final invoice = invoiceJson != null ? SubscriptionInvoice.fromJson(invoiceJson) : null;
          final entitlements = verifyResult['entitlements'] as Map<String, dynamic>?;

          if (context.mounted) {
            await showDialog(
              context: context,
              barrierDismissible: false,
              builder: (dialogCtx) => SubscriptionSuccessDialog(
                plan: plan,
                billingCycle: billingCycle,
                receiptId: receiptId,
                totalAmount: checkoutData.displayTotalAmount,
                invoice: invoice,
                entitlements: entitlements,
              ),
            );
          }

          if (!completer.isCompleted) completer.complete(true);
        },
      );
    } catch (e) {
      debugPrint('[Razorpay] Exception opening checkout: $e');
      if (context.mounted) {
        messenger.showSnackBar(
          SnackBar(
            backgroundColor: const Color(0xFFEF4444),
            content: Text('Payment gateway error: $e'),
          ),
        );
      }
      if (!completer.isCompleted) completer.complete(false);
    }
    return completer.future;
  }
  // createOrder → Razorpay → verify. Returns: paymentId or null
  static Future<String?> startCheckout({
    required BuildContext context,
    required int amountPaise,
    required String purpose,
    String? referenceId,
    String description = 'ENX Money Payment',
    String userContact = '',
    String userEmail = '',
    List<String> methods = const [],
    String methodsTitle = 'Payment options',
    VoidCallback? onSuccess,
  }) async {
    final messenger = ScaffoldMessenger.of(context);

    CheckoutOrder? order;
    try {
      order = await _paymentRepo.createOrder(
          amountPaise: amountPaise, purpose: purpose, referenceId: referenceId);
    } on AuthException catch (_) {
      _toast(context, messenger, 'Please sign in to continue.');
      return null;
    } on ApiException catch (e) {
      _toast(context, messenger, e.message);
      return null;
    }

    if (order == null || order.order_id.isEmpty || order.amountInPaise <= 0) {
      _toast(context, messenger, 'Could not initiate payment. Try again.');
      return null;
    }
    if (order.razorpayKey.isEmpty) {
      _toast(context, messenger, 'Payments are not configured on the server.');
      return null;
    }
    if (!context.mounted) return null;

    final completer = Completer<String?>();
    final options = <String, dynamic>{
      'key': order.razorpayKey,
      'amount': order.amountInPaise,
      'currency': order.currency,
      'name': 'ENX Money',
      'display_name': 'ENX Money',
      'description': description,
      'order_id': order.order_id,
      'prefill': {
        if (userContact.isNotEmpty) 'contact': userContact,
        if (userEmail.isNotEmpty) 'email': userEmail,
      },
      'theme': {'color': '#10B981'},
      'modal': {'confirm_close': true},
      'retry': {'enabled': false},
    };

    // if (isUpiIntentOnly) {
    //   options['method'] = 'upi';
    //   options['upi'] = {'flow': 'intent'};
    // } else {
    //   options['method'] = {'card': true, 'netbanking': true, 'wallet': true, 'upi': true};
    // }

    // Show only the chosen payment methods. An empty list shows everything.
    if (methods.isNotEmpty) {
      options['config'] = {
        'display': {
          'blocks': {
            'enx': {
              'name': methodsTitle,
              'instruments': [
                for (final method in methods) {'method': method},
              ],
            },
          },
          'sequence': ['block.enx'],
          'preferences': {'show_default_blocks': false},
        },
      };
    }

    final CheckoutOrder createdOrder = order;
    try {
      RazorpayCheckout.open(
        options: options,
        onError: (failure) {
          debugPrint('[Razorpay] Failed/Cancelled: ${failure.code} ${failure.message}');
          _toast(context, messenger, 'Transaction cancelled or failed. Please try again.');
          if (!completer.isCompleted) completer.complete(null);
        },
        onExternalWallet: (wallet) {
          if (!completer.isCompleted) completer.complete(null);
        },
        onSuccess: (resp) async {
          bool ok = false;

          // The payment went ahead so before giving up it is better to retry.
          for (var attempt = 1; attempt <= 3 && !ok; attempt++) {
            try {
              ok = await _paymentRepo.verify(
                order_id: createdOrder.order_id,
                paymentId: resp.paymentId ?? '',
                signature: resp.signature ?? '',
              );
              break;
            } on ApiException catch (e) {
              debugPrint('[Razorpay] verify attempt $attempt failed: ${e.message}');
              if (attempt < 3) await Future.delayed(Duration(seconds: attempt * 2));
            }
          }

          if (!ok) {
            _toast(context, messenger,
                'We could not confirm your payment yet. Do not pay again. Reference: ${resp.paymentId}');
            if (!completer.isCompleted) completer.complete(null);
            return;
          }

          onSuccess?.call();
          _toast(context, messenger, 'Payment successful.');
          if (!completer.isCompleted) completer.complete(resp.paymentId);
        },
      );
    } catch (e) {
      debugPrint('[Razorpay] open error: $e');
      _toast(context, messenger, 'Payment gateway error, try again.');
      if (!completer.isCompleted) completer.complete(null);
    }

    return completer.future;
  }

  static void _toast(BuildContext context, ScaffoldMessengerState m, String msg) {
    if (!context.mounted) return;
    m.showSnackBar(SnackBar(
      backgroundColor: const Color(0xFF1E293B),
      behavior: SnackBarBehavior.floating,
      content: Text(msg),
    ));
}}
