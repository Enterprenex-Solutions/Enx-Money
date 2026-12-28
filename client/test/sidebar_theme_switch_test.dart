import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:shared_preferences/shared_preferences.dart';
import 'package:enx_money/core/theme/app_theme.dart';
import 'package:enx_money/core/theme/theme_controller.dart';
import 'package:enx_money/core/widgets/app_sidebar.dart';

void main() {
  testWidgets('Sidebar supports repeated light and dark theme switching',
      (tester) async {
    SharedPreferences.setMockInitialValues({});

    final controller = ThemeController();
    await controller.init();

    await tester.pumpWidget(
      ListenableBuilder(
        listenable: controller,
        builder: (context, child) => MaterialApp(
          theme: AppTheme.lightTheme,
          darkTheme: AppTheme.darkTheme,
          themeMode: controller.themeMode,
          home: Scaffold(
            appBar: AppBar(title: const Text('Dashboard')),
            drawer: const AppSidebar(),
          ),
        ),
      ),
    );

    await tester.pumpAndSettle();

    await tester.tap(find.byTooltip('Open navigation menu'));
    await tester.pumpAndSettle();

    for (var i = 0; i < 6; i++) {
      await tester.tap(find.byTooltip('Toggle Theme'));
      await tester.pumpAndSettle();

      expect(tester.takeException(), isNull);
      expect(
        controller.themeMode,
        i.isEven ? ThemeMode.dark : ThemeMode.light,
      );
    }
  });
}
