import 'package:flutter/material.dart';

import '../../data/bbps_repository.dart';

class BbpsScreen extends StatefulWidget {
  const BbpsScreen({super.key});

  @override
  State<BbpsScreen> createState() => _BbpsScreenState();
}

class _BbpsScreenState extends State<BbpsScreen> {
  final _repository = BbpsRepository();
  final _reference = TextEditingController();

  bool _gas = false;
  bool _busy = false;
  bool _attempted = false;

  String? _provider;
  String? _planId;
  String? _error;

  List<Map<String, dynamic>> _providers = [];
  List<Map<String, dynamic>> _plans = [];
  List<Map<String, dynamic>> _history = [];

  Map<String, dynamic>? _quote;
  Map<String, dynamic>? _latest;

  bool get _locked => _busy || _quote != null;

  @override
  void initState() {
    super.initState();
    _run(_load);
  }

  @override
  void dispose() {
    _reference.dispose();
    super.dispose();
  }

  Future<void> _run(Future<void> Function() action) async {
    if (_busy || !mounted) return;

    setState(() {
      _busy = true;
      _error = null;
    });

    try {
      await action();
    } catch (_) {
      if (mounted) {
        setState(() {
          _error =
              'Request could not be completed. Check the '
              'QA backend and try again. Check history before '
              'starting another payment.';
        });
      }
    } finally {
      if (mounted) {
        setState(() => _busy = false);
      }
    }
  }

  Future<void> _load() async {
    final providers = _gas
        ? await _repository.getGasProviders()
        : await _repository.getOperators();

    if (!mounted) return;

    setState(() => _providers = providers);

    await _refreshHistory();
  }

  Future<void> _refreshHistory() async {
    final history = await _repository.getTransactions();

    if (!mounted) return;

    setState(() => _history = history);
  }

  Future<void> _changeMode(bool gas) async {
    if (_locked) return;

    setState(() {
      _gas = gas;
      _provider = null;
      _planId = null;
      _providers = [];
      _plans = [];
      _latest = null;
      _reference.clear();
    });

    await _run(_load);
  }

  Future<void> _chooseProvider(String? provider) async {
    if (_locked || provider == null) return;

    setState(() {
      _provider = provider;
      _planId = null;
      _plans = [];
    });

    if (!_gas) {
      await _run(() async {
        final plans = await _repository.getPlans(provider);

        if (mounted) {
          setState(() => _plans = plans);
        }
      });
    }
  }

  Future<void> _prepareQuote() async {
    if (_locked) return;

    final reference = _reference.text.trim();

    final isValid = _gas
        ? RegExp(r'^DEMO00[123]$').hasMatch(reference)
        : RegExp(r'^900000000[123]$').hasMatch(reference);

    if (!isValid || _provider == null || (!_gas && _planId == null)) {
      setState(() {
        _error =
            'Select a provider, choose a plan if required, '
            'and enter a valid demo reference.';
      });

      return;
    }

    await _run(() async {
      final quote = _gas
          ? await _repository.fetchGasBill(
              providerId: _provider!,
              consumerNumber: reference,
            )
          : await _repository.createRechargeQuote(
              operator: _provider!,
              mobileNumber: reference,
              planId: _planId!,
            );

      if (!mounted) return;

      setState(() {
        _quote = quote;
        _attempted = false;
        _latest = null;
      });
    });
  }

  Future<void> _pay() async {
    final quote = _quote;

    if (_busy || quote == null) return;

    setState(() => _attempted = true);

    await _run(() async {
      final transaction = await _repository.simulatePayment(
        quote['id'].toString(),
      );

      if (!mounted) return;

      setState(() {
        _latest = transaction;
        _quote = null;
        _attempted = false;
      });

      await _refreshHistory();
    });
  }

  String _money(dynamic paise) {
    if (paise is! num) return 'Unavailable';
    return '₹${(paise / 100).toStringAsFixed(2)}';
  }

