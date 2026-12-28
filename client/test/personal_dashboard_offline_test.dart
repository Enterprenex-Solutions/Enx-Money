import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:enx_money/features/finance_mode/presentation/screens/personal_dashboard_screen.dart';
import 'package:enx_money/core/localization/app_localizations.dart';

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();

  testWidgets('Personal dashboard blocks unverified financial metrics', (WidgetTester tester) async {
    // Set a large display size to avoid overflow during tests
    tester.view.physicalSize = const Size(1080, 2400);
    tester.view.devicePixelRatio = 1.0;
    addTearDown(tester.view.resetPhysicalSize);

    await tester.pumpWidget(
      const MaterialApp(
        localizationsDelegates: [
          AppLocalizations.delegate,
          DefaultMaterialLocalizations.delegate,
          DefaultWidgetsLocalizations.delegate,
        ],
        supportedLocales: [
          Locale('en', 'US'),
        ],
        home: PersonalDashboardScreen(),
      ),
    );

    await tester.pumpAndSettle();

    expect(find.text('Personal Financial Overview'), findsOneWidget);
    expect(find.text('Live Connection Interrupted'), findsOneWidget);
    expect(find.text('Retry Connection'), findsOneWidget);
    expect(find.text('FINANCE MODE: PERSONAL'), findsNothing);
    expect(find.text('65.8%'), findsNothing);
    expect(find.text('Quick Personal Actions'), findsNothing);
    expect(tester.takeException(), isNull);
  });
}
