import 'package:flutter/material.dart';
import 'package:url_launcher/url_launcher.dart';

import '../../../../core/constants/app_colors.dart';
import '../../../payment/checkout/rzp_checkout.dart';
import '../../../payment/checkout/rzp_models.dart';
import '../../data/bbps_repository.dart';

class BbpsScreen extends StatefulWidget {
  const BbpsScreen({super.key});

  @override
  State<BbpsScreen> createState() => _BbpsScreenState();
}

class _BbpsScreenState extends State<BbpsScreen> {
  final _repository = BbpsRepository();
  final _mobileCtrl = TextEditingController();
  final Map<String, TextEditingController> _paramCtrls = {};

  static const _categories = <Map<String, dynamic>>[
    {'id': 'MOBILE_RECHARGE', 'name': 'Mobile Recharge', 'icon': Icons.smartphone_rounded},
    {'id': 'ELECTRICITY', 'name': 'Electricity Bill', 'icon': Icons.bolt_rounded},
    {'id': 'LPG_GAS', 'name': 'LPG Gas Booking', 'icon': Icons.local_fire_department_rounded},
    {'id': 'PIPED_GAS', 'name': 'Piped Gas Bill', 'icon': Icons.speed_rounded},
    {'id': 'WATER', 'name': 'Water Bill', 'icon': Icons.water_drop_rounded},
    {'id': 'DTH', 'name': 'DTH Recharge', 'icon': Icons.tv_rounded},
    {'id': 'BROADBAND', 'name': 'Broadband', 'icon': Icons.wifi_rounded},
    {'id': 'LANDLINE', 'name': 'Landline', 'icon': Icons.phone_rounded},
    {'id': 'FASTAG', 'name': 'FASTag Recharge', 'icon': Icons.directions_car_rounded},
    {'id': 'INSURANCE', 'name': 'Insurance', 'icon': Icons.verified_user_rounded},
    {'id': 'OTHER_BBPS', 'name': 'Other BBPS', 'icon': Icons.grid_view_rounded},
  ];

  static const _planTabs = ['Popular', 'Unlimited', 'Data', 'Validity', 'Special Plans'];

  String _selectedCategory = 'MOBILE_RECHARGE';
  String _rechargeType = 'PREPAID';
  String _planTab = 'Popular';
  String _selectedState = 'ALL';
  String _selectedUpiApp = 'UPI_GPAY';

  String? _selectedOperator;
  String? _selectedPlanId;
  String? _error;

  bool _busy = false;
  bool _showHistory = false;

  List<String> _states = [];
  List<Map<String, dynamic>> _operators = [];
  List<Map<String, dynamic>> _plans = [];
  List<Map<String, dynamic>> _history = [];
  Map<String, dynamic>? _fetchedBill;

  @override
  void initState() {
    super.initState();
    _loadCategoryData();
    _loadHistory();
  }

  @override
  void dispose() {
    _mobileCtrl.dispose();
    for (final c in _paramCtrls.values) {
      c.dispose();
    }
    super.dispose();
  }

  TextEditingController _ctrlFor(String key) {
    return _paramCtrls.putIfAbsent(key, () => TextEditingController());
  }

