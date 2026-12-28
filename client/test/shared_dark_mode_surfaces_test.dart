import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:enx_money/core/theme/app_theme.dart';
import 'package:enx_money/core/widgets/cards/fintech_card.dart';
import 'package:enx_money/core/widgets/app_bars/fintech_app_bar.dart';

void main() {
  testWidgets('Shared cards and app bars respect both themes',
      (tester) async {
    for (final dark in [false, true]) {
      await tester.pumpWidget(
        MaterialApp(
          theme: AppTheme.lightTheme,
          darkTheme: AppTheme.darkTheme,
          themeMode: dark ? ThemeMode.dark : ThemeMode.light,
          home: const Scaffold(
            appBar: FintechAppBar(title: 'Profile'),
            body: FintechCard(child: Text('QA Customer')),
          ),
        ),
      );

      await tester.pumpAndSettle();

      final card = tester.widget<Container>(
        find.descendant(
          of: find.byType(FintechCard),
          matching: find.byType(Container),
        ).first,
      );

      expect(
        (card.decoration as BoxDecoration).color,
        dark ? const Color(0xFF1E293B) : Colors.white,
      );

      final bar = tester.widget<Container>(
        find.descendant(
          of: find.byType(FintechAppBar),
          matching: find.byType(Container),
        ).first,
      );

      expect(
        bar.color,
        dark ? const Color(0xFF0F172A) : const Color(0xFFF8FAFC),
      );

      expect(tester.takeException(), isNull);
    }
  });
}
