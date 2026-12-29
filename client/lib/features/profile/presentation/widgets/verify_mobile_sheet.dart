import 'package:flutter/material.dart';
import '../../../../core/widgets/buttons/primary_button.dart';
import '../../../../core/widgets/inputs/fintech_text_field.dart';
import '../../../auth/data/auth_repository.dart';

/// Lets a signed-in user verify their own mobile number.
/// Returns true once the number is verified.
Future<bool> showVerifyMobileSheet(BuildContext context, String mobile) async {
  final verified = await showModalBottomSheet<bool>(
    context: context,
    isScrollControlled: true,
    builder: (_) => _VerifyMobileSheet(mobile: mobile),
  );
  return verified == true;
}

class _VerifyMobileSheet extends StatefulWidget {
  final String mobile;
  const _VerifyMobileSheet({required this.mobile});

  @override
  State<_VerifyMobileSheet> createState() => _VerifyMobileSheetState();
}

class _VerifyMobileSheetState extends State<_VerifyMobileSheet> {
  final _authRepo = AuthRepository();
  final _otpController = TextEditingController();
  bool _codeSent = false;
  bool _isLoading = false;
  String? _error;

  @override
  void dispose() {
    _otpController.dispose();
    super.dispose();
  }

  Future<void> _run(Future<void> Function() action, VoidCallback onDone) async {
    if (_isLoading) return;
    setState(() {
      _isLoading = true;
      _error = null;
    });
    try {
      await action();
      if (!mounted) return;
      setState(() => _isLoading = false);
      onDone();
    } catch (e) {
      if (!mounted) return;
      setState(() {
        _isLoading = false;
        _error = e.toString().replaceAll('ApiException: ', '').replaceAll('Exception: ', '');
      });
    }
  }

  void _sendCode() => _run(
        _authRepo.sendMobileVerificationCode,
        () => setState(() => _codeSent = true),
      );

  void _verify() {
    final code = _otpController.text.trim();
    if (code.length != 6) {
      setState(() => _error = 'Please enter the 6-digit code');
      return;
    }
    _run(
      () => _authRepo.confirmMobileVerification(code),
      () => Navigator.pop(context, true),
    );
  }

  @override
  Widget build(BuildContext context) {
    return Padding(
      padding: EdgeInsets.fromLTRB(24, 24, 24, 24 + MediaQuery.of(context).viewInsets.bottom),
      child: Column(
        mainAxisSize: MainAxisSize.min,
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Text('Verify mobile number', style: Theme.of(context).textTheme.titleLarge),
          const SizedBox(height: 8),
          Text(_codeSent
              ? 'Enter the 6-digit code sent to ${widget.mobile}'
              : 'We will send a 6-digit code to ${widget.mobile}'),
          const SizedBox(height: 16),
          if (_codeSent)
            FintechTextField(
              controller: _otpController,
              label: '6-DIGIT CODE',
              hintText: 'Enter 6-digit code',
              keyboardType: TextInputType.number,
              maxLength: 6,
              errorText: _error,
            )
          else if (_error != null)
            Text(_error!, style: TextStyle(color: Theme.of(context).colorScheme.error)),
          const SizedBox(height: 16),
          PrimaryButton(
            text: _codeSent ? 'Verify' : 'Send code',
            isLoading: _isLoading,
            onPressed: _codeSent ? _verify : _sendCode,
          ),
          if (_codeSent)
            Center(
              child: TextButton(
                onPressed: _isLoading ? null : _sendCode,
                child: const Text('Resend code'),
              ),
            ),
        ],
      ),
    );
  }
}