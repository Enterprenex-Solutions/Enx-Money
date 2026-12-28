import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:enx_money/core/theme/app_theme.dart';
import 'package:enx_money/core/widgets/inputs/fintech_text_field.dart';

void main() {
  testWidgets('Input text remains readable in both themes',
      (tester) async {
    final controller = TextEditingController();

    for (final dark in [false, true]) {
      await tester.pumpWidget(
        MaterialApp(
          theme: AppTheme.lightTheme,
          darkTheme: AppTheme.darkTheme,
          themeMode: dark ? ThemeMode.dark : ThemeMode.light,
          home: Scaffold(
            body: FintechTextField(
              controller: controller,
              label: 'Customer Name',
            ),
          ),
        ),
      );

      await tester.pumpAndSettle();
      await tester.enterText(find.byType(TextField), 'QA Customer');

      final field = tester.widget<TextField>(
        find.byType(TextField),
      );

      expect(
        field.style?.color,
        dark ? Colors.white : const Color(0xFF0F172A),
      );

      expect(field.decoration?.filled, isFalse);
      expect(controller.text, 'QA Customer');
      expect(tester.takeException(), isNull);
    }

    await tester.pumpWidget(const SizedBox.shrink());
    controller.dispose();
  });

  test('Dark theme uses dark input background', () {
    expect(
      AppTheme.darkTheme.inputDecorationTheme.fillColor,
      const Color(0xFF1E293B),
    );
  });
}
