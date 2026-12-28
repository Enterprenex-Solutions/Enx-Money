import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:enx_money/features/finance_mode/data/finance_mode_repository.dart';
import 'package:enx_money/features/finance_mode/presentation/screens/fund_transfer_screen.dart';
import 'package:enx_money/core/widgets/inputs/fintech_text_field.dart';

void main() {
  for (final isDark in [true, false]) {
    testWidgets(
      'Unverified bank linking blocked in ${isDark ? "dark" : "light"} mode',
      (tester) async {
        tester.view.physicalSize = const Size(1080, 2400);
        tester.view.devicePixelRatio = 1.0;

        addTearDown(tester.view.resetPhysicalSize);
        addTearDown(tester.view.resetDevicePixelRatio);

        await tester.pumpWidget(
          MaterialApp(
            theme: ThemeData(
              brightness: isDark ? Brightness.dark : Brightness.light,
            ),
            home: const FundTransferScreen(initialAccounts: []),
          ),
        );

        await tester.pumpAndSettle();

        final state = tester.state<FundTransferScreenState>(
          find.byType(FundTransferScreen),
        );

        final originalCount = state.userAccounts.length;

        await tester.tap(
          find.byKey(const Key('source_account_selector')),
        );

        await tester.pumpAndSettle();

        await tester.enterText(
          find.widgetWithText(FintechTextField, 'Bank Name'),
          'QA Test Bank',
        );

        await tester.enterText(
          find.widgetWithText(FintechTextField, 'Account Number'),
          '123456789012',
        );

        await tester.enterText(
          find.widgetWithText(FintechTextField, 'IFSC Code'),
          'TEST0001234',
        );

        await tester.pumpAndSettle();

        await tester.tap(find.text('Save & Link Account'));

        await tester.pumpAndSettle();

        expect(
          find.text('Bank Security Verification'),
          findsNothing,
        );

        expect(
          find.byKey(const Key('setu_sandbox_banner')),
          findsNothing,
        );

        expect(state.userAccounts.length, originalCount);
      },
    );
  }

  test('Unconfigured provider cannot send bank OTP', () async {
    await expectLater(
      FinanceModeRepository().sendBankOtp(
        bankName: 'QA Test Bank',
        accountNumber: '123456789012',
        ifsc: 'TEST0001234',
      ),
      throwsStateError,
    );
  });

  test('Dummy OTP cannot create a linked bank account', () async {
    await expectLater(
      FinanceModeRepository().verifyBankOtp(
        transactionId: 'qa-test',
        otp: '123456',
        bankName: 'QA Test Bank',
        accountNumber: '123456789012',
        ifsc: 'TEST0001234',
        isSandbox: true,
      ),
      throwsStateError,
    );
  });

  test('Unverified Setu consent cannot complete', () async {
    await expectLater(
      FinanceModeRepository().initiateSetuAaConsent(),
      throwsStateError,
    );

    expect(
      await FinanceModeRepository().completeSetuAaConsent(
        consentId: 'qa-unverified',
      ),
      isFalse,
    );
  });

  test('Phone masking remains correct', () {
    expect(
      FundTransferScreenState.formatMaskedPhone('+919876543210'),
      '+91 98****3210',
    );
    expect(
      FundTransferScreenState.formatMaskedPhone('9123456789'),
      '+91 91****6789',
    );
  });
}
