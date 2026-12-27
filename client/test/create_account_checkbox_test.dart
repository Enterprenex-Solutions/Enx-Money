import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:enx_money/features/auth/presentation/screens/create_account_screen.dart';

void main() {
  group('Create Account Screen Terms Checkbox & Validation Flow', () {
    testWidgets('Email verification requires consent and valid email', (tester) async {
      tester.view.physicalSize = const Size(1080, 2400);
      tester.view.devicePixelRatio = 2.5;
      addTearDown(tester.view.resetPhysicalSize);

      await tester.pumpWidget(
        MaterialApp(
          theme: ThemeData(
            useMaterial3: false,
            splashFactory: NoSplash.splashFactory,
          ),
          home: const CreateAccountScreen(),
        ),
      );
      await tester.pumpAndSettle();

      final checkboxTapFinder =
          find.byKey(const Key('terms_checkbox_tap'));

      final checkbox =
          find.byKey(const Key('terms_checkbox'));

      final verifyBtnFinder =
          find.widgetWithText(TextButton, 'Verify').first;

      expect(
        find.descendant(
          of: checkbox,
          matching: find.byIcon(Icons.check_rounded),
        ),
        findsNothing,
      );

      await tester.ensureVisible(verifyBtnFinder);
      await tester.tap(verifyBtnFinder);
      await tester.pumpAndSettle();

      expect(
        find.textContaining('Please agree to the Terms'),
        findsOneWidget,
      );

      await tester.ensureVisible(checkboxTapFinder);
      await tester.tap(checkboxTapFinder);
      await tester.pumpAndSettle();

      expect(
        find.descendant(
          of: checkbox,
          matching: find.byIcon(Icons.check_rounded),
        ),
        findsOneWidget,
      );

      await tester.ensureVisible(verifyBtnFinder);
      await tester.tap(verifyBtnFinder);
      await tester.pumpAndSettle();

      // Empty email remains blocked without contacting the API.
      expect(
        find.text('Please enter a valid email address first'),
        findsOneWidget,
      );

      await tester.ensureVisible(checkboxTapFinder);
      await tester.tap(checkboxTapFinder);
      await tester.pumpAndSettle();

      expect(
        find.descendant(
          of: checkbox,
          matching: find.byIcon(Icons.check_rounded),
        ),
        findsNothing,
      );
    });

    testWidgets('3. Tap Terms & Conditions opens modal; 4. Tap Privacy Policy opens modal', (tester) async {
      tester.view.physicalSize = const Size(1080, 2400);
      tester.view.devicePixelRatio = 2.5;
      addTearDown(tester.view.resetPhysicalSize);

      await tester.pumpWidget(
        MaterialApp(
          theme: ThemeData(
            useMaterial3: false,
            splashFactory: NoSplash.splashFactory,
          ),
          home: const CreateAccountScreen(),
        ),
      );
      await tester.pumpAndSettle();

      // Tap Terms & Conditions link
      final termsLink = find.text('Terms & Conditions');
      await tester.ensureVisible(termsLink);
      await tester.pumpAndSettle();
      await tester.tap(termsLink);
      await tester.pumpAndSettle();

      // Dialog with terms content appears
      expect(find.byType(AlertDialog), findsOneWidget);
      expect(find.text('Terms & Conditions'), findsAtLeastNWidgets(1));

      // Dismiss dialog
      Navigator.of(tester.element(find.byType(AlertDialog))).pop();
      await tester.pumpAndSettle();

      // Tap Privacy Policy link
      final privacyLink = find.text('Privacy Policy');
      await tester.ensureVisible(privacyLink);
      await tester.pumpAndSettle();
      await tester.tap(privacyLink);
      await tester.pumpAndSettle();

      // Dialog with privacy policy content appears
      expect(find.byType(AlertDialog), findsOneWidget);
      expect(find.text('Privacy Policy'), findsAtLeastNWidgets(1));

      // Dismiss dialog
      Navigator.of(tester.element(find.byType(AlertDialog))).pop();
      await tester.pumpAndSettle();
    });

    testWidgets('5. Responsive test across multiple screen sizes (320px, 360px, 390px, 412px) in light & dark themes', (tester) async {
      final widths = [320.0, 360.0, 390.0, 412.0];

      for (final isDark in [false, true]) {
        for (final width in widths) {
          tester.view.physicalSize = Size(width * 2.5, 900 * 2.5);
          tester.view.devicePixelRatio = 2.5;

          await tester.pumpWidget(
            MaterialApp(
              theme: ThemeData(
                brightness: isDark ? Brightness.dark : Brightness.light,
                useMaterial3: false,
                splashFactory: NoSplash.splashFactory,
              ),
              home: const CreateAccountScreen(),
            ),
          );
          await tester.pumpAndSettle();

          expect(tester.takeException(), isNull);
          expect(find.byKey(const Key('terms_checkbox')), findsOneWidget);
          expect(find.text('Create Account'), findsNWidgets(2));
        }
      }
    });
  });
}
