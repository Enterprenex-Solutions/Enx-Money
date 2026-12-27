import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:enx_money/features/suppliers/presentation/screens/add_supplier_screen.dart';

void main() {
  testWidgets('AddSupplierScreen input text color is dark and clearly visible', (WidgetTester tester) async {
    await tester.pumpWidget(
      const MaterialApp(
        home: AddSupplierScreen(),
      ),
    );
    await tester.pumpAndSettle();

    // Verify all TextFields rendered inside TextFormFields have dark text color Color(0xFF0F172A)
    final textFieldFinder = find.byType(TextField);
    expect(textFieldFinder, findsNWidgets(9));

    for (final element in textFieldFinder.evaluate()) {
      final widget = element.widget as TextField;
      expect(widget.style?.color, equals(const Color(0xFF0F172A)));
    }

    // Type the test values requested by the user:
    // ABC Traders
    // 9876543210
    // ABC Enterprises
    // 25000
    // Tirupati

    // 1. Supplier / Vendor Name
    final nameField = find.widgetWithText(TextFormField, 'SUPPLIER / VENDOR NAME *');
    await tester.enterText(nameField, 'ABC Traders');

    // 2. Contact Phone Number
    final phoneField = find.widgetWithText(TextFormField, 'MOBILE NUMBER *');
    await tester.enterText(phoneField, '9876543210');

    // 3. Company / Firm
    final companyField = find.widgetWithText(TextFormField, 'COMPANY / FIRM NAME');
    await tester.enterText(companyField, 'ABC Enterprises');

    // Verify entered supplier details before scrolling.
    expect(find.text('ABC Traders'), findsOneWidget);
    expect(find.text('9876543210'), findsOneWidget);
    expect(find.text('ABC Enterprises'), findsOneWidget);

    final addressField =
        find.widgetWithText(TextFormField, 'MANDAL / CITY / TOWN');

    await tester.scrollUntilVisible(
      addressField,
      200,
      scrollable: find.byType(Scrollable).first,
    );

    await tester.enterText(addressField, 'Tirupati');
    expect(find.text('Tirupati'), findsOneWidget);

    final balanceField =
        find.widgetWithText(TextFormField, 'AMOUNT TO PAY (₹)');

    await tester.scrollUntilVisible(
      balanceField,
      200,
      scrollable: find.byType(Scrollable).first,
    );

    await tester.enterText(balanceField, '25000');
    await tester.pumpAndSettle();

    expect(find.text('25000'), findsOneWidget);

    final balanceInput = tester.widget<TextField>(
      find.descendant(
        of: balanceField,
        matching: find.byType(TextField),
      ),
    );

    expect(balanceInput.style?.color, const Color(0xFFEF4444));
    expect(tester.takeException(), isNull);
  });
}
