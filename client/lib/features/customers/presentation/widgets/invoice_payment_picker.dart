import 'package:flutter/material.dart';

import '../../../invoices/data/invoices_repository.dart';

final Set<String> _activePickers = {};

Future<String?> selectInvoiceForPayment(
  BuildContext context, {
  required String customerId,
  required double amount,
}) async {
  if (!_activePickers.add(customerId)) return null;

  try {
    final invoices = await InvoicesRepository().getInvoices();

    if (!context.mounted) return null;

    final outstanding = invoices.where((invoice) {
      return invoice.customerId == customerId &&
          invoice.balanceDue > 0 &&
          invoice.invoiceNumber.isNotEmpty;
    }).toList();

    return await showDialog<String>(
      context: context,
      builder: (dialogContext) {
        return AlertDialog(
          title: const Text('Allocate Payment'),
          content: SizedBox(
            width: double.maxFinite,
            child: SingleChildScrollView(
              child: Column(
                mainAxisSize: MainAxisSize.min,
                children: [
                  ListTile(
                    leading: const Icon(Icons.account_balance_wallet_outlined),
                    title: const Text('General customer payment'),
                    subtitle: const Text('Do not allocate to a specific invoice'),
                    onTap: () => Navigator.pop(dialogContext, ''),
                  ),
                  const Divider(),
                  if (outstanding.isEmpty)
                    const Padding(
                      padding: EdgeInsets.all(12),
                      child: Text('No outstanding invoices'),
                    ),
                  for (final invoice in outstanding)
                    ListTile(
                      enabled: amount <= invoice.balanceDue,
                      leading: const Icon(Icons.receipt_long_outlined),
                      title: Text(invoice.invoiceNumber),
                      subtitle: Text(
                        'Due: Rs. ${invoice.balanceDue.toStringAsFixed(2)}',
                      ),
                      onTap: amount <= invoice.balanceDue
                          ? () => Navigator.pop(
                                dialogContext,
                                invoice.invoiceNumber,
                              )
                          : null,
                    ),
                ],
              ),
            ),
          ),
          actions: [
            TextButton(
              onPressed: () => Navigator.pop(dialogContext),
              child: const Text('Cancel'),
            ),
          ],
        );
      },
    );
  } catch (_) {
    if (context.mounted) {
      ScaffoldMessenger.of(context).showSnackBar(
        const SnackBar(
          content: Text('Unable to retrieve invoices. Please try again.'),
        ),
      );
    }
    return null;
  } finally {
    _activePickers.remove(customerId);
  }
}
