import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:enx_money/core/theme/app_theme.dart';
import 'package:enx_money/core/utils/currency_formatter.dart';
import 'package:enx_money/features/finance_mode/presentation/screens/consolidated_dashboard_screen.dart';

void main() {
  testWidgets('Displays verified account balances', (tester) async {
    await tester.pumpWidget(
      MaterialApp(
        theme: AppTheme.darkTheme,
        home: ConsolidatedDashboardScreen(
          loadOverview: () async => {
            'businessNetWorth': 1000,
            'personalNetWorth': 500,
            'totalNetWorth': 1500,
            'currency': 'INR',
          },
        ),
      ),
    );

    await tester.pumpAndSettle();

    expect(find.text('Total Account Balance'), findsOneWidget);
    expect(find.text(CurrencyFormatter.format(1500)), findsOneWidget);
    expect(find.text('Financial data unavailable'), findsNothing);
    expect(tester.takeException(), isNull);
  });

  testWidgets('API failure does not display fake balances', (tester) async {
    await tester.pumpWidget(
      MaterialApp(
        theme: AppTheme.darkTheme,
        home: ConsolidatedDashboardScreen(
          loadOverview: () async => throw StateError('Offline'),
        ),
      ),
    );

    await tester.pumpAndSettle();

    expect(find.text('Financial data unavailable'), findsOneWidget);
    expect(find.text('Retry Connection'), findsOneWidget);
    expect(find.text('Total Account Balance'), findsNothing);
    expect(tester.takeException(), isNull);
  });
}
