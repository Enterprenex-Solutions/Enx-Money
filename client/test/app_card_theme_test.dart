import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:enx_money/core/theme/app_theme.dart';
import 'package:enx_money/core/widgets/finance/app_card.dart';

void main() {
  testWidgets('AppCard respects light and dark themes', (tester) async {
    for (final dark in [false, true]) {
      await tester.pumpWidget(
        MaterialApp(
          theme: AppTheme.lightTheme,
          darkTheme: AppTheme.darkTheme,
          themeMode: dark ? ThemeMode.dark : ThemeMode.light,
          home: const Scaffold(
            body: AppCard(child: Text('QA Card')),
          ),
        ),
      );

      await tester.pumpAndSettle();

      final card = tester.widget<Container>(
        find.descendant(
          of: find.byType(AppCard),
          matching: find.byType(Container),
        ).first,
      );

      expect(
        (card.decoration as BoxDecoration).color,
        dark ? const Color(0xFF1E293B) : Colors.white,
      );

      expect(tester.takeException(), isNull);
    }
  });
}