  Future<void> _loadCategoryData() async {
    setState(() {
      _busy = true;
      _error = null;
      _fetchedBill = null;
    });
    try {
      final res = await _repository.getOperators(category: _selectedCategory, state: _selectedState);
      final ops = (res['operators'] as List? ?? []).map((e) => Map<String, dynamic>.from(e as Map)).toList();
      final sts = (res['states'] as List? ?? []).map((e) => e.toString()).toList();
      if (!mounted) return;
      setState(() {
        _states = sts;
        _operators = ops;
        _selectedOperator = ops.isNotEmpty ? ops.first['id'].toString() : null;
      });
      if (_selectedCategory == 'MOBILE_RECHARGE' && _selectedOperator != null) {
        await _loadPlans();
      }
    } catch (e) {
      if (mounted) setState(() => _error = e.toString().replaceFirst('Exception: ', ''));
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  Future<void> _loadPlans() async {
    if (_selectedOperator == null) return;
    try {
      final res = await _repository.getRechargePlans(
        operator: _selectedOperator!,
        rechargeType: _rechargeType,
        planCategory: _rechargeType == 'PREPAID' ? _planTab : null,
      );
      final list = (res['plans'] as List? ?? []).map((e) => Map<String, dynamic>.from(e as Map)).toList();
      if (!mounted) return;
      setState(() {
        _plans = list;
        _selectedPlanId = list.isNotEmpty ? list.first['id'].toString() : null;
      });
    } catch (e) {
      if (mounted) setState(() => _error = e.toString().replaceFirst('Exception: ', ''));
    }
  }

  Future<void> _loadHistory() async {
    try {
      final list = await _repository.getTransactions();
      if (mounted) setState(() => _history = list);
    } catch (_) {}
  }

  Future<void> _onMobileChanged(String value) async {
    final clean = value.replaceAll(RegExp(r'\D'), '');
    if (clean.length == 10) {
      try {
        final detected = await _repository.detectOperator(clean);
        if (!mounted) return;
        setState(() {
          _selectedOperator = detected['operator'].toString();
        });
        await _loadPlans();
      } catch (_) {}
    }
  }

  Future<void> _fetchUtilityBill() async {
    if (_selectedOperator == null) return;
    setState(() {
      _busy = true;
      _error = null;
    });
    try {
      final params = <String, dynamic>{};
      for (final entry in _paramCtrls.entries) {
        if (entry.value.text.trim().isNotEmpty) {
          params[entry.key] = entry.value.text.trim();
        }
      }
      final accountRef = params['consumerNumber'] ?? (params.values.isNotEmpty ? params.values.first : '');
      final bill = await _repository.fetchBill({
        'category': _selectedCategory,
        'billerId': _selectedOperator,
        'accountReference': accountRef,
        'customerParams': params,
      });
      if (!mounted) return;
      setState(() => _fetchedBill = bill);
    } catch (e) {
      if (mounted) setState(() => _error = e.toString().replaceFirst('Exception: ', ''));
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  Future<void> _initiateAndCheckout() async {
    setState(() {
      _busy = true;
      _error = null;
    });

    try {
      final idemKey = 'enx_${DateTime.now().millisecondsSinceEpoch}_${_selectedOperator ?? 'bbps'}';
      Map<String, dynamic> body;

      if (_selectedCategory == 'MOBILE_RECHARGE') {
        final mobile = _mobileCtrl.text.trim();
        body = {
          'category': 'MOBILE_RECHARGE',
          'operator': _selectedOperator,
          'billerId': _selectedOperator,
          'mobileNumber': mobile,
          'accountReference': mobile,
          'rechargeType': _rechargeType,
          'planId': _selectedPlanId,
          'paymentMethod': _selectedUpiApp,
          'idempotencyKey': idemKey,
        };
      } else {
        final bill = _fetchedBill;
        if (bill == null) {
          setState(() => _error = 'Please fetch and verify your bill first.');
          return;
        }
        final accountRef = _ctrlFor('consumerNumber').text.trim();
        body = {
          'category': _selectedCategory,
          'billerId': _selectedOperator,
          'quoteId': bill['quoteId'],
          'accountReference': accountRef,
          'paymentMethod': _selectedUpiApp,
          'idempotencyKey': idemKey,
        };
      }

      final initiated = await _repository.initiatePayment(body);
      final tx = Map<String, dynamic>.from(initiated['transaction'] as Map);
      final payment = Map<String, dynamic>.from(initiated['payment'] as Map);

      if (!mounted) return;

      final isSim = payment['_simulated'] == true || payment['key_id'] == null;
      if (isSim) {
        await _showSandboxSheet(tx['id'].toString(), payment['order_id'].toString());
        return;
      }

      if (payment['upi_intent_url'] != null && _selectedUpiApp != 'UPI_OTHER') {
        final uri = Uri.tryParse(payment['upi_intent_url'].toString());
        if (uri != null && await canLaunchUrl(uri)) {
          await launchUrl(uri, mode: LaunchMode.externalApplication);
        }
      }

      RazorpayCheckout.open(
        options: {
          'key': payment['key_id'],
          'amount': payment['amount'],
          'currency': payment['currency'] ?? 'INR',
          'name': 'ENX Money',
          'description': tx['billerName'] ?? 'Bill Payment',
          'order_id': payment['order_id'],
          'method': 'upi',
        },
        onSuccess: (RzpSuccess resp) async {
          await _verifyServerPayment(
            transactionId: tx['id'].toString(),
            orderId: resp.orderId ?? payment['order_id'].toString(),
            paymentId: resp.paymentId ?? '',
            signature: resp.signature ?? '',
          );
        },
        onError: (RzpError err) async {
          await _repository.cancelPayment(
            transactionId: tx['id'].toString(),
            orderId: payment['order_id'].toString(),
            reason: err.message ?? 'Payment cancelled or failed',
          );
          await _loadHistory();
          if (mounted) setState(() => _error = err.message ?? 'Payment cancelled');
        },
      );
    } catch (e) {
      if (mounted) setState(() => _error = e.toString().replaceFirst('Exception: ', ''));
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  Future<void> _verifyServerPayment({
    required String transactionId,
    required String orderId,
    required String paymentId,
    required String signature,
  }) async {
    try {
      final res = await _repository.verifyPayment(
        transactionId: transactionId,
        orderId: orderId,
        paymentId: paymentId,
        signature: signature,
      );
      await _loadHistory();
      if (!mounted) return;
      final tx = Map<String, dynamic>.from(res['transaction'] as Map);
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(content: Text('Payment status: ${tx['status']}')),
      );
      setState(() => _fetchedBill = null);
    } catch (e) {
      if (mounted) setState(() => _error = e.toString().replaceFirst('Exception: ', ''));
    }
  }

  Future<void> _showSandboxSheet(String transactionId, String orderId) async {
    await showModalBottomSheet<void>(
      context: context,
      builder: (ctx) => Padding(
        padding: const EdgeInsets.all(20),
        child: Column(
          mainAxisSize: MainAxisSize.min,
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            const Text('Sandbox UPI Checkout', style: TextStyle(fontSize: 16, fontWeight: FontWeight.bold)),
            const SizedBox(height: 8),
            Text('Order: $orderId\nServer verification is always required.'),
            const SizedBox(height: 16),
            SizedBox(
              width: double.infinity,
              child: FilledButton(
                onPressed: () async {
                  Navigator.pop(ctx);
                  final res = await _repository.sandboxSimulatePayment(transactionId: transactionId, orderId: orderId);
                  await _loadHistory();
                  if (mounted) {
                    final tx = Map<String, dynamic>.from(res['transaction'] as Map);
                    ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text('Status: ${tx['status']}')));
                  }
                },
                child: const Text('Verify & Complete Payment'),
              ),
            ),
            const SizedBox(height: 8),
            SizedBox(
              width: double.infinity,
              child: OutlinedButton(
                onPressed: () async {
                  Navigator.pop(ctx);
                  await _repository.cancelPayment(transactionId: transactionId, orderId: orderId);
                  await _loadHistory();
                },
                child: const Text('Cancel Payment'),
              ),
            ),
          ],
        ),
      ),
    );
  }

  String _rupees(dynamic paise) {
    if (paise is! num) return '₹0.00';
    return '₹${(paise / 100).toStringAsFixed(2)}';
  }

  @override
  Widget build(BuildContext context) {
    final currentOp = _operators.firstWhere(
      (o) => o['id'].toString() == _selectedOperator,
      orElse: () => <String, dynamic>{},
    );
    final dynamicFields = (currentOp['fields'] as List? ?? []).map((f) => Map<String, dynamic>.from(f as Map)).toList();

    return Scaffold(
      appBar: AppBar(
        title: const Text('Bill Payments & Recharge'),
        actions: [
          TextButton.icon(
            onPressed: () => setState(() => _showHistory = !_showHistory),
            icon: Icon(_showHistory ? Icons.bolt_rounded : Icons.history_rounded),
            label: Text(_showHistory ? 'Pay Bills' : 'History'),
          ),
        ],
      ),
      body: _showHistory ? _buildHistoryView() : _buildPayView(dynamicFields),
    );
  }

  Widget _buildPayView(List<Map<String, dynamic>> dynamicFields) {
    return ListView(
      padding: const EdgeInsets.all(16),
      children: [
        const Text('Select Category', style: TextStyle(fontWeight: FontWeight.bold, fontSize: 15)),
        const SizedBox(height: 10),
        SizedBox(
          height: 92,
          child: ListView.separated(
            scrollDirection: Axis.horizontal,
            itemCount: _categories.length,
            separatorBuilder: (_, __) => const SizedBox(width: 10),
            itemBuilder: (_, idx) {
              final cat = _categories[idx];
              final selected = cat['id'] == _selectedCategory;
              return GestureDetector(
                onTap: () {
                  setState(() => _selectedCategory = cat['id'].toString());
                  _loadCategoryData();
                },
                child: Container(
                  width: 96,
                  padding: const EdgeInsets.all(10),
                  decoration: BoxDecoration(
                    color: selected ? AppColors.brandBlue.withValues(alpha: 0.12) : Theme.of(context).cardColor,
                    borderRadius: BorderRadius.circular(14),
                    border: Border.all(color: selected ? AppColors.brandBlue : Colors.grey.shade300, width: selected ? 1.5 : 1),
                  ),
                  child: Column(
                    mainAxisAlignment: MainAxisAlignment.center,
                    children: [
                      Icon(cat['icon'] as IconData, color: selected ? AppColors.brandBlue : Colors.grey.shade700, size: 22),
                      const SizedBox(height: 6),
                      Text(
                        cat['name'].toString(),
                        maxLines: 2,
                        textAlign: TextAlign.center,
                        overflow: TextOverflow.ellipsis,
                        style: TextStyle(fontSize: 11, fontWeight: selected ? FontWeight.bold : FontWeight.w600),
                      ),
                    ],
                  ),
                ),
              );
            },
          ),
        ),
        const SizedBox(height: 16),
        if (_busy) const LinearProgressIndicator(),
        if (_error != null)
          Padding(
            padding: const EdgeInsets.only(bottom: 12),
            child: Text(_error!, style: const TextStyle(color: Colors.red, fontWeight: FontWeight.w600)),
          ),
        if (_selectedCategory == 'MOBILE_RECHARGE') ...[
          Row(
            children: ['PREPAID', 'POSTPAID'].map((t) {
              final sel = _rechargeType == t;
              return Padding(
                padding: const EdgeInsets.only(right: 8),
                child: ChoiceChip(
                  label: Text(t),
                  selected: sel,
                  onSelected: (_) {
                    setState(() => _rechargeType = t);
                    _loadPlans();
                  },
                ),
              );
            }).toList(),
          ),
          const SizedBox(height: 12),
          TextField(
            controller: _mobileCtrl,
            keyboardType: TextInputType.phone,
            maxLength: 10,
            onChanged: _onMobileChanged,
            decoration: const InputDecoration(
              labelText: '10-Digit Mobile Number',
              prefixText: '+91 ',
              border: OutlineInputBorder(),
            ),
          ),
          const SizedBox(height: 10),
          DropdownButtonFormField<String>(
            initialValue: _selectedOperator,
            decoration: const InputDecoration(labelText: 'Operator', border: OutlineInputBorder()),
            items: _operators
                .map((op) => DropdownMenuItem<String>(value: op['id'].toString(), child: Text(op['name'].toString())))
                .toList(),
            onChanged: (val) {
              setState(() => _selectedOperator = val);
              _loadPlans();
            },
          ),
          const SizedBox(height: 12),
          if (_rechargeType == 'PREPAID')
            Wrap(
              spacing: 6,
              children: _planTabs
                  .map((tab) => ChoiceChip(
                        label: Text(tab, style: const TextStyle(fontSize: 12)),
                        selected: _planTab == tab,
                        onSelected: (_) {
                          setState(() => _planTab = tab);
                          _loadPlans();
                        },
                      ))
                  .toList(),
            ),
          const SizedBox(height: 10),
          for (final p in _plans)
            Card(
              child: RadioListTile<String>(
                value: p['id'].toString(),
                groupValue: _selectedPlanId,
                onChanged: (v) => setState(() => _selectedPlanId = v),
                title: Text('${p['name']} • ${_rupees(p['amountPaise'])}', style: const TextStyle(fontWeight: FontWeight.bold)),
                subtitle: Text('${p['validity']} | ${p['data'] ?? ''} | ${p['benefits'] ?? ''}'),
              ),
            ),
        ] else ...[
          if (['ELECTRICITY', 'PIPED_GAS', 'WATER'].contains(_selectedCategory) && _states.isNotEmpty) ...[
            DropdownButtonFormField<String>(
              initialValue: _selectedState,
              decoration: const InputDecoration(labelText: 'State', border: OutlineInputBorder()),
              items: ['ALL', ..._states].map((s) => DropdownMenuItem(value: s, child: Text(s == 'ALL' ? 'All States' : s))).toList(),
              onChanged: (val) {
                setState(() => _selectedState = val ?? 'ALL');
                _loadCategoryData();
              },
            ),
            const SizedBox(height: 12),
          ],
          DropdownButtonFormField<String>(
            initialValue: _selectedOperator,
            decoration: const InputDecoration(labelText: 'Board / Biller Provider', border: OutlineInputBorder()),
            items: _operators
                .map((op) => DropdownMenuItem<String>(value: op['id'].toString(), child: Text(op['name'].toString())))
                .toList(),
            onChanged: (val) => setState(() {
              _selectedOperator = val;
              _fetchedBill = null;
            }),
          ),
          const SizedBox(height: 12),
          for (final field in dynamicFields)
            Padding(
              padding: const EdgeInsets.only(bottom: 12),
              child: TextField(
                controller: _ctrlFor(field['key'].toString()),
                decoration: InputDecoration(
                  labelText: field['label'].toString(),
                  hintText: field['placeholder']?.toString(),
                  border: const OutlineInputBorder(),
                ),
              ),
            ),
          if (_fetchedBill != null)
            Card(
              color: Colors.green.shade50,
              child: ListTile(
                title: Text('${_fetchedBill!['customerName']} • ${_rupees(_fetchedBill!['amountPaise'])}',
                    style: const TextStyle(fontWeight: FontWeight.bold)),
                subtitle: Text('Bill #${_fetchedBill!['billNumber']} • Due ${_fetchedBill!['dueDate']}'),
              ),
            )
          else
            FilledButton.tonal(
              onPressed: _busy ? null : _fetchUtilityBill,
              child: const Text('Validate & Fetch Bill'),
            ),
        ],
        const SizedBox(height: 16),
        const Text('Pay via UPI App', style: TextStyle(fontWeight: FontWeight.bold)),
        const SizedBox(height: 8),
        Wrap(
          spacing: 8,
          children: [
            for (final app in const [
              {'id': 'UPI_GPAY', 'label': 'Google Pay'},
              {'id': 'UPI_PHONEPE', 'label': 'PhonePe'},
              {'id': 'UPI_PAYTM', 'label': 'Paytm'},
              {'id': 'UPI_OTHER', 'label': 'Other UPI'},
            ])
              ChoiceChip(
                label: Text(app['label']!),
                selected: _selectedUpiApp == app['id'],
                onSelected: (_) => setState(() => _selectedUpiApp = app['id']!),
              ),
          ],
        ),
        const SizedBox(height: 16),
        FilledButton(
          onPressed: _busy ? null : _initiateAndCheckout,
          child: const Text('Proceed to Pay'),
        ),
      ],
    );
  }

  Widget _buildHistoryView() {
    return RefreshIndicator(
      onRefresh: _loadHistory,
      child: _history.isEmpty
          ? ListView(
              children: const [
                SizedBox(height: 80),
                Center(child: Text('No bill payment transactions yet.')),
              ],
            )
          : ListView.builder(
              padding: const EdgeInsets.all(16),
              itemCount: _history.length,
              itemBuilder: (_, idx) {
                final tx = _history[idx];
                final status = tx['status'].toString();
                return Card(
                  child: ListTile(
                    title: Text('${tx['billerName']} • ${_rupees(tx['amountPaise'])}', style: const TextStyle(fontWeight: FontWeight.bold)),
                    subtitle: Text('${tx['maskedAccountRef']} • $status\nRef: ${tx['providerTxRef'] ?? tx['gatewayPaymentId'] ?? 'Pending'}'),
                    isThreeLine: true,
                    trailing: status == 'PROCESSING' || status == 'PAYMENT_SUCCESS'
                        ? TextButton(
                            onPressed: () async {
                              await _repository.reconcile(tx['id'].toString());
                              await _loadHistory();
                            },
                            child: const Text('Reconcile'),
                          )
                        : null,
                  ),
                );
              },
            ),
    );
  }
}