  Future<void> _transactionAction(
    Map<String, dynamic> transaction,
    String action,
  ) async {
    await _run(() async {
      final id = transaction['id'].toString();

      if (action == 'receipt') {
        final receipt = await _repository.getReceipt(id);

        if (!mounted) return;

        await showDialog<void>(
          context: context,
          builder: (dialogContext) => AlertDialog(
            title: const Text('TEST RECEIPT'),
            content: SingleChildScrollView(
              child: Text(
                '${receipt['notice']}\n\n'
                'Receipt: ${receipt['receiptNumber']}\n'
                'Provider: ${receipt['providerId']}\n'
                'Reference: ${receipt['maskedReference']}\n'
                'Amount: ${_money(receipt['amountPaise'])}\n'
                'Status: ${receipt['status']}',
              ),
            ),
            actions: [
              TextButton(
                onPressed: () => Navigator.pop(dialogContext),
                child: const Text('Close'),
              ),
            ],
          ),
        );

        return;
      }

      if (action == 'refund') {
        await _repository.refund(id);
      } else {
        await _repository.reconcile(id);
      }

      if (mounted) {
        setState(() => _latest = null);
      }

      await _refreshHistory();
    });
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      appBar: AppBar(
        title: const Text('Recharge & Bills'),
        actions: [
          IconButton(
            tooltip: 'Reload',
            onPressed: _busy ? null : () => _run(_load),
            icon: const Icon(Icons.refresh),
          ),
        ],
      ),
      body: ListView(
        padding: const EdgeInsets.all(16),
        children: [
          Card(
            color: Theme.of(context).colorScheme.secondaryContainer,
            child: const Padding(
              padding: EdgeInsets.all(16),
              child: Text(
                'QA SIMULATOR — No real money is collected. '
                'Use demo numbers only.',
                style: TextStyle(fontWeight: FontWeight.bold),
              ),
            ),
          ),
          const SizedBox(height: 12),
          Wrap(
            spacing: 8,
            children: [
              ChoiceChip(
                label: const Text('Mobile Recharge'),
                selected: !_gas,
                onSelected: _locked ? null : (_) => _changeMode(false),
              ),
              ChoiceChip(
                label: const Text('Gas Bill'),
                selected: _gas,
                onSelected: _locked ? null : (_) => _changeMode(true),
              ),
            ],
          ),
          const SizedBox(height: 20),
          TextField(
            controller: _reference,
            enabled: !_locked,
            keyboardType: _gas ? TextInputType.text : TextInputType.phone,
            decoration: InputDecoration(
              labelText: _gas ? 'Demo consumer number' : 'Demo mobile number',
              helperText: _gas
                  ? 'DEMO001, DEMO002 or DEMO003'
                  : '9000000001, 9000000002 or 9000000003',
              border: const OutlineInputBorder(),
            ),
          ),
          const SizedBox(height: 16),
          DropdownButton<String>(
            isExpanded: true,
            value: _provider,
            hint: Text(_gas ? 'Select gas provider' : 'Select operator'),
            items: _providers.map((provider) {
              return DropdownMenuItem<String>(
                value: provider['id'].toString(),
                child: Text(provider['name'].toString()),
              );
            }).toList(),
            onChanged: _locked ? null : _chooseProvider,
          ),
          if (!_gas && _plans.isNotEmpty)
            DropdownButton<String>(
              isExpanded: true,
              value: _planId,
              hint: const Text('Choose a demo plan'),
              items: _plans.map((plan) {
                return DropdownMenuItem<String>(
                  value: plan['id'].toString(),
                  child: Text(
                    '${plan['name']} — ${_money(plan['amountPaise'])}',
                  ),
                );
              }).toList(),
              onChanged: _locked
                  ? null
                  : (value) => setState(() => _planId = value),
            ),
          const SizedBox(height: 16),
          if (_quote == null)
            FilledButton(
              onPressed: _busy ? null : _prepareQuote,
              child: Text(_gas ? 'Fetch Demo Bill' : 'Review Recharge'),
            ),
          if (_quote != null) ...[
            Text(
              'Test amount: ${_money(_quote!['amountPaise'])}',
              style: Theme.of(context).textTheme.titleLarge,
            ),
            FilledButton(
              onPressed: _busy ? null : _pay,
              child: Text(_attempted ? 'Retry Same Quote' : 'Simulate Payment'),
            ),
            if (!_attempted)
              TextButton(
                onPressed: _busy ? null : () => setState(() => _quote = null),
                child: const Text('Cancel Quote'),
              ),
          ],
          if (_busy) const LinearProgressIndicator(),
          if (_error != null)
            Padding(
              padding: const EdgeInsets.symmetric(vertical: 12),
              child: Text(
                _error!,
                style: TextStyle(color: Theme.of(context).colorScheme.error),
              ),
            ),
          if (_latest != null)
            Card(
              child: ListTile(
                title: Text('Simulated: ${_latest!['status']}'),
                subtitle: Text(_money(_latest!['amountPaise'])),
              ),
            ),
          const Divider(height: 36),
          Row(
            children: [
              const Expanded(
                child: Text(
                  'Test Transaction History',
                  style: TextStyle(fontSize: 18, fontWeight: FontWeight.bold),
                ),
              ),
              IconButton(
                onPressed: _busy ? null : () => _run(_refreshHistory),
                icon: const Icon(Icons.refresh),
              ),
            ],
          ),
          if (_history.isEmpty) const Text('No test transactions recorded'),
          for (final tx in _history)
            Card(
              child: Padding(
                padding: const EdgeInsets.all(12),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(
                      '${tx['providerId']} • ${_money(tx['amountPaise'])}',
                      style: const TextStyle(fontWeight: FontWeight.bold),
                    ),
                    Text('${tx['maskedReference']} • ${tx['status']}'),
                    Wrap(
                      spacing: 8,
                      children: [
                        if (tx['status'] == 'PENDING')
                          TextButton(
                            onPressed: _busy
                                ? null
                                : () => _transactionAction(tx, 'reconcile'),
                            child: const Text('Reconcile Test Payment'),
                          ),
                        if (tx['status'] == 'SUCCESS')
                          TextButton(
                            onPressed: _busy
                                ? null
                                : () => _transactionAction(tx, 'refund'),
                            child: const Text('Simulate Refund'),
                          ),
                        if (tx['status'] == 'SUCCESS' ||
                            tx['status'] == 'REFUNDED')
                          TextButton(
                            onPressed: _busy
                                ? null
                                : () => _transactionAction(tx, 'receipt'),
                            child: const Text('Test Receipt'),
                          ),
                      ],
                    ),
                  ],
                ),
              ),
            ),
        ],
      ),
    );
  }
}
