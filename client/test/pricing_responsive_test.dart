import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:intl/intl.dart';

import 'package:enx_money/features/subscription/data/subscription_repository.dart';
import 'package:enx_money/features/subscription/models/plan_model.dart';
import 'package:enx_money/features/subscription/models/subscription_model.dart';
import 'package:enx_money/features/subscription/presentation/screens/pricing_screen.dart';

class FakeSubscriptionRepository implements SubscriptionRepository {
  @override
  Future<List<PlanModel>> getPlans({bool forceRefresh = false}) async {
    return PlanModel.defaultPlans;
  }

  @override
  Future<SubscriptionModel> getCurrentSubscription({
    bool forceRefresh = false,
  }) async {
    final pro = PlanModel.defaultPlans.firstWhere((plan) => plan.name == 'PRO');

    return SubscriptionModel(
      userId: 'qa-user',
      planId: pro.id,
      status: 'ACTIVE',
      billingCycle: 'MONTHLY',
      plan: pro,
      currentPeriodEnd: DateTime.now().add(const Duration(days: 30)),
    );
  }

  @override
  dynamic noSuchMethod(Invocation invocation) => super.noSuchMethod(invocation);
}

void main() {
  for (final width in [320.0, 360.0, 412.0]) {
    for (final dark in [false, true]) {
      for (final yearly in [false, true]) {
        for (final scale in [1.0, 1.3]) {
          testWidgets(
            'Pricing width=$width dark=$dark yearly=$yearly scale=$scale',
            (tester) async {
              tester.view.devicePixelRatio = 1;
              tester.view.physicalSize = Size(width, 850);

              addTearDown(tester.view.resetPhysicalSize);
              addTearDown(tester.view.resetDevicePixelRatio);

              final pro = PlanModel.defaultPlans.firstWhere(
                (plan) => plan.name == 'PRO',
              );

              await tester.pumpWidget(
                MaterialApp(
                  theme: dark ? ThemeData.dark() : ThemeData.light(),
                  builder: (context, child) {
                    return MediaQuery(
                      data: MediaQuery.of(context)
                          .copyWith(textScaler: TextScaler.linear(scale)),
                      child: child!,
                    );
                  },
                  home: PricingScreen(repository: FakeSubscriptionRepository()),
                ),
              );

              await tester.pumpAndSettle();

              if (yearly) {
                final yearlyToggle = find.byWidgetPredicate(
                  (widget) =>
                      widget is Text &&
                      widget.data?.trim().toLowerCase() == 'yearly',
                );

                expect(yearlyToggle, findsOneWidget);
                await tester.tap(yearlyToggle);
                await tester.pumpAndSettle();
              }

              await tester.scrollUntilVisible(
                find.text(pro.displayName),
                180,
                scrollable: find.byType(Scrollable).first,
                maxScrolls: 40,
              );

              await tester.pumpAndSettle();

              final amount = yearly ? pro.priceYearly / 12 : pro.priceMonthly;

              final formatted = NumberFormat(
                '#,##0',
                'en_IN',
              ).format(amount.round());

              final price = find.text('₹$formatted');
              final popular = find.text('POPULAR');
              final current = find.text('CURRENT');

              expect(price, findsOneWidget);
              expect(popular, findsOneWidget);
              expect(current, findsOneWidget);

              expect(
                tester.getRect(price).overlaps(tester.getRect(popular)),
                isFalse,
              );

              expect(
                tester.getRect(price).overlaps(tester.getRect(current)),
                isFalse,
              );

              expect(tester.takeException(), isNull);
            },
          );
        }
      }
    }
  }
}
