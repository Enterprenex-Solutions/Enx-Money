import 'package:flutter_test/flutter_test.dart';
import 'package:enx_money/features/subscription/models/plan_model.dart';
import 'package:enx_money/features/subscription/models/invoice_model.dart';
import 'package:enx_money/features/subscription/models/subscription_model.dart';
import 'package:enx_money/features/subscription/models/subscription_json.dart';

void main() {
  test('MySQL DECIMAL plan prices parse correctly', () {
    final plan = PlanModel.fromJson({
      'id': 'plan-basic',
      'name': 'BASIC',
      'price_monthly': '199.00',
      'price_yearly': '1999.00',
      'is_active': 1,
    });

    expect(plan.priceMonthly, 199.00);
    expect(plan.priceYearly, 1999.00);
    expect(plan.isActive, isTrue);
  });

  test('MySQL invoice decimal strings parse correctly', () {
    final invoice = SubscriptionInvoice.fromJson({
      'invoice_number': 'ENXI-QA',
      'subtotal': '199.00',
      'discount': '0.00',
      'tax_rate': '18.00',
      'tax_amount': '35.82',
      'total': '234.82',
      'status': 'PAID',
    });

    expect(invoice.subtotal, 199.00);
    expect(invoice.taxAmount, 35.82);
    expect(invoice.total, 234.82);
    expect(invoice.status, 'PAID');
  });

  test('Active paid subscription parses nested MySQL plan', () {
    final subscription = SubscriptionModel.fromJson({
      'plan_id': 'plan-basic',
      'status': 'ACTIVE',
      'current_period_end': DateTime.now()
          .add(const Duration(days: 30))
          .toIso8601String(),
      'auto_renew': 0,
      'plan': {
        'id': 'plan-basic',
        'name': 'BASIC',
        'price_monthly': '199.00',
        'price_yearly': '1999.00',
      },
    });

    expect(subscription.isActive, isTrue);
    expect(subscription.isFree, isFalse);
    expect(subscription.autoRenew, isFalse);
    expect(subscription.plan!.priceMonthly, 199.00);
  });

  test('Transaction history amounts support both JSON types', () {
    expect(subscriptionDecimal('234.82'), 234.82);
    expect(subscriptionDecimal(234.82), 234.82);
  });

  test('Invalid financial values are rejected', () {
    expect(() => subscriptionDecimal('invalid'),
        throwsFormatException);
    expect(() => subscriptionDecimal('NaN'),
        throwsFormatException);
  });

  test('Checkout supports numeric string amounts', () {
    final checkout = CheckoutData.fromJson({
      'amount': '23482',
      'original_amount': '199.00',
      'gst_amount': '35.82',
      'total_amount': '234.82',
      '_simulated': true,
    });

    expect(checkout.amountInPaise, 23482);
    expect(checkout.displayTotalAmount, 234.82);
    expect(checkout.simulated, isTrue);
  });
}
