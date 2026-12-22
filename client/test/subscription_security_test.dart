import 'package:flutter_test/flutter_test.dart';
import 'package:enx_money/features/subscription/models/subscription_model.dart';

void main() {
  test('Expired paid subscription is inactive', () {
    final sub = SubscriptionModel(
      userId: 'qa-user',
      planId: 'plan-business',
      status: 'ACTIVE',
      billingCycle: 'MONTHLY',
      currentPeriodEnd: DateTime.now().subtract(
        const Duration(days: 1),
      ),
    );

    expect(sub.isActive, isFalse);
  });

  test('Valid paid subscription remains active', () {
    final sub = SubscriptionModel(
      userId: 'qa-user',
      planId: 'plan-business',
      status: 'ACTIVE',
      billingCycle: 'MONTHLY',
      currentPeriodEnd: DateTime.now().add(
        const Duration(days: 30),
      ),
    );

    expect(sub.isActive, isTrue);
  });

  test('Free subscription remains active', () {
    expect(SubscriptionModel.free().isActive, isTrue);
  });

  test('Simulator response correctly recognized', () {
    final checkout = CheckoutData.fromJson({
      'order_id': 'order_sim_qa',
      'amount': 23482,
      '_simulated': true,
      'upi_intent_url': null,
      'payment_link': null,
    });

    expect(checkout.simulated, isTrue);
    expect(checkout.upiIntentUrl, isEmpty);
    expect(checkout.paymentLink, isEmpty);
  });

  test('MySQL zero auto-renew value means disabled', () {
    final sub = SubscriptionModel.fromJson({
      'plan_id': 'plan-business',
      'auto_renew': 0,
    });

    expect(sub.autoRenew, isFalse);
  });
}
