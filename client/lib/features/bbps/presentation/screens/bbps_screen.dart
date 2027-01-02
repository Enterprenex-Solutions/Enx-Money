import 'package:flutter/material.dart';
import 'package:flutter/services.dart';

import '../../../../core/constants/app_colors.dart';
import '../../../payment/checkout/rzp_checkout.dart';
import '../../../payment/checkout/rzp_models.dart';
import '../../data/bbps_repository.dart';

class _CategoryMeta {
  final String id;
  final String name;
  final String shortName;
  final String subtitle;
  final IconData icon;
  final Color color;
  final String section;
  final bool supportsStateFilter;

  const _CategoryMeta({
    required this.id,
    required this.name,
    required this.shortName,
    required this.subtitle,
    required this.icon,
    required this.color,
    required this.section,
    this.supportsStateFilter = false,
  });
}

const List<_CategoryMeta> _kCategories = [
  // Recharge
  _CategoryMeta(
    id: 'MOBILE_RECHARGE',
    name: 'Mobile Recharge',
    shortName: 'Mobile\nRecharge',
    subtitle: 'Prepaid & Postpaid',
    icon: Icons.smartphone_rounded,
    color: Color(0xFF0066FF),
    section: 'Recharge',
  ),
  _CategoryMeta(
    id: 'DTH',
    name: 'DTH Recharge',
    shortName: 'DTH\nRecharge',
    subtitle: 'Tata Play, Airtel TV',
    icon: Icons.tv_rounded,
    color: Color(0xFF6366F1),
    section: 'Recharge',
  ),
  _CategoryMeta(
    id: 'DATA_CARD',
    name: 'Data Card Recharge',
    shortName: 'Data Card\nRecharge',
    subtitle: 'JioFi, Airtel Hotspot',
    icon: Icons.router_rounded,
    color: Color(0xFF0284C7),
    section: 'Recharge',
  ),
  // Utilities
  _CategoryMeta(
    id: 'ELECTRICITY',
    name: 'Electricity Bill',
    shortName: 'Electricity',
    subtitle: 'State Power Boards',
    icon: Icons.bolt_rounded,
    color: Color(0xFFF59E0B),
    section: 'Utilities',
    supportsStateFilter: true,
  ),
  _CategoryMeta(
    id: 'LPG_GAS',
    name: 'LPG Gas Cylinder',
    shortName: 'LPG Gas\nCylinder',
    subtitle: 'Indane, Bharat, HP',
    icon: Icons.local_fire_department_rounded,
    color: Color(0xFFF97316),
    section: 'Utilities',
  ),
  _CategoryMeta(
    id: 'PIPED_GAS',
    name: 'Piped Gas',
    shortName: 'Piped Gas',
    subtitle: 'MGL, IGL, Adani PNG',
    icon: Icons.speed_rounded,
    color: Color(0xFF14B8A6),
    section: 'Utilities',
    supportsStateFilter: true,
  ),
  _CategoryMeta(
    id: 'WATER',
    name: 'Water Bill',
    shortName: 'Water',
    subtitle: 'Municipal Water',
    icon: Icons.water_drop_rounded,
    color: Color(0xFF06B6D4),
    section: 'Utilities',
    supportsStateFilter: true,
  ),
  _CategoryMeta(
    id: 'BROADBAND',
    name: 'Broadband',
    shortName: 'Broadband',
    subtitle: 'JioFiber, Airtel Xstream',
    icon: Icons.wifi_rounded,
    color: Color(0xFF8B5CF6),
    section: 'Utilities',
  ),
  _CategoryMeta(
    id: 'LANDLINE',
    name: 'Landline',
    shortName: 'Landline',
    subtitle: 'Fixed Line Bills',
    icon: Icons.phone_rounded,
    color: Color(0xFF475569),
    section: 'Utilities',
  ),
  // Financial Services
  _CategoryMeta(
    id: 'FASTAG',
    name: 'FASTag Recharge',
    shortName: 'FASTag',
    subtitle: 'Toll & Highway',
    icon: Icons.directions_car_rounded,
    color: Color(0xFF10B981),
    section: 'Financial Services',
  ),
  _CategoryMeta(
    id: 'INSURANCE',
    name: 'Insurance Premium',
    shortName: 'Insurance',
    subtitle: 'LIC & HDFC Life',
    icon: Icons.verified_user_rounded,
    color: Color(0xFFEC4899),
    section: 'Financial Services',
  ),
  _CategoryMeta(
    id: 'LOAN_REPAYMENT',
    name: 'Loan Repayment',
    shortName: 'Loan\nRepayment',
    subtitle: 'EMI & Finance',
    icon: Icons.account_balance_rounded,
    color: Color(0xFF7C3AED),
    section: 'Financial Services',
  ),
  _CategoryMeta(
    id: 'CREDIT_CARD',
    name: 'Credit Card Bill',
    shortName: 'Credit\nCard',
    subtitle: 'HDFC, SBI, ICICI',
    icon: Icons.credit_card_rounded,
    color: Color(0xFFDB2777),
    section: 'Financial Services',
  ),
  _CategoryMeta(
    id: 'OTHER_BBPS',
    name: 'Other BBPS',
    shortName: 'Other\nBBPS',
    subtitle: 'Municipal & Tax',
    icon: Icons.grid_view_rounded,
    color: Color(0xFF2563EB),
    section: 'Financial Services',
  ),
];

String _formatRupees(dynamic paise) {
  if (paise is! num) return '₹0.00';
  final val = paise / 100.0;
  return val == val.roundToDouble() ? '₹${val.toInt()}' : '₹${val.toStringAsFixed(2)}';
}

String _cleanErr(Object e) => e.toString().replaceFirst('Exception: ', '').trim();

Color _statusColor(String status) {
  switch (status.toUpperCase()) {
    case 'SUCCESS':
      return const Color(0xFF10B981);
    case 'PROCESSING':
    case 'PAYMENT_SUCCESS':
    case 'PAYMENT_PENDING':
    case 'REFUND_PENDING':
      return const Color(0xFFF59E0B);
    case 'REFUNDED':
      return const Color(0xFF6366F1);
    case 'FAILED':
      return const Color(0xFFEF4444);
    default:
      return const Color(0xFF64748B);
  }
}

/// Complete PhonePe-style Bill Payments & Recharge Hub
class BbpsScreen extends StatefulWidget {
  final String? initialCategoryId;

  const BbpsScreen({super.key, this.initialCategoryId});

  @override
  State<BbpsScreen> createState() => _BbpsScreenState();
}

class _BbpsScreenState extends State<BbpsScreen> {
  final _repository = BbpsRepository();
  final _searchCtrl = TextEditingController();
  String _searchQuery = '';
  List<Map<String, dynamic>> _recentTx = [];
  List<Map<String, dynamic>> _savedBillers = [];
  bool _loadingHub = false;
  String? _repeatBusyId;
  String? _hubError;

  @override
  void initState() {
    super.initState();
    _loadHubData();
    if (widget.initialCategoryId != null) {
      WidgetsBinding.instance.addPostFrameCallback((_) {
        if (!mounted) return;
        for (final cat in _kCategories) {
          if (cat.id == widget.initialCategoryId) {
            _openCategory(cat);
            break;
          }
        }
      });
    }
  }

  @override
  void dispose() {
    _searchCtrl.dispose();
    super.dispose();
  }

  Future<void> _loadHubData() async {
    setState(() => _loadingHub = true);
    try {
      final results = await Future.wait([
        _repository.getTransactions().catchError((_) => <Map<String, dynamic>>[]),
        _repository.getSavedBillers().catchError((_) => <Map<String, dynamic>>[]),
      ]);
      if (!mounted) return;
      setState(() {
        _recentTx = results[0].take(4).toList();
        _savedBillers = results[1];
      });
    } finally {
      if (mounted) setState(() => _loadingHub = false);
    }
  }

  void _openCategory(_CategoryMeta cat) {
    if (cat.id == 'MOBILE_RECHARGE') {
      Navigator.of(context)
          .push(MaterialPageRoute<void>(
            builder: (_) => _MobileRechargePage(repository: _repository),
          ))
          .then((_) => _loadHubData());
      return;
    }

    Navigator.of(context)
        .push(MaterialPageRoute<void>(
          builder: (_) => _BillerListPage(
            category: cat,
            repository: _repository,
          ),
        ))
        .then((_) => _loadHubData());
  }

  Future<void> _repeatSavedBiller(Map<String, dynamic> sb) async {
    final catId = sb['category']?.toString() ?? '';
    final matchedCat = _kCategories.firstWhere(
      (c) => c.id == catId,
      orElse: () => _kCategories.first,
    );
    if (catId == 'MOBILE_RECHARGE' || catId == 'DTH' || catId == 'DATA_CARD') {
      _openCategory(matchedCat);
      return;
    }

    setState(() {
      _repeatBusyId = sb['id'].toString();
      _hubError = null;
    });
    try {
      final bill = await _repository.fetchBill({'savedBillerId': sb['id'].toString()});
      if (!mounted) return;
      setState(() => _repeatBusyId = null);
      await _showUpiCheckoutBottomSheet(
        context: context,
        repository: _repository,
        billerName: sb['billerName']?.toString() ?? matchedCat.name,
        accountReference: sb['maskedAccountRef']?.toString() ?? '',
        summarySubtitle: 'Bill #${bill['billNumber']} • Due ${bill['dueDate']}',
        amountPaise: (bill['amountPaise'] as num?)?.toInt() ?? 0,
        payload: {
          'category': catId,
          'billerId': sb['billerId'].toString(),
          'quoteId': bill['quoteId'],
          'savedBillerId': sb['id'].toString(),
        },
      );
      await _loadHubData();
    } catch (e) {
      if (mounted) {
        setState(() {
          _repeatBusyId = null;
          _hubError = _cleanErr(e);
        });
      }
    }
  }

  void _openHistory() {
    Navigator.of(context)
        .push(MaterialPageRoute<void>(
          builder: (_) => _BbpsHistoryPage(repository: _repository),
        ))
        .then((_) => _loadHubData());
  }

  @override
  Widget build(BuildContext context) {
    final isDark = Theme.of(context).brightness == Brightness.dark;
    final cardBg = isDark ? AppColors.darkSurfaceCard : Colors.white;
    final borderCol = isDark ? AppColors.darkBorder : AppColors.border;

    final filtered = _kCategories.where((c) {
      if (_searchQuery.trim().isEmpty) return true;
      final q = _searchQuery.trim().toLowerCase();
      return c.name.toLowerCase().contains(q) || c.subtitle.toLowerCase().contains(q);
    }).toList();

    final sections = <String, List<_CategoryMeta>>{};
    for (final c in filtered) {
      sections.putIfAbsent(c.section, () => []).add(c);
    }

    final frequentCategories = _kCategories.take(4).toList();

    return Scaffold(
      backgroundColor: AppColors.surfaceBackground(context),
      appBar: AppBar(
        title: const Text('Recharge & Bill Payments', style: TextStyle(fontWeight: FontWeight.bold, fontSize: 18)),
        elevation: 0,
        actions: [
          Padding(
            padding: const EdgeInsets.only(right: 10),
            child: TextButton.icon(
              onPressed: _openHistory,
              icon: const Icon(Icons.receipt_long_rounded, size: 18),
              label: const Text('History', style: TextStyle(fontWeight: FontWeight.w700)),
            ),
          ),
        ],
      ),
      body: RefreshIndicator(
        onRefresh: _loadHubData,
        child: ListView(
          padding: const EdgeInsets.fromLTRB(16, 12, 16, 28),
          children: [
            // Search Bar
            Container(
              decoration: BoxDecoration(
                color: cardBg,
                borderRadius: BorderRadius.circular(14),
                border: Border.all(color: borderCol),
              ),
              child: TextField(
                controller: _searchCtrl,
                onChanged: (v) => setState(() => _searchQuery = v),
                decoration: InputDecoration(
                  hintText: 'Search mobile, electricity, LPG, loan, credit card...',
                  hintStyle: TextStyle(fontSize: 13, color: AppColors.secondaryText(context)),
                  prefixIcon: const Icon(Icons.search_rounded, size: 20),
                  suffixIcon: _searchQuery.isNotEmpty
                      ? IconButton(
                          icon: const Icon(Icons.close_rounded, size: 18),
                          onPressed: () {
                            _searchCtrl.clear();
                            setState(() => _searchQuery = '');
                          },
                        )
                      : null,
                  border: InputBorder.none,
                  contentPadding: const EdgeInsets.symmetric(horizontal: 14, vertical: 13),
                ),
              ),
            ),

            const SizedBox(height: 14),

            // BBPS & Zero Convenience Fee Banner
            Container(
              padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 12),
              decoration: BoxDecoration(
                gradient: AppColors.brandGradient,
                borderRadius: BorderRadius.circular(16),
              ),
              child: Row(
                children: [
                  Container(
                    width: 40,
                    height: 40,
                    decoration: BoxDecoration(
                      color: Colors.white.withValues(alpha: 0.18),
                      borderRadius: BorderRadius.circular(12),
                    ),
                    child: const Icon(Icons.verified_rounded, color: Colors.white, size: 22),
                  ),
                  const SizedBox(width: 12),
                  const Expanded(
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Text(
                          'Bharat BillPay • ₹0 Convenience Fee',
                          style: TextStyle(color: Colors.white, fontWeight: FontWeight.bold, fontSize: 14),
                        ),
                        SizedBox(height: 2),
                        Text(
                          'Pay with Google Pay, PhonePe, Paytm or any UPI App',
                          style: TextStyle(color: Colors.white70, fontSize: 11.5),
                        ),
                      ],
                    ),
                  ),
                ],
              ),
            ),

            if (_loadingHub) ...[
              const SizedBox(height: 12),
              const LinearProgressIndicator(minHeight: 2),
            ],

            if (_hubError != null) ...[
              const SizedBox(height: 12),
              _ErrorBanner(message: _hubError!),
            ],

            // Frequently Used Strip
            if (_searchQuery.trim().isEmpty) ...[
              const SizedBox(height: 18),
              const Text('Frequently Used', style: TextStyle(fontWeight: FontWeight.bold, fontSize: 15)),
              const SizedBox(height: 10),
              Row(
                children: frequentCategories.map((cat) {
                  return Expanded(
                    child: InkWell(
                      borderRadius: BorderRadius.circular(14),
                      onTap: () => _openCategory(cat),
                      child: Container(
                        margin: EdgeInsets.only(right: cat == frequentCategories.last ? 0 : 8),
                        padding: const EdgeInsets.symmetric(vertical: 12, horizontal: 6),
                        decoration: BoxDecoration(
                          color: cardBg,
                          borderRadius: BorderRadius.circular(14),
                          border: Border.all(color: borderCol),
                        ),
                        child: Column(
                          children: [
                            CircleAvatar(
                              radius: 18,
                              backgroundColor: cat.color.withValues(alpha: 0.14),
                              child: Icon(cat.icon, color: cat.color, size: 18),
                            ),
                            const SizedBox(height: 6),
                            Text(
                              cat.shortName.replaceAll('\n', ' '),
                              maxLines: 1,
                              overflow: TextOverflow.ellipsis,
                              textAlign: TextAlign.center,
                              style: const TextStyle(fontSize: 11, fontWeight: FontWeight.w700),
                            ),
                          ],
                        ),
                      ),
                    ),
                  );
                }).toList(),
              ),
            ],

            // Saved Billers Section
            if (_savedBillers.isNotEmpty && _searchQuery.trim().isEmpty) ...[
              const SizedBox(height: 18),
              const Text('Saved Billers', style: TextStyle(fontWeight: FontWeight.bold, fontSize: 15)),
              const SizedBox(height: 10),
              Container(
                decoration: BoxDecoration(
                  color: cardBg,
                  borderRadius: BorderRadius.circular(16),
                  border: Border.all(color: borderCol),
                ),
                child: Column(
                  children: [
                    for (int i = 0; i < _savedBillers.length; i++) ...[
                      if (i > 0) Divider(height: 1, color: borderCol),
                      ListTile(
                        dense: true,
                        leading: CircleAvatar(
                          radius: 18,
                          backgroundColor: AppColors.brandBlue.withValues(alpha: 0.12),
                          child: const Icon(Icons.bookmark_rounded, color: AppColors.brandBlue, size: 18),
                        ),
                        title: Text(
                          _savedBillers[i]['nickname']?.toString() ?? _savedBillers[i]['billerName']?.toString() ?? 'Saved Biller',
                          maxLines: 1,
                          overflow: TextOverflow.ellipsis,
                          style: const TextStyle(fontWeight: FontWeight.bold, fontSize: 13.5),
                        ),
                        subtitle: Text(
                          '${_savedBillers[i]['billerName']} • ${_savedBillers[i]['maskedAccountRef']}',
                          maxLines: 1,
                          overflow: TextOverflow.ellipsis,
                          style: const TextStyle(fontSize: 11.5),
                        ),
                        trailing: Row(
                          mainAxisSize: MainAxisSize.min,
                          children: [
                            FilledButton.tonal(
                              onPressed: _repeatBusyId == _savedBillers[i]['id'].toString()
                                  ? null
                                  : () => _repeatSavedBiller(_savedBillers[i]),
                              style: FilledButton.styleFrom(
                                padding: const EdgeInsets.symmetric(horizontal: 12),
                                minimumSize: const Size(0, 32),
                              ),
                              child: Text(
                                _repeatBusyId == _savedBillers[i]['id'].toString() ? '...' : 'Pay',
                                style: const TextStyle(fontSize: 12, fontWeight: FontWeight.bold),
                              ),
                            ),
                            IconButton(
                              icon: const Icon(Icons.delete_outline_rounded, size: 18),
                              onPressed: () async {
                                await _repository.deleteSavedBiller(_savedBillers[i]['id'].toString());
                                await _loadHubData();
                              },
                            ),
                          ],
                        ),
                      ),
                    ],
                  ],
                ),
              ),
            ],

            // Recent Payments Card
            if (_recentTx.isNotEmpty && _searchQuery.trim().isEmpty) ...[
              const SizedBox(height: 18),
              Row(
                mainAxisAlignment: MainAxisAlignment.spaceBetween,
                children: [
                  const Text('Recent Payments', style: TextStyle(fontWeight: FontWeight.bold, fontSize: 15)),
                  GestureDetector(
                    onTap: _openHistory,
                    child: const Text('See All', style: TextStyle(color: AppColors.brandBlue, fontWeight: FontWeight.w700, fontSize: 13)),
                  ),
                ],
              ),
              const SizedBox(height: 10),
              Container(
                decoration: BoxDecoration(
                  color: cardBg,
                  borderRadius: BorderRadius.circular(16),
                  border: Border.all(color: borderCol),
                ),
                child: Column(
                  children: [
                    for (int i = 0; i < _recentTx.length; i++) ...[
                      if (i > 0) Divider(height: 1, color: borderCol),
                      ListTile(
                        dense: true,
                        onTap: _openHistory,
                        leading: CircleAvatar(
                          radius: 18,
                          backgroundColor: _statusColor(_recentTx[i]['status']?.toString() ?? '').withValues(alpha: 0.14),
                          child: Icon(Icons.bolt_rounded, color: _statusColor(_recentTx[i]['status']?.toString() ?? ''), size: 18),
                        ),
                        title: Text(
                          _recentTx[i]['billerName']?.toString() ?? 'Bill Payment',
                          maxLines: 1,
                          overflow: TextOverflow.ellipsis,
                          style: const TextStyle(fontWeight: FontWeight.w700, fontSize: 13),
                        ),
                        subtitle: Text(
                          _recentTx[i]['maskedAccountRef']?.toString() ?? '',
                          style: const TextStyle(fontSize: 11.5),
                        ),
                        trailing: Column(
                          mainAxisAlignment: MainAxisAlignment.center,
                          crossAxisAlignment: CrossAxisAlignment.end,
                          children: [
                            Text(
                              _formatRupees(_recentTx[i]['amountPaise']),
                              style: const TextStyle(fontWeight: FontWeight.bold, fontSize: 13.5),
                            ),
                            Text(
                              _recentTx[i]['status']?.toString() ?? '',
                              style: TextStyle(
                                fontSize: 10.5,
                                fontWeight: FontWeight.w700,
                                color: _statusColor(_recentTx[i]['status']?.toString() ?? ''),
                              ),
                            ),
                          ],
                        ),
                      ),
                    ],
                  ],
                ),
              ),
            ],

            if (sections.isEmpty)
              Padding(
                padding: const EdgeInsets.symmetric(vertical: 48),
                child: Center(
                  child: Text(
                    'No bill categories matching "$_searchQuery"',
                    style: TextStyle(color: AppColors.secondaryText(context)),
                  ),
                ),
              ),

            // All Bill Categories grouped cleanly
            for (final entry in sections.entries) ...[
              const SizedBox(height: 18),
              Container(
                padding: const EdgeInsets.fromLTRB(14, 14, 14, 16),
                decoration: BoxDecoration(
                  color: cardBg,
                  borderRadius: BorderRadius.circular(18),
                  border: Border.all(color: borderCol),
                ),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(
                      entry.key,
                      style: const TextStyle(fontWeight: FontWeight.bold, fontSize: 15),
                    ),
                    const SizedBox(height: 14),
                    GridView.builder(
                      shrinkWrap: true,
                      physics: const NeverScrollableScrollPhysics(),
                      itemCount: entry.value.length,
                      gridDelegate: const SliverGridDelegateWithFixedCrossAxisCount(
                        crossAxisCount: 4,
                        mainAxisSpacing: 14,
                        crossAxisSpacing: 8,
                        childAspectRatio: 0.78,
                      ),
                      itemBuilder: (_, idx) {
                        final cat = entry.value[idx];
                        return InkWell(
                          borderRadius: BorderRadius.circular(14),
                          onTap: () => _openCategory(cat),
                          child: Column(
                            mainAxisSize: MainAxisSize.min,
                            children: [
                              Container(
                                width: 52,
                                height: 52,
                                decoration: BoxDecoration(
                                  color: cat.color.withValues(alpha: 0.12),
                                  borderRadius: BorderRadius.circular(16),
                                ),
                                child: Icon(cat.icon, color: cat.color, size: 26),
                              ),
                              const SizedBox(height: 7),
                              Text(
                                cat.shortName,
                                maxLines: 2,
                                textAlign: TextAlign.center,
                                overflow: TextOverflow.ellipsis,
                                style: const TextStyle(fontSize: 11.5, fontWeight: FontWeight.w600, height: 1.18),
                              ),
                            ],
                          ),
                        );
                      },
                    ),
                  ],
                ),
              ),
            ],
          ],
        ),
      ),
    );
  }
}

// ============================================================================
// FLOW 1: PHONEPE-STYLE MOBILE RECHARGE PAGE (7 PLAN TABS + RICH BENEFITS)
// ============================================================================
class _MobileRechargePage extends StatefulWidget {
  final BbpsRepository repository;

  const _MobileRechargePage({required this.repository});

  @override
  State<_MobileRechargePage> createState() => _MobileRechargePageState();
}

class _MobileRechargePageState extends State<_MobileRechargePage> {
  final _mobileCtrl = TextEditingController();
  final _planSearchCtrl = TextEditingController();
  final _nicknameCtrl = TextEditingController();

  static const _planTabs = [
    'Popular',
    'Unlimited',
    'Data',
    'Validity',
    'Annual',
    'Top-up',
    'Special Plans',
  ];

  String _rechargeType = 'PREPAID';
  String _planTab = 'Popular';
  String _planQuery = '';
  String? _selectedOperator;
  String? _detectedCircle;
  String? _error;
  String? _saveNotice;

  bool _loadingOps = true;
  bool _loadingPlans = false;
  bool _savingNumber = false;

  List<Map<String, dynamic>> _operators = [];
  List<Map<String, dynamic>> _plans = [];

  @override
  void initState() {
    super.initState();
    _loadOperators();
  }

  @override
  void dispose() {
    _mobileCtrl.dispose();
    _planSearchCtrl.dispose();
    _nicknameCtrl.dispose();
    super.dispose();
  }

  Future<void> _loadOperators() async {
    setState(() {
      _loadingOps = true;
      _error = null;
    });
    try {
      final res = await widget.repository.getOperators(category: 'MOBILE_RECHARGE');
      final ops = (res['operators'] as List? ?? []).map((e) => Map<String, dynamic>.from(e as Map)).toList();
      if (!mounted) return;
      setState(() {
        _operators = ops;
        _selectedOperator = ops.isNotEmpty ? ops.first['id'].toString() : 'JIO';
      });
      await _loadPlans();
    } catch (e) {
      if (mounted) setState(() => _error = _cleanErr(e));
    } finally {
      if (mounted) setState(() => _loadingOps = false);
    }
  }

  Future<void> _loadPlans() async {
    final op = _selectedOperator;
    if (op == null || op.isEmpty) return;
    setState(() {
      _loadingPlans = true;
      _error = null;
    });
    try {
      final res = await widget.repository.getRechargePlans(
        operator: op,
        rechargeType: _rechargeType,
        planCategory: _rechargeType == 'PREPAID' ? _planTab : null,
      );
      final list = (res['plans'] as List? ?? []).map((e) => Map<String, dynamic>.from(e as Map)).toList();
      if (!mounted) return;
      setState(() => _plans = list);
    } catch (e) {
      if (mounted) setState(() => _error = _cleanErr(e));
    } finally {
      if (mounted) setState(() => _loadingPlans = false);
    }
  }

  Future<void> _onMobileChanged(String val) async {
    setState(() {
      _error = null;
      _saveNotice = null;
    });
    final digits = val.replaceAll(RegExp(r'\D'), '');
    if (digits.length == 10) {
      try {
        final detected = await widget.repository.detectOperator(digits);
        if (!mounted) return;
        setState(() {
          _selectedOperator = detected['operator'].toString();
          _detectedCircle = detected['circle']?.toString();
        });
        await _loadPlans();
      } catch (_) {}
    } else if (_detectedCircle != null) {
      setState(() => _detectedCircle = null);
    }
  }

  Future<void> _saveCurrentNumber() async {
    final mobile = _mobileCtrl.text.replaceAll(RegExp(r'\D'), '');
    if (!RegExp(r'^[6-9]\d{9}$').hasMatch(mobile)) {
      setState(() => _error = 'Enter a valid 10-digit Indian mobile number to save.');
      return;
    }
    setState(() {
      _savingNumber = true;
      _saveNotice = null;
    });
    try {
      final opName = _operators.firstWhere(
        (o) => o['id'].toString() == _selectedOperator,
        orElse: () => {'name': _selectedOperator ?? 'Mobile'},
      )['name'].toString();
      await widget.repository.saveBiller(
        category: 'MOBILE_RECHARGE',
        billerId: _selectedOperator ?? 'JIO',
        billerName: opName,
        accountReference: mobile,
        customerParams: {'mobileNumber': mobile, 'rechargeType': _rechargeType},
        nickname: _nicknameCtrl.text.trim().isNotEmpty ? _nicknameCtrl.text.trim() : '$opName (${mobile.substring(6)})',
      );
      if (mounted) setState(() => _saveNotice = 'Saved to Saved Billers');
    } catch (e) {
      if (mounted) setState(() => _error = _cleanErr(e));
    } finally {
      if (mounted) setState(() => _savingNumber = false);
    }
  }

  Future<void> _selectPlanAndPay(Map<String, dynamic> plan) async {
    final mobile = _mobileCtrl.text.replaceAll(RegExp(r'\D'), '');
    if (!RegExp(r'^[6-9]\d{9}$').hasMatch(mobile)) {
      setState(() => _error = 'Please enter a valid 10-digit Indian mobile number before selecting a plan.');
      return;
    }

    final opObj = _operators.firstWhere(
      (o) => o['id'].toString() == _selectedOperator,
      orElse: () => {'id': _selectedOperator, 'name': _selectedOperator ?? 'Mobile'},
    );

    final amountPaise = (plan['amountPaise'] as num?)?.toInt() ?? 0;
    await _showUpiCheckoutBottomSheet(
      context: context,
      repository: widget.repository,
      billerName: opObj['name'].toString(),
      accountReference: '+91 $mobile',
      summarySubtitle: '${plan['name']} • ${plan['validity'] ?? ''}',
      amountPaise: amountPaise,
      payload: {
        'category': 'MOBILE_RECHARGE',
        'operator': _selectedOperator,
        'billerId': _selectedOperator,
        'mobileNumber': mobile,
        'accountReference': mobile,
        'rechargeType': _rechargeType,
        'planId': plan['id'],
      },
    );
  }

  @override
  Widget build(BuildContext context) {
    final isDark = Theme.of(context).brightness == Brightness.dark;
    final cardBg = isDark ? AppColors.darkSurfaceCard : Colors.white;
    final borderCol = isDark ? AppColors.darkBorder : AppColors.border;

    final visiblePlans = _plans.where((p) {
      if (_planQuery.trim().isEmpty) return true;
      final q = _planQuery.trim().toLowerCase();
      final hay = '${p['name']} ${p['validity']} ${p['dailyData']} ${p['totalData']} ${p['calling']} ${p['sms']} ${p['benefits']} ${(p['amountPaise'] ?? 0) ~/ 100}'.toLowerCase();
      return hay.contains(q);
    }).toList();

    return Scaffold(
      backgroundColor: AppColors.surfaceBackground(context),
      appBar: AppBar(
        title: const Text('Mobile Recharge', style: TextStyle(fontWeight: FontWeight.bold, fontSize: 18)),
        elevation: 0,
      ),
      body: ListView(
        padding: const EdgeInsets.fromLTRB(16, 12, 16, 28),
        children: [
          Container(
            padding: const EdgeInsets.all(16),
            decoration: BoxDecoration(
              color: cardBg,
              borderRadius: BorderRadius.circular(18),
              border: Border.all(color: borderCol),
            ),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Row(
                  children: ['PREPAID', 'POSTPAID'].map((t) {
                    final selected = _rechargeType == t;
                    return Expanded(
                      child: Padding(
                        padding: EdgeInsets.only(right: t == 'PREPAID' ? 6 : 0, left: t == 'POSTPAID' ? 6 : 0),
                        child: ChoiceChip(
                          label: SizedBox(
                            width: double.infinity,
                            child: Text(t, textAlign: TextAlign.center, style: const TextStyle(fontWeight: FontWeight.bold)),
                          ),
                          selected: selected,
                          onSelected: (_) {
                            setState(() => _rechargeType = t);
                            _loadPlans();
                          },
                        ),
                      ),
                    );
                  }).toList(),
                ),
                const SizedBox(height: 14),
                TextField(
                  controller: _mobileCtrl,
                  keyboardType: TextInputType.phone,
                  maxLength: 10,
                  inputFormatters: [FilteringTextInputFormatter.digitsOnly],
                  onChanged: _onMobileChanged,
                  style: const TextStyle(fontSize: 17, fontWeight: FontWeight.bold, letterSpacing: 1.0),
                  decoration: InputDecoration(
                    labelText: 'Enter 10-digit mobile number',
                    prefixText: '+91  ',
                    counterText: '',
                    prefixStyle: const TextStyle(fontWeight: FontWeight.bold, fontSize: 16),
                    suffixIcon: _mobileCtrl.text.isNotEmpty
                        ? IconButton(
                            icon: const Icon(Icons.clear_rounded, size: 18),
                            onPressed: () {
                              _mobileCtrl.clear();
                              setState(() {
                                _detectedCircle = null;
                                _saveNotice = null;
                              });
                            },
                          )
                        : const Icon(Icons.contact_phone_outlined, size: 20),
                    border: OutlineInputBorder(borderRadius: BorderRadius.circular(14)),
                  ),
                ),
                if (_detectedCircle != null) ...[
                  const SizedBox(height: 8),
                  Row(
                    children: [
                      const Icon(Icons.check_circle_rounded, color: AppColors.success, size: 15),
                      const SizedBox(width: 6),
                      Text(
                        'Detected $_selectedOperator • $_detectedCircle',
                        style: const TextStyle(fontSize: 12, color: AppColors.success, fontWeight: FontWeight.w600),
                      ),
                    ],
                  ),
                ],
                const SizedBox(height: 14),
                const Text('Select Operator', style: TextStyle(fontSize: 12.5, fontWeight: FontWeight.w700)),
                const SizedBox(height: 8),
                if (_loadingOps)
                  const LinearProgressIndicator(minHeight: 2)
                else
                  Wrap(
                    spacing: 8,
                    runSpacing: 8,
                    children: _operators.map((op) {
                      final id = op['id'].toString();
                      final sel = id == _selectedOperator;
                      return ChoiceChip(
                        label: Text(op['name'].toString(), style: const TextStyle(fontSize: 12, fontWeight: FontWeight.w600)),
                        selected: sel,
                        onSelected: (_) {
                          setState(() => _selectedOperator = id);
                          _loadPlans();
                        },
                      );
                    }).toList(),
                  ),
                if (_mobileCtrl.text.length == 10) ...[
                  const SizedBox(height: 12),
                  Row(
                    children: [
                      Expanded(
                        child: TextField(
                          controller: _nicknameCtrl,
                          decoration: InputDecoration(
                            isDense: true,
                            hintText: 'Save nickname (e.g. My Jio)',
                            border: OutlineInputBorder(borderRadius: BorderRadius.circular(10)),
                          ),
                        ),
                      ),
                      const SizedBox(width: 8),
                      OutlinedButton.icon(
                        onPressed: _savingNumber ? null : _saveCurrentNumber,
                        icon: const Icon(Icons.bookmark_add_outlined, size: 16),
                        label: Text(_savingNumber ? '...' : 'Save'),
                      ),
                    ],
                  ),
                  if (_saveNotice != null) ...[
                    const SizedBox(height: 6),
                    Text(_saveNotice!, style: const TextStyle(fontSize: 12, color: AppColors.success, fontWeight: FontWeight.w600)),
                  ],
                ],
              ],
            ),
          ),

          if (_error != null) ...[
            const SizedBox(height: 12),
            _ErrorBanner(
              message: _error!,
              onRetry: _operators.isEmpty ? _loadOperators : _loadPlans,
            ),
          ],

          const SizedBox(height: 16),

          if (_rechargeType == 'PREPAID') ...[
            SizedBox(
              height: 40,
              child: ListView.separated(
                scrollDirection: Axis.horizontal,
                itemCount: _planTabs.length,
                separatorBuilder: (_, __) => const SizedBox(width: 8),
                itemBuilder: (_, idx) {
                  final tab = _planTabs[idx];
                  final sel = _planTab == tab;
                  return ChoiceChip(
                    label: Text(tab, style: const TextStyle(fontSize: 12.5, fontWeight: FontWeight.w700)),
                    selected: sel,
                    onSelected: (_) {
                      setState(() => _planTab = tab);
                      _loadPlans();
                    },
                  );
                },
              ),
            ),
            const SizedBox(height: 10),
          ],

          Container(
            decoration: BoxDecoration(
              color: cardBg,
              borderRadius: BorderRadius.circular(12),
              border: Border.all(color: borderCol),
            ),
            child: TextField(
              controller: _planSearchCtrl,
              onChanged: (v) => setState(() => _planQuery = v),
              decoration: const InputDecoration(
                hintText: 'Search plans by amount (e.g. 299), 5G or OTT...',
                prefixIcon: Icon(Icons.search_rounded, size: 19),
                border: InputBorder.none,
                contentPadding: EdgeInsets.symmetric(horizontal: 12, vertical: 11),
              ),
            ),
          ),

          const SizedBox(height: 12),

          if (_loadingPlans)
            const Padding(
              padding: EdgeInsets.symmetric(vertical: 28),
              child: Center(child: CircularProgressIndicator()),
            )
          else if (visiblePlans.isEmpty)
            Padding(
              padding: const EdgeInsets.symmetric(vertical: 32),
              child: Center(
                child: Text(
                  'No plans available right now. Check connection and retry.',
                  style: TextStyle(color: AppColors.secondaryText(context)),
                ),
              ),
            )
          else
            for (final p in visiblePlans)
              Card(
                margin: const EdgeInsets.only(bottom: 10),
                elevation: 0,
                shape: RoundedRectangleBorder(
                  borderRadius: BorderRadius.circular(16),
                  side: BorderSide(color: borderCol),
                ),
                color: cardBg,
                child: InkWell(
                  borderRadius: BorderRadius.circular(16),
                  onTap: () => _selectPlanAndPay(p),
                  child: Padding(
                    padding: const EdgeInsets.all(14),
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Row(
                          children: [
                            Container(
                              width: 78,
                              padding: const EdgeInsets.symmetric(vertical: 10, horizontal: 6),
                              decoration: BoxDecoration(
                                color: AppColors.brandBlue.withValues(alpha: 0.1),
                                borderRadius: BorderRadius.circular(12),
                              ),
                              child: Text(
                                _formatRupees(p['amountPaise']),
                                textAlign: TextAlign.center,
                                style: const TextStyle(
                                  fontSize: 18,
                                  fontWeight: FontWeight.w900,
                                  color: AppColors.brandBlue,
                                ),
                              ),
                            ),
                            const SizedBox(width: 12),
                            Expanded(
                              child: Column(
                                crossAxisAlignment: CrossAxisAlignment.start,
                                children: [
                                  Text(
                                    p['name']?.toString() ?? 'Plan',
                                    style: const TextStyle(fontWeight: FontWeight.bold, fontSize: 14),
                                  ),
                                  const SizedBox(height: 3),
                                  Text(
                                    'Validity: ${p['validity'] ?? '-'}  •  ${p['calling'] ?? p['voice'] ?? 'Unlimited'}',
                                    style: TextStyle(fontSize: 12, fontWeight: FontWeight.w600, color: AppColors.secondaryText(context)),
                                  ),
                                ],
                              ),
                            ),
                            const Icon(Icons.chevron_right_rounded, color: AppColors.brandBlue),
                          ],
                        ),
                        const SizedBox(height: 10),
                        Wrap(
                          spacing: 8,
                          runSpacing: 6,
                          children: [
                            _PlanChip(label: 'Daily: ${p['dailyData'] ?? '-'}'),
                            _PlanChip(label: 'Total: ${p['totalData'] ?? p['data'] ?? '-'}'),
                            _PlanChip(label: 'SMS: ${p['sms'] ?? '100/Day'}'),
                          ],
                        ),
                        if ((p['benefits']?.toString() ?? '').isNotEmpty) ...[
                          const SizedBox(height: 8),
                          Text(
                            p['benefits'].toString(),
                            style: const TextStyle(fontSize: 11.5, color: AppColors.brandBlue, fontWeight: FontWeight.w600),
                          ),
                        ],
                      ],
                    ),
                  ),
                ),
              ),
        ],
      ),
    );
  }
}

class _PlanChip extends StatelessWidget {
  final String label;
  const _PlanChip({required this.label});

  @override
  Widget build(BuildContext context) {
    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 4),
      decoration: BoxDecoration(
        color: AppColors.brandBlue.withValues(alpha: 0.08),
        borderRadius: BorderRadius.circular(8),
      ),
      child: Text(label, style: const TextStyle(fontSize: 11, fontWeight: FontWeight.w600)),
    );
  }
}

// ============================================================================
// FLOW 2A: SEARCHABLE BILLER SELECTION PAGE
// ============================================================================
class _BillerListPage extends StatefulWidget {
  final _CategoryMeta category;
  final BbpsRepository repository;

  const _BillerListPage({
    required this.category,
    required this.repository,
  });

  @override
  State<_BillerListPage> createState() => _BillerListPageState();
}

class _BillerListPageState extends State<_BillerListPage> {
  final _searchCtrl = TextEditingController();
  String _selectedState = 'ALL';
  String _searchQuery = '';
  bool _loading = true;
  String? _error;

  List<String> _states = [];
  List<Map<String, dynamic>> _billers = [];

  @override
  void initState() {
    super.initState();
    _fetchBillers();
  }

  @override
  void dispose() {
    _searchCtrl.dispose();
    super.dispose();
  }

  Future<void> _fetchBillers() async {
    setState(() {
      _loading = true;
      _error = null;
      _billers = [];
    });

    try {
      final res = await widget.repository.getOperators(
        category: widget.category.id,
        state: widget.category.supportsStateFilter ? _selectedState : null,
      );
      final ops = (res['operators'] as List? ?? []).map((e) => Map<String, dynamic>.from(e as Map)).toList();
      final sts = (res['states'] as List? ?? []).map((e) => e.toString()).toList();
      if (!mounted) return;
      setState(() {
        _billers = ops;
        _states = sts;
      });
    } catch (e) {
      if (mounted) setState(() => _error = _cleanErr(e));
    } finally {
      if (mounted) setState(() => _loading = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final isDark = Theme.of(context).brightness == Brightness.dark;
    final cardBg = isDark ? AppColors.darkSurfaceCard : Colors.white;
    final borderCol = isDark ? AppColors.darkBorder : AppColors.border;

    final filtered = _billers.where((b) {
      if (_searchQuery.trim().isEmpty) return true;
      final q = _searchQuery.trim().toLowerCase();
      final name = b['name']?.toString().toLowerCase() ?? '';
      final states = (b['states'] as List? ?? []).join(' ').toLowerCase();
      return name.contains(q) || states.contains(q);
    }).toList();

    return Scaffold(
      backgroundColor: AppColors.surfaceBackground(context),
      appBar: AppBar(
        title: Text(widget.category.name, style: const TextStyle(fontWeight: FontWeight.bold, fontSize: 18)),
        elevation: 0,
      ),
      body: Column(
        children: [
          Padding(
            padding: const EdgeInsets.fromLTRB(16, 12, 16, 8),
            child: Container(
              decoration: BoxDecoration(
                color: cardBg,
                borderRadius: BorderRadius.circular(14),
                border: Border.all(color: borderCol),
              ),
              child: TextField(
                controller: _searchCtrl,
                onChanged: (v) => setState(() => _searchQuery = v),
                decoration: InputDecoration(
                  hintText: 'Search ${widget.category.name} biller or state...',
                  prefixIcon: const Icon(Icons.search_rounded, size: 20),
                  suffixIcon: _searchQuery.isNotEmpty
                      ? IconButton(
                          icon: const Icon(Icons.close_rounded, size: 18),
                          onPressed: () {
                            _searchCtrl.clear();
                            setState(() => _searchQuery = '');
                          },
                        )
                      : null,
                  border: InputBorder.none,
                  contentPadding: const EdgeInsets.symmetric(horizontal: 14, vertical: 13),
                ),
              ),
            ),
          ),

          if (widget.category.supportsStateFilter && _states.isNotEmpty)
            SizedBox(
              height: 44,
              child: ListView(
                scrollDirection: Axis.horizontal,
                padding: const EdgeInsets.symmetric(horizontal: 16),
                children: ['ALL', ..._states].map((st) {
                  final sel = _selectedState == st;
                  return Padding(
                    padding: const EdgeInsets.only(right: 8),
                    child: ChoiceChip(
                      label: Text(st == 'ALL' ? 'All States' : st, style: const TextStyle(fontSize: 12)),
                      selected: sel,
                      onSelected: (_) {
                        setState(() => _selectedState = st);
                        _fetchBillers();
                      },
                    ),
                  );
                }).toList(),
              ),
            ),

          const SizedBox(height: 6),

          Expanded(
            child: _loading
                ? const Center(child: CircularProgressIndicator())
                : _error != null
                    ? Padding(
                        padding: const EdgeInsets.all(20),
                        child: Column(
                          mainAxisAlignment: MainAxisAlignment.center,
                          children: [
                            _ErrorBanner(message: _error!, onRetry: _fetchBillers),
                          ],
                        ),
                      )
                    : filtered.isEmpty
                        ? Center(
                            child: Column(
                              mainAxisSize: MainAxisSize.min,
                              children: [
                                Icon(widget.category.icon, size: 42, color: Colors.grey.shade400),
                                const SizedBox(height: 10),
                                Text(
                                  'No billers found for this filter.',
                                  style: TextStyle(color: AppColors.secondaryText(context)),
                                ),
                              ],
                            ),
                          )
                        : ListView.separated(
                            padding: const EdgeInsets.fromLTRB(16, 6, 16, 24),
                            itemCount: filtered.length,
                            separatorBuilder: (_, __) => const SizedBox(height: 10),
                            itemBuilder: (_, idx) {
                              final biller = filtered[idx];
                              final billerStates = (biller['states'] as List? ?? []).join(', ');
                              return Material(
                                color: cardBg,
                                borderRadius: BorderRadius.circular(16),
                                child: InkWell(
                                  borderRadius: BorderRadius.circular(16),
                                  onTap: () {
                                    Navigator.of(context).push(MaterialPageRoute<void>(
                                      builder: (_) => _BillerDetailsPage(
                                        category: widget.category,
                                        biller: biller,
                                        repository: widget.repository,
                                      ),
                                    ));
                                  },
                                  child: Container(
                                    padding: const EdgeInsets.all(14),
                                    decoration: BoxDecoration(
                                      borderRadius: BorderRadius.circular(16),
                                      border: Border.all(color: borderCol),
                                    ),
                                    child: Row(
                                      children: [
                                        CircleAvatar(
                                          radius: 22,
                                          backgroundColor: widget.category.color.withValues(alpha: 0.14),
                                          child: Icon(widget.category.icon, color: widget.category.color, size: 22),
                                        ),
                                        const SizedBox(width: 14),
                                        Expanded(
                                          child: Column(
                                            crossAxisAlignment: CrossAxisAlignment.start,
                                            children: [
                                              Text(
                                                biller['name']?.toString() ?? '',
                                                style: const TextStyle(fontWeight: FontWeight.bold, fontSize: 14.5),
                                              ),
                                              const SizedBox(height: 3),
                                              Text(
                                                billerStates == 'ALL' ? 'Pan India' : billerStates,
                                                style: TextStyle(fontSize: 12, color: AppColors.secondaryText(context)),
                                              ),
                                            ],
                                          ),
                                        ),
                                        const Icon(Icons.chevron_right_rounded),
                                      ],
                                    ),
                                  ),
                                ),
                              );
                            },
                          ),
          ),
        ],
      ),
    );
  }
}

// ============================================================================
// FLOW 2B: DYNAMIC CUSTOMER FORM ENGINE + BILL / BOOKING VERIFICATION + PAY
// ============================================================================
class _BillerDetailsPage extends StatefulWidget {
  final _CategoryMeta category;
  final Map<String, dynamic> biller;
  final BbpsRepository repository;

  const _BillerDetailsPage({
    required this.category,
    required this.biller,
    required this.repository,
  });

  @override
  State<_BillerDetailsPage> createState() => _BillerDetailsPageState();
}

class _BillerDetailsPageState extends State<_BillerDetailsPage> {
  final Map<String, TextEditingController> _fieldCtrls = {};
  final _amountCtrl = TextEditingController();
  final _nicknameCtrl = TextEditingController();

  bool _busy = false;
  bool _savingBiller = false;
  bool _customerConfirmed = false;
  String? _error;
  String? _saveNotice;
  Map<String, dynamic>? _customerLookup;
  Map<String, dynamic>? _fetchedBill;
  List<Map<String, dynamic>> _plans = [];
  String? _selectedPlanId;

  List<Map<String, dynamic>> get _fields =>
      (widget.biller['fields'] as List? ?? []).map((f) => Map<String, dynamic>.from(f as Map)).toList();

  bool get _isPlanCategory => widget.category.id == 'DTH' || widget.category.id == 'DATA_CARD';

  @override
  void initState() {
    super.initState();
    if (_isPlanCategory) {
      _loadPlans();
    } else if (widget.category.id == 'FASTAG') {
      _amountCtrl.text = '500';
    }
  }

  @override
  void dispose() {
    for (final c in _fieldCtrls.values) {
      c.dispose();
    }
    _amountCtrl.dispose();
    _nicknameCtrl.dispose();
    super.dispose();
  }

  TextEditingController _ctrlFor(String key) =>
      _fieldCtrls.putIfAbsent(key, () => TextEditingController());

  Future<void> _loadPlans() async {
    try {
      final res = await widget.repository.getRechargePlans(
        operator: widget.biller['id'].toString(),
        rechargeType: widget.category.id,
      );
      final plans = (res['plans'] as List? ?? []).map((e) => Map<String, dynamic>.from(e as Map)).toList();
      if (!mounted) return;
      setState(() {
        _plans = plans;
        _selectedPlanId = plans.isNotEmpty ? plans.first['id'].toString() : null;
      });
    } catch (_) {}
  }

  Map<String, dynamic> _collectParams() {
    final params = <String, dynamic>{};
    for (final f in _fields) {
      final k = f['key'].toString();
      final val = _ctrlFor(k).text.trim();
      if (val.isNotEmpty) params[k] = val;
    }
    return params;
  }

  String _primaryAccountRef(Map<String, dynamic> params) =>
      params['consumerNumber']?.toString() ?? (params.values.isNotEmpty ? params.values.first.toString() : '');

  bool _validateInputsLocally(Map<String, dynamic> params) {
    for (final f in _fields) {
      final key = f['key'].toString();
      final label = f['label'].toString();
      final required = f['required'] == true;
      final val = (params[key] ?? '').toString().trim();
      if (required && val.isEmpty) {
        setState(() => _error = 'Please enter $label.');
        return false;
      }
      final pattern = f['pattern']?.toString();
      if (val.isNotEmpty && pattern != null && pattern.isNotEmpty) {
        try {
          if (!RegExp(pattern).hasMatch(val)) {
            setState(() => _error = 'Invalid $label format (${f['placeholder'] ?? 'check value'}).');
            return false;
          }
        } catch (_) {}
      }
    }
    return true;
  }

  Future<void> _saveCurrentBiller() async {
    final params = _collectParams();
    if (!_validateInputsLocally(params)) return;
    final accountRef = _primaryAccountRef(params);

    setState(() {
      _savingBiller = true;
      _saveNotice = null;
      _error = null;
    });

    try {
      await widget.repository.saveBiller(
        category: widget.category.id,
        billerId: widget.biller['id'].toString(),
        billerName: widget.biller['name'].toString(),
        accountReference: accountRef,
        customerParams: params,
        nickname: _nicknameCtrl.text.trim().isNotEmpty ? _nicknameCtrl.text.trim() : widget.biller['name'].toString(),
      );
      if (mounted) setState(() => _saveNotice = 'Saved to Saved Billers');
    } catch (e) {
      if (mounted) setState(() => _error = _cleanErr(e));
    } finally {
      if (mounted) setState(() => _savingBiller = false);
    }
  }

  Future<void> _fetchCustomerDetails() async {
    final params = _collectParams();
    if (!_validateInputsLocally(params)) return;
    final accountRef = _primaryAccountRef(params);
    final billerId = widget.biller['id'].toString();

    setState(() {
      _busy = true;
      _error = null;
      _customerLookup = null;
      _customerConfirmed = false;
      _fetchedBill = null;
    });

    try {
      final lookup = await widget.repository.validateCustomer({
        'category': widget.category.id,
        'billerId': billerId,
        'accountReference': accountRef,
        'customerParams': params,
      });
      if (!mounted) return;
      setState(() => _customerLookup = lookup);
    } catch (e) {
      if (mounted) setState(() => _error = _cleanErr(e));
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  Future<void> _confirmCustomerAndProceed() async {
    if (_customerLookup == null) return;
    setState(() {
      _customerConfirmed = true;
      _error = null;
    });

    if (_isPlanCategory) {
      return;
    }

    final params = _collectParams();
    final accountRef = _primaryAccountRef(params);
    final billerId = widget.biller['id'].toString();

    setState(() => _busy = true);
    try {
      final customRupees = double.tryParse(_amountCtrl.text.trim());
      final customAmountPaise =
          ((widget.category.id == 'FASTAG' || widget.category.id == 'CREDIT_CARD') &&
                  customRupees != null &&
                  customRupees >= 10)
              ? (customRupees * 100).round()
              : null;

      final bill = await widget.repository.fetchBill({
        'category': widget.category.id,
        'billerId': billerId,
        'accountReference': accountRef,
        'customerParams': params,
        if (customAmountPaise != null) 'customAmountPaise': customAmountPaise,
      });

      if (!mounted) return;
      setState(() => _fetchedBill = bill);
    } catch (e) {
      if (mounted) {
        setState(() {
          _customerConfirmed = false;
          _error = _cleanErr(e);
        });
      }
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  Future<void> _payPlanCategory() async {
    if (!_customerConfirmed || _customerLookup == null) return;
    final params = _collectParams();
    final accountRef = _primaryAccountRef(params);
    final billerId = widget.biller['id'].toString();
    final customRupees = double.tryParse(_amountCtrl.text.trim());

    Map<String, dynamic>? pickedPlan;
    for (final p in _plans) {
      if (p['id'].toString() == _selectedPlanId) {
        pickedPlan = p;
        break;
      }
    }
    final amountPaise = (customRupees != null && customRupees >= 1)
        ? (customRupees * 100).round()
        : ((pickedPlan?['amountPaise'] as num?)?.toInt() ?? 29900);

    await _showUpiCheckoutBottomSheet(
      context: context,
      repository: widget.repository,
      billerName: widget.biller['name'].toString(),
      accountReference: _customerLookup!['maskedAccountRef']?.toString() ?? accountRef,
      summarySubtitle: pickedPlan != null && (customRupees == null || customRupees < 1)
          ? '${pickedPlan['name']} • ${pickedPlan['validity'] ?? ''}'
          : '${widget.category.name} Direct Top-up',
      amountPaise: amountPaise,
      payload: {
        'category': widget.category.id,
        'billerId': billerId,
        'operator': billerId,
        'accountReference': accountRef,
        'rechargeType': widget.category.id,
        'amountPaise': amountPaise,
        if (pickedPlan != null && (customRupees == null || customRupees < 1)) 'planId': pickedPlan['id'],
        'customerParams': params,
      },
    );
  }

  Future<void> _payFetchedBill() async {
    final bill = _fetchedBill;
    if (bill == null || !_customerConfirmed) return;
    final params = _collectParams();
    final accountRef = _primaryAccountRef(params);
    final customRupees = double.tryParse(_amountCtrl.text.trim());
    final isOverride = (widget.category.id == 'FASTAG' || widget.category.id == 'CREDIT_CARD') &&
        customRupees != null &&
        customRupees >= 10;
    final payablePaise = isOverride
        ? (customRupees * 100).round()
        : ((bill['amountPaise'] as num?)?.toInt() ?? 0);

    await _showUpiCheckoutBottomSheet(
      context: context,
      repository: widget.repository,
      billerName: bill['billerName']?.toString() ?? widget.biller['name'].toString(),
      accountReference: bill['consumerNumber']?.toString() ?? accountRef,
      summarySubtitle: 'Bill #${bill['billNumber']} • Due ${bill['dueDate']}',
      amountPaise: payablePaise,
      payload: {
        'category': widget.category.id,
        'billerId': widget.biller['id'].toString(),
        'quoteId': bill['quoteId'],
        'accountReference': accountRef,
        'customerParams': params,
        if (isOverride) 'customAmountPaise': payablePaise,
      },
    );
  }

  @override
  Widget build(BuildContext context) {
    final isDark = Theme.of(context).brightness == Brightness.dark;
    final cardBg = isDark ? AppColors.darkSurfaceCard : Colors.white;
    final borderCol = isDark ? AppColors.darkBorder : AppColors.border;
    final isFastag = widget.category.id == 'FASTAG';
    final isCreditCard = widget.category.id == 'CREDIT_CARD';
    final isLpg = widget.category.id == 'LPG_GAS';

    final lookupLpgInfo = _customerLookup?['lpgBookingInfo'] as Map?;
    final lookupFastagInfo = _customerLookup?['fastagAccountInfo'] as Map?;
    final lookupDthInfo = _customerLookup?['dthAccountInfo'] as Map?;
    final nameSupported = _customerLookup?['nameVerificationSupported'] != false && _customerLookup?['customerName'] != null;

    return Scaffold(
      backgroundColor: AppColors.surfaceBackground(context),
      appBar: AppBar(
        title: Text(widget.category.name, style: const TextStyle(fontWeight: FontWeight.bold, fontSize: 18)),
        elevation: 0,
      ),
      body: ListView(
        padding: const EdgeInsets.fromLTRB(16, 12, 16, 32),
        children: [
          // Selected Biller Header
          Container(
            padding: const EdgeInsets.all(14),
            decoration: BoxDecoration(
              color: cardBg,
              borderRadius: BorderRadius.circular(16),
              border: Border.all(color: borderCol),
            ),
            child: Row(
              children: [
                CircleAvatar(
                  radius: 22,
                  backgroundColor: widget.category.color.withValues(alpha: 0.14),
                  child: Icon(widget.category.icon, color: widget.category.color, size: 22),
                ),
                const SizedBox(width: 12),
                Expanded(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Text(
                        widget.biller['name']?.toString() ?? '',
                        style: const TextStyle(fontWeight: FontWeight.bold, fontSize: 14.5),
                      ),
                      const SizedBox(height: 2),
                      Text(
                        (widget.biller['states'] as List? ?? []).join(', ') == 'ALL'
                            ? 'Bharat BillPay Verified Biller'
                            : (widget.biller['states'] as List? ?? []).join(', '),
                        style: TextStyle(fontSize: 12, color: AppColors.secondaryText(context)),
                      ),
                    ],
                  ),
                ),
                TextButton(
                  onPressed: () => Navigator.of(context).pop(),
                  child: const Text('Change', style: TextStyle(fontWeight: FontWeight.bold)),
                ),
              ],
            ),
          ),

          const SizedBox(height: 16),

          // Step 1: Dynamic Biller Customer Identification Form
          Container(
            padding: const EdgeInsets.all(16),
            decoration: BoxDecoration(
              color: cardBg,
              borderRadius: BorderRadius.circular(16),
              border: Border.all(color: borderCol),
            ),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                const Text('Enter Customer Identification Details', style: TextStyle(fontWeight: FontWeight.bold, fontSize: 14.5)),
                const SizedBox(height: 14),
                for (final f in _fields) ...[
                  TextField(
                    controller: _ctrlFor(f['key'].toString()),
                    keyboardType: f['type'] == 'tel' ? TextInputType.phone : TextInputType.text,
                    onChanged: (_) {
                      if (_customerLookup != null || _customerConfirmed || _fetchedBill != null || _error != null) {
                        setState(() {
                          _customerLookup = null;
                          _customerConfirmed = false;
                          _fetchedBill = null;
                          _error = null;
                        });
                      }
                    },
                    decoration: InputDecoration(
                      labelText: '${f['label']}${f['required'] == true ? ' *' : ''}',
                      hintText: f['placeholder']?.toString(),
                      helperText: f['placeholder'] != null ? 'Format: ${f['placeholder']}' : null,
                      border: OutlineInputBorder(borderRadius: BorderRadius.circular(12)),
                    ),
                  ),
                  const SizedBox(height: 14),
                ],

                if (_error != null) ...[
                  _ErrorBanner(message: _error!),
                  const SizedBox(height: 12),
                ],

                SizedBox(
                  width: double.infinity,
                  height: 48,
                  child: FilledButton.icon(
                    onPressed: _busy ? null : _fetchCustomerDetails,
                    icon: _busy
                        ? const SizedBox(
                            width: 18,
                            height: 18,
                            child: CircularProgressIndicator(strokeWidth: 2.2, color: Colors.white),
                          )
                        : const Icon(Icons.person_search_rounded, size: 20),
                    label: Text(
                      _busy ? 'Verifying with Provider...' : 'Fetch Customer Details',
                      style: const TextStyle(fontWeight: FontWeight.bold, fontSize: 15),
                    ),
                    style: FilledButton.styleFrom(
                      backgroundColor: AppColors.brandBlue,
                      shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(12)),
                    ),
                  ),
                ),

                const SizedBox(height: 12),
                Row(
                  children: [
                    Expanded(
                      child: TextField(
                        controller: _nicknameCtrl,
                        decoration: InputDecoration(
                          isDense: true,
                          hintText: 'Save nickname (e.g. Home)',
                          border: OutlineInputBorder(borderRadius: BorderRadius.circular(10)),
                        ),
                      ),
                    ),
                    const SizedBox(width: 8),
                    OutlinedButton.icon(
                      onPressed: _savingBiller ? null : _saveCurrentBiller,
                      icon: const Icon(Icons.bookmark_add_outlined, size: 16),
                      label: Text(_savingBiller ? '...' : 'Save'),
                    ),
                  ],
                ),
                if (_saveNotice != null) ...[
                  const SizedBox(height: 6),
                  Text(_saveNotice!, style: const TextStyle(fontSize: 12, color: AppColors.success, fontWeight: FontWeight.w600)),
                ],
              ],
            ),
          ),

          // Step 2: Real-Time Customer Identification Verification & Confirmation Card
          if (_customerLookup != null) ...[
            const SizedBox(height: 16),
            Container(
              padding: const EdgeInsets.all(16),
              decoration: BoxDecoration(
                color: cardBg,
                borderRadius: BorderRadius.circular(18),
                border: Border.all(color: AppColors.brandBlue.withValues(alpha: 0.5), width: 1.5),
              ),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Row(
                    mainAxisAlignment: MainAxisAlignment.spaceBetween,
                    children: [
                      const Row(
                        children: [
                          Icon(Icons.verified_user_rounded, color: AppColors.brandBlue, size: 20),
                          SizedBox(width: 8),
                          Text('Customer Identification', style: TextStyle(fontWeight: FontWeight.bold, fontSize: 15)),
                        ],
                      ),
                      Container(
                        padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 3),
                        decoration: BoxDecoration(
                          color: AppColors.brandBlue.withValues(alpha: 0.12),
                          borderRadius: BorderRadius.circular(8),
                        ),
                        child: Text(
                          _customerLookup!['connectionStatus']?.toString() ?? 'VERIFIED',
                          style: const TextStyle(fontSize: 10.5, fontWeight: FontWeight.w800, color: AppColors.brandBlue),
                        ),
                      ),
                    ],
                  ),
                  const SizedBox(height: 12),
                  if (nameSupported)
                    _BillDetailRow(
                      label: 'Customer Name',
                      value: _customerLookup!['customerName'].toString(),
                    )
                  else
                    Container(
                      margin: const EdgeInsets.only(bottom: 10),
                      padding: const EdgeInsets.all(10),
                      decoration: BoxDecoration(
                        color: AppColors.warning.withValues(alpha: 0.12),
                        borderRadius: BorderRadius.circular(10),
                        border: Border.all(color: AppColors.warning.withValues(alpha: 0.4)),
                      ),
                      child: Text(
                        _customerLookup!['verificationMessage']?.toString() ??
                            'Customer name verification is not supported by this provider. Please verify your account details before continuing.',
                        style: const TextStyle(fontSize: 12, fontWeight: FontWeight.w600),
                      ),
                    ),
                  _BillDetailRow(
                    label: 'Masked Account ID',
                    value: _customerLookup!['maskedAccountRef']?.toString() ?? '-',
                  ),
                  _BillDetailRow(label: 'Provider / Biller', value: _customerLookup!['billerName']?.toString() ?? '-'),
                  if (_customerLookup!['billingAddress'] != null)
                    _BillDetailRow(label: 'Service Address', value: _customerLookup!['billingAddress'].toString()),
                  if (lookupLpgInfo != null) ...[
                    _BillDetailRow(label: 'Cylinder Type', value: lookupLpgInfo['cylinderType']?.toString() ?? '-'),
                    _BillDetailRow(label: 'Distributor', value: lookupLpgInfo['distributorName']?.toString() ?? '-'),
                    _BillDetailRow(label: 'Estimated Delivery', value: lookupLpgInfo['estimatedDelivery']?.toString() ?? '-'),
                  ],
                  if (lookupFastagInfo != null) ...[
                    _BillDetailRow(label: 'Tag Status', value: '${lookupFastagInfo['tagStatus']} (${lookupFastagInfo['vehicleClass']})'),
                    _BillDetailRow(label: 'Tag Balance', value: _formatRupees(lookupFastagInfo['currentBalancePaise'])),
                  ],
                  if (lookupDthInfo != null) ...[
                    _BillDetailRow(label: 'Current Pack', value: '${lookupDthInfo['currentPack']} (${lookupDthInfo['accountStatus']})'),
                    _BillDetailRow(label: 'Next Due Date', value: lookupDthInfo['nextRechargeDate']?.toString() ?? '-'),
                  ],
                  if (!_customerConfirmed) ...[
                    const Divider(height: 22),
                    Text(
                      isLpg
                          ? 'Is this your LPG Gas connection?'
                          : 'Is this your account? Please confirm to continue.',
                      style: const TextStyle(fontWeight: FontWeight.bold, fontSize: 14),
                    ),
                    const SizedBox(height: 12),
                    Row(
                      children: [
                        Expanded(
                          child: OutlinedButton(
                            onPressed: _busy
                                ? null
                                : () => setState(() {
                                      _customerLookup = null;
                                      _customerConfirmed = false;
                                      _fetchedBill = null;
                                    }),
                            child: const Text('No, Change Details', style: TextStyle(fontWeight: FontWeight.bold, fontSize: 12.5)),
                          ),
                        ),
                        const SizedBox(width: 10),
                        Expanded(
                          child: FilledButton(
                            onPressed: _busy ? null : _confirmCustomerAndProceed,
                            style: FilledButton.styleFrom(backgroundColor: AppColors.success),
                            child: const Text('Yes, Continue', style: TextStyle(fontWeight: FontWeight.bold, fontSize: 13)),
                          ),
                        ),
                      ],
                    ),
                  ],
                ],
              ),
            ),
          ],

          // Step 3A: DTH / Data Card Plans (Shown ONLY after customer confirmation)
          if (_customerConfirmed && _isPlanCategory) ...[
            const SizedBox(height: 16),
            Container(
              padding: const EdgeInsets.all(16),
              decoration: BoxDecoration(
                color: cardBg,
                borderRadius: BorderRadius.circular(18),
                border: Border.all(color: borderCol),
              ),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text('Select ${widget.category.name} Plan', style: const TextStyle(fontWeight: FontWeight.bold, fontSize: 15)),
                  const SizedBox(height: 10),
                  Wrap(
                    spacing: 8,
                    children: ['200', '500', '1000', '2000'].map((amt) {
                      return ActionChip(
                        label: Text('₹$amt', style: const TextStyle(fontWeight: FontWeight.bold)),
                        onPressed: () => setState(() => _amountCtrl.text = amt),
                      );
                    }).toList(),
                  ),
                  const SizedBox(height: 10),
                  TextField(
                    controller: _amountCtrl,
                    keyboardType: TextInputType.number,
                    decoration: InputDecoration(
                      labelText: 'Custom Amount (leave blank to use pack)',
                      prefixText: '₹ ',
                      border: OutlineInputBorder(borderRadius: BorderRadius.circular(12)),
                    ),
                  ),
                  const SizedBox(height: 12),
                  for (final p in _plans)
                    Card(
                      elevation: 0,
                      margin: const EdgeInsets.only(bottom: 8),
                      shape: RoundedRectangleBorder(
                        borderRadius: BorderRadius.circular(12),
                        side: BorderSide(
                          color: _selectedPlanId == p['id'].toString() ? AppColors.brandBlue : borderCol,
                          width: _selectedPlanId == p['id'].toString() ? 1.5 : 1,
                        ),
                      ),
                      child: RadioListTile<String>(
                        value: p['id'].toString(),
                        groupValue: _selectedPlanId,
                        onChanged: (v) => setState(() {
                          _selectedPlanId = v;
                          _amountCtrl.clear();
                        }),
                        title: Text(
                          '${p['name']} • ${_formatRupees(p['amountPaise'])}',
                          style: const TextStyle(fontWeight: FontWeight.bold, fontSize: 13.5),
                        ),
                        subtitle: Text('${p['validity'] ?? ''} • ${p['benefits'] ?? p['totalData'] ?? ''}', style: const TextStyle(fontSize: 12)),
                      ),
                    ),
                  const SizedBox(height: 12),
                  SizedBox(
                    width: double.infinity,
                    height: 48,
                    child: FilledButton(
                      onPressed: _payPlanCategory,
                      style: FilledButton.styleFrom(backgroundColor: AppColors.success),
                      child: const Text('Proceed to UPI Payment', style: TextStyle(fontWeight: FontWeight.bold, fontSize: 15)),
                    ),
                  ),
                ],
              ),
            ),
          ],

          // Step 3B: Verified Bill / Booking Summary Card (Shown ONLY after customer confirmation)
          if (_customerConfirmed && _fetchedBill != null) ...[
            const SizedBox(height: 16),
            Container(
              padding: const EdgeInsets.all(16),
              decoration: BoxDecoration(
                color: cardBg,
                borderRadius: BorderRadius.circular(18),
                border: Border.all(color: AppColors.success.withValues(alpha: 0.55), width: 1.5),
              ),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Row(
                    mainAxisAlignment: MainAxisAlignment.spaceBetween,
                    children: [
                      Row(
                        children: [
                          const Icon(Icons.check_circle_rounded, color: AppColors.success, size: 20),
                          const SizedBox(width: 8),
                          Text(
                            isLpg ? 'Cylinder Booking Ready' : 'Outstanding Bill Retrieved',
                            style: const TextStyle(fontWeight: FontWeight.bold, fontSize: 15),
                          ),
                        ],
                      ),
                      Container(
                        padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 3),
                        decoration: BoxDecoration(
                          color: AppColors.success.withValues(alpha: 0.12),
                          borderRadius: BorderRadius.circular(8),
                        ),
                        child: const Text(
                          'BBPS VERIFIED',
                          style: TextStyle(fontSize: 10.5, fontWeight: FontWeight.w800, color: AppColors.success),
                        ),
                      ),
                    ],
                  ),
                  const SizedBox(height: 14),
                  _BillDetailRow(label: 'Bill Number', value: _fetchedBill!['billNumber']?.toString() ?? '-'),
                  if (_fetchedBill!['billingPeriod'] != null)
                    _BillDetailRow(label: 'Billing Period', value: _fetchedBill!['billingPeriod'].toString()),
                  _BillDetailRow(label: 'Due Date', value: _fetchedBill!['dueDate']?.toString() ?? '-'),
                  if (isFastag || isCreditCard) ...[
                    const SizedBox(height: 10),
                    Wrap(
                      spacing: 8,
                      children: ['500', '1000', '2000', '5000'].map((amt) {
                        return ActionChip(
                          label: Text('₹$amt', style: const TextStyle(fontWeight: FontWeight.bold)),
                          onPressed: () => setState(() => _amountCtrl.text = amt),
                        );
                      }).toList(),
                    ),
                    const SizedBox(height: 8),
                    TextField(
                      controller: _amountCtrl,
                      keyboardType: TextInputType.number,
                      onChanged: (_) => setState(() {}),
                      decoration: InputDecoration(
                        labelText: isFastag ? 'Recharge Amount (₹)' : 'Custom Pay Amount (₹)',
                        prefixText: '₹ ',
                        border: OutlineInputBorder(borderRadius: BorderRadius.circular(12)),
                      ),
                    ),
                  ],
                  const SizedBox(height: 6),
                  _BillDetailRow(label: 'Convenience Fee', value: '₹0.00 (Zero Fee)'),
                  const Divider(height: 22),
                  Row(
                    mainAxisAlignment: MainAxisAlignment.spaceBetween,
                    children: [
                      const Text('Total Payable', style: TextStyle(fontWeight: FontWeight.bold, fontSize: 15)),
                      Text(
                        (isFastag || isCreditCard) && (double.tryParse(_amountCtrl.text.trim()) ?? 0) >= 10
                            ? '₹${double.parse(_amountCtrl.text.trim()).toStringAsFixed(2)}'
                            : _formatRupees(_fetchedBill!['outstandingAmountPaise'] ?? _fetchedBill!['amountPaise']),
                        style: const TextStyle(fontWeight: FontWeight.w900, fontSize: 22, color: AppColors.brandBlue),
                      ),
                    ],
                  ),
                  const SizedBox(height: 16),
                  SizedBox(
                    width: double.infinity,
                    height: 50,
                    child: FilledButton(
                      onPressed: _payFetchedBill,
                      style: FilledButton.styleFrom(
                        backgroundColor: AppColors.success,
                        shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(12)),
                      ),
                      child: Text(
                        isLpg ? 'Book Cylinder & Pay via UPI' : 'Proceed to Pay via UPI',
                        style: const TextStyle(fontWeight: FontWeight.bold, fontSize: 15.5),
                      ),
                    ),
                  ),
                ],
              ),
            ),
          ],
        ],
      ),
    );
  }
}

// ============================================================================
// SHARED PHONEPE-STYLE UPI CHECKOUT SHEET & RECEIPT MODAL
// ============================================================================
Future<void> _showUpiCheckoutBottomSheet({
  required BuildContext context,
  required BbpsRepository repository,
  required String billerName,
  required String accountReference,
  required String summarySubtitle,
  required int amountPaise,
  required Map<String, dynamic> payload,
}) async {
  String selectedApp = 'UPI_GPAY';
  bool submitting = false;
  String? errorMsg;

  await showModalBottomSheet<void>(
    context: context,
    isScrollControlled: true,
    shape: const RoundedRectangleBorder(borderRadius: BorderRadius.vertical(top: Radius.circular(22))),
    builder: (sheetCtx) {
      return StatefulBuilder(
        builder: (ctx, setSheetState) {
          Future<void> startPayment() async {
            setSheetState(() {
              submitting = true;
              errorMsg = null;
            });

            try {
              final idemKey = 'enx_${DateTime.now().millisecondsSinceEpoch}_${payload['billerId'] ?? 'bbps'}';
              final initiated = await repository.initiatePayment({
                ...payload,
                'paymentMethod': selectedApp,
                'idempotencyKey': idemKey,
              });
              final tx = Map<String, dynamic>.from(initiated['transaction'] as Map);
              final payment = Map<String, dynamic>.from(initiated['payment'] as Map);
              final isSim = payment['_simulated'] == true || payment['key_id'] == null;

              if (isSim) {
                if (sheetCtx.mounted) Navigator.pop(sheetCtx);
                if (context.mounted) {
                  await _showSandboxVerificationSheet(
                    context: context,
                    repository: repository,
                    transactionId: tx['id'].toString(),
                    orderId: payment['order_id'].toString(),
                    billerName: billerName,
                    amountPaise: amountPaise,
                  );
                }
                return;
              }

              RazorpayCheckout.open(
                options: {
                  'key': payment['key_id'],
                  'amount': payment['amount'],
                  'currency': payment['currency'] ?? 'INR',
                  'name': 'ENX Money',
                  'description': tx['billerName'] ?? billerName,
                  'order_id': payment['order_id'],
                  'method': 'upi',
                  'notes': {
                    'preferred_upi_app': selectedApp,
                    'bbps_tx_id': tx['id'].toString(),
                  },
                },
                onSuccess: (RzpSuccess resp) async {
                  try {
                    final verified = await repository.verifyPayment(
                      transactionId: tx['id'].toString(),
                      orderId: resp.orderId ?? payment['order_id'].toString(),
                      paymentId: resp.paymentId ?? '',
                      signature: resp.signature ?? '',
                    );
                    if (sheetCtx.mounted) Navigator.pop(sheetCtx);
                    if (context.mounted) {
                      final verifiedTx = Map<String, dynamic>.from(verified['transaction'] as Map);
                      await _showPaymentResultDialog(context, verifiedTx, repository);
                    }
                  } catch (e) {
                    if (sheetCtx.mounted) {
                      setSheetState(() {
                        submitting = false;
                        errorMsg = _cleanErr(e);
                      });
                    }
                  }
                },
                onError: (RzpError err) async {
                  try {
                    await repository.cancelPayment(
                      transactionId: tx['id'].toString(),
                      orderId: payment['order_id'].toString(),
                      reason: err.message ?? 'Payment cancelled or failed',
                    );
                  } catch (_) {}
                  if (sheetCtx.mounted) {
                    setSheetState(() {
                      submitting = false;
                      errorMsg = err.message ?? 'Payment cancelled';
                    });
                  }
                },
              );
            } catch (e) {
              if (sheetCtx.mounted) {
                setSheetState(() {
                  submitting = false;
                  errorMsg = _cleanErr(e);
                });
              }
            }
          }

          return Padding(
            padding: EdgeInsets.fromLTRB(20, 16, 20, MediaQuery.of(ctx).viewInsets.bottom + 24),
            child: Column(
              mainAxisSize: MainAxisSize.min,
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Center(
                  child: Container(
                    width: 40,
                    height: 4,
                    decoration: BoxDecoration(color: Colors.grey.shade400, borderRadius: BorderRadius.circular(4)),
                  ),
                ),
                const SizedBox(height: 16),
                Row(
                  mainAxisAlignment: MainAxisAlignment.spaceBetween,
                  children: [
                    Expanded(
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Text(billerName, style: const TextStyle(fontWeight: FontWeight.bold, fontSize: 16)),
                          const SizedBox(height: 2),
                          Text('$accountReference • $summarySubtitle', style: TextStyle(fontSize: 12, color: AppColors.secondaryText(context))),
                        ],
                      ),
                    ),
                    Text(
                      _formatRupees(amountPaise),
                      style: const TextStyle(fontWeight: FontWeight.w900, fontSize: 20, color: AppColors.brandBlue),
                    ),
                  ],
                ),
                const SizedBox(height: 10),
                const Row(
                  mainAxisAlignment: MainAxisAlignment.spaceBetween,
                  children: [
                    Text('ENX Money Convenience Fee', style: TextStyle(fontSize: 12, color: AppColors.success, fontWeight: FontWeight.w600)),
                    Text('₹0.00 (Zero Fee)', style: TextStyle(fontSize: 12, color: AppColors.success, fontWeight: FontWeight.w700)),
                  ],
                ),
                const Divider(height: 22),
                const Text('Pay Using UPI App', style: TextStyle(fontWeight: FontWeight.bold, fontSize: 14)),
                const SizedBox(height: 10),
                for (final app in const [
                  {'id': 'UPI_GPAY', 'label': 'Google Pay', 'sub': 'UPI • Fast Checkout', 'icon': Icons.g_mobiledata_rounded, 'color': Color(0xFF4285F4)},
                  {'id': 'UPI_PHONEPE', 'label': 'PhonePe', 'sub': 'UPI • Instant Pay', 'icon': Icons.account_balance_wallet_rounded, 'color': Color(0xFF5F259F)},
                  {'id': 'UPI_PAYTM', 'label': 'Paytm', 'sub': 'UPI • Wallet & Bank', 'icon': Icons.payments_rounded, 'color': Color(0xFF00BAF2)},
                  {'id': 'UPI_OTHER', 'label': 'Other UPI Apps / ID', 'sub': 'BHIM, CRED, Amazon Pay, UPI ID', 'icon': Icons.qr_code_rounded, 'color': Color(0xFF475569)},
                ])
                  RadioListTile<String>(
                    dense: true,
                    contentPadding: EdgeInsets.zero,
                    value: app['id'] as String,
                    groupValue: selectedApp,
                    onChanged: submitting ? null : (v) => setSheetState(() => selectedApp = v ?? 'UPI_GPAY'),
                    secondary: CircleAvatar(
                      radius: 18,
                      backgroundColor: (app['color'] as Color).withValues(alpha: 0.14),
                      child: Icon(app['icon'] as IconData, color: app['color'] as Color, size: 20),
                    ),
                    title: Text(app['label'] as String, style: const TextStyle(fontWeight: FontWeight.w700, fontSize: 14)),
                    subtitle: Text(app['sub'] as String, style: const TextStyle(fontSize: 11.5)),
                  ),
                if (errorMsg != null) ...[
                  const SizedBox(height: 8),
                  _ErrorBanner(message: errorMsg!),
                ],
                const SizedBox(height: 16),
                SizedBox(
                  width: double.infinity,
                  height: 50,
                  child: FilledButton(
                    onPressed: submitting ? null : startPayment,
                    style: FilledButton.styleFrom(
                      backgroundColor: AppColors.brandBlue,
                      shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(14)),
                    ),
                    child: submitting
                        ? const SizedBox(width: 22, height: 22, child: CircularProgressIndicator(strokeWidth: 2.2, color: Colors.white))
                        : Text('Pay ${_formatRupees(amountPaise)}', style: const TextStyle(fontWeight: FontWeight.bold, fontSize: 15.5)),
                  ),
                ),
              ],
            ),
          );
        },
      );
    },
  );
}

Future<void> _showSandboxVerificationSheet({
  required BuildContext context,
  required BbpsRepository repository,
  required String transactionId,
  required String orderId,
  required String billerName,
  required int amountPaise,
}) async {
  await showModalBottomSheet<void>(
    context: context,
    shape: const RoundedRectangleBorder(borderRadius: BorderRadius.vertical(top: Radius.circular(20))),
    builder: (ctx) => Padding(
      padding: const EdgeInsets.all(20),
      child: Column(
        mainAxisSize: MainAxisSize.min,
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Text('Verify Sandbox Payment • $billerName', style: const TextStyle(fontSize: 16, fontWeight: FontWeight.bold)),
          const SizedBox(height: 6),
          Text('Amount: ${_formatRupees(amountPaise)}\nOrder: $orderId\nServer verification will run before BBPS settlement.'),
          const SizedBox(height: 16),
          SizedBox(
            width: double.infinity,
            height: 46,
            child: FilledButton(
              onPressed: () async {
                final res = await repository.sandboxSimulatePayment(transactionId: transactionId, orderId: orderId);
                if (ctx.mounted) Navigator.pop(ctx);
                if (context.mounted) {
                  final tx = Map<String, dynamic>.from(res['transaction'] as Map);
                  await _showPaymentResultDialog(context, tx, repository);
                }
              },
              child: const Text('Verify & Complete Payment'),
            ),
          ),
          const SizedBox(height: 8),
          SizedBox(
            width: double.infinity,
            height: 44,
            child: OutlinedButton(
              onPressed: () async {
                await repository.cancelPayment(transactionId: transactionId, orderId: orderId);
                if (ctx.mounted) Navigator.pop(ctx);
              },
              child: const Text('Cancel Payment'),
            ),
          ),
        ],
      ),
    ),
  );
}

Future<void> _showPaymentResultDialog(
  BuildContext context,
  Map<String, dynamic> tx,
  BbpsRepository repository,
) async {
  final status = (tx['status'] ?? 'SUCCESS').toString().toUpperCase();
  final isSuccess = status == 'SUCCESS';
  final col = _statusColor(status);

  await showDialog<void>(
    context: context,
    builder: (dlgCtx) => AlertDialog(
      shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(18)),
      title: Row(
        children: [
          Icon(isSuccess ? Icons.check_circle_rounded : Icons.schedule_rounded, color: col, size: 26),
          const SizedBox(width: 8),
          Expanded(
            child: Text(
              isSuccess ? 'Payment Successful' : 'Payment $status',
              style: const TextStyle(fontWeight: FontWeight.bold, fontSize: 17),
            ),
          ),
        ],
      ),
      content: Column(
        mainAxisSize: MainAxisSize.min,
        children: [
          Text(
            _formatRupees(tx['amountPaise']),
            style: TextStyle(fontSize: 28, fontWeight: FontWeight.w900, color: col),
          ),
          const SizedBox(height: 14),
          _BillDetailRow(label: 'Category', value: tx['category']?.toString() ?? '-'),
          _BillDetailRow(label: 'Biller', value: tx['billerName']?.toString() ?? '-'),
          _BillDetailRow(label: 'Account', value: tx['maskedAccountRef']?.toString() ?? '-'),
          _BillDetailRow(label: 'Convenience Fee', value: '₹0.00'),
          _BillDetailRow(label: 'Status', value: status),
          _BillDetailRow(
            label: 'Ref ID',
            value: tx['providerTxRef']?.toString() ?? tx['gatewayPaymentId']?.toString() ?? tx['id'].toString(),
          ),
        ],
      ),
      actions: [
        TextButton(
          onPressed: () async {
            final ref = tx['providerTxRef']?.toString() ?? tx['id'].toString();
            await Clipboard.setData(ClipboardData(text: ref));
            if (context.mounted) {
              ScaffoldMessenger.of(context).showSnackBar(
                SnackBar(content: Text('Receipt reference $ref copied')),
              );
            }
          },
          child: const Text('Copy Receipt Ref'),
        ),
        TextButton(
          onPressed: () {
            Navigator.pop(dlgCtx);
            Navigator.of(context).push(MaterialPageRoute<void>(
              builder: (_) => _BbpsHistoryPage(repository: repository),
            ));
          },
          child: const Text('History'),
        ),
        FilledButton(
          onPressed: () => Navigator.pop(dlgCtx),
          child: const Text('Done'),
        ),
      ],
    ),
  );
}

// ============================================================================
// TRANSACTION HISTORY PAGE
// ============================================================================
class _BbpsHistoryPage extends StatefulWidget {
  final BbpsRepository repository;

  const _BbpsHistoryPage({required this.repository});

  @override
  State<_BbpsHistoryPage> createState() => _BbpsHistoryPageState();
}

class _BbpsHistoryPageState extends State<_BbpsHistoryPage> {
  String _statusFilter = 'ALL';
  bool _loading = true;
  String? _error;
  List<Map<String, dynamic>> _items = [];

  @override
  void initState() {
    super.initState();
    _load();
  }

  Future<void> _load() async {
    setState(() {
      _loading = true;
      _error = null;
    });
    try {
      final list = await widget.repository.getTransactions(status: _statusFilter);
      if (mounted) setState(() => _items = list);
    } catch (e) {
      if (mounted) setState(() => _error = _cleanErr(e));
    } finally {
      if (mounted) setState(() => _loading = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final isDark = Theme.of(context).brightness == Brightness.dark;
    final cardBg = isDark ? AppColors.darkSurfaceCard : Colors.white;
    final borderCol = isDark ? AppColors.darkBorder : AppColors.border;

    return Scaffold(
      backgroundColor: AppColors.surfaceBackground(context),
      appBar: AppBar(
        title: const Text('Bill Payment History', style: TextStyle(fontWeight: FontWeight.bold, fontSize: 18)),
        elevation: 0,
      ),
      body: Column(
        children: [
          SizedBox(
            height: 46,
            child: ListView(
              scrollDirection: Axis.horizontal,
              padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 4),
              children: ['ALL', 'SUCCESS', 'PROCESSING', 'FAILED', 'REFUNDED'].map((st) {
                return Padding(
                  padding: const EdgeInsets.only(right: 8),
                  child: ChoiceChip(
                    label: Text(st, style: const TextStyle(fontSize: 11.5, fontWeight: FontWeight.w700)),
                    selected: _statusFilter == st,
                    onSelected: (_) {
                      setState(() => _statusFilter = st);
                      _load();
                    },
                  ),
                );
              }).toList(),
            ),
          ),
          Expanded(
            child: _loading
                ? const Center(child: CircularProgressIndicator())
                : _error != null
                    ? Padding(
                        padding: const EdgeInsets.all(20),
                        child: Center(child: _ErrorBanner(message: _error!, onRetry: _load)),
                      )
                    : _items.isEmpty
                        ? RefreshIndicator(
                            onRefresh: _load,
                            child: ListView(
                              children: const [
                                SizedBox(height: 100),
                                Center(child: Text('No bill payment transactions yet.')),
                              ],
                            ),
                          )
                        : RefreshIndicator(
                            onRefresh: _load,
                            child: ListView.separated(
                              padding: const EdgeInsets.fromLTRB(16, 10, 16, 24),
                              itemCount: _items.length,
                              separatorBuilder: (_, __) => const SizedBox(height: 10),
                              itemBuilder: (_, idx) {
                                final tx = _items[idx];
                                final status = (tx['status'] ?? '').toString().toUpperCase();
                                final col = _statusColor(status);
                                return Card(
                                  elevation: 0,
                                  color: cardBg,
                                  shape: RoundedRectangleBorder(
                                    borderRadius: BorderRadius.circular(14),
                                    side: BorderSide(color: borderCol),
                                  ),
                                  child: ListTile(
                                    onTap: () => _showPaymentResultDialog(context, tx, widget.repository),
                                    leading: CircleAvatar(
                                      backgroundColor: col.withValues(alpha: 0.14),
                                      child: Icon(Icons.receipt_long_rounded, color: col, size: 20),
                                    ),
                                    title: Text(
                                      '${tx['billerName']} • ${_formatRupees(tx['amountPaise'])}',
                                      style: const TextStyle(fontWeight: FontWeight.bold, fontSize: 14),
                                    ),
                                    subtitle: Text(
                                      '${tx['maskedAccountRef']} • $status\nRef: ${tx['providerTxRef'] ?? tx['gatewayPaymentId'] ?? 'Pending'}',
                                      style: const TextStyle(fontSize: 12),
                                    ),
                                    isThreeLine: true,
                                    trailing: (status == 'PROCESSING' || status == 'PAYMENT_SUCCESS')
                                        ? TextButton(
                                            onPressed: () async {
                                              await widget.repository.reconcile(tx['id'].toString());
                                              await _load();
                                            },
                                            child: const Text('Reconcile'),
                                          )
                                        : null,
                                  ),
                                );
                              },
                            ),
                          ),
          ),
        ],
      ),
    );
  }
}

class _BillDetailRow extends StatelessWidget {
  final String label;
  final String value;

  const _BillDetailRow({required this.label, required this.value});

  @override
  Widget build(BuildContext context) {
    return Padding(
      padding: const EdgeInsets.symmetric(vertical: 4),
      child: Row(
        crossAxisAlignment: CrossAxisAlignment.start,
        mainAxisAlignment: MainAxisAlignment.spaceBetween,
        children: [
          Text(label, style: TextStyle(fontSize: 12.5, color: AppColors.secondaryText(context))),
          const SizedBox(width: 12),
          Flexible(
            child: Text(
              value,
              textAlign: TextAlign.right,
              style: const TextStyle(fontWeight: FontWeight.w700, fontSize: 12.5),
            ),
          ),
        ],
      ),
    );
  }
}

class _ErrorBanner extends StatelessWidget {
  final String message;
  final VoidCallback? onRetry;

  const _ErrorBanner({required this.message, this.onRetry});

  @override
  Widget build(BuildContext context) {
    return Container(
      padding: const EdgeInsets.all(12),
      decoration: BoxDecoration(
        color: AppColors.error.withValues(alpha: 0.1),
        borderRadius: BorderRadius.circular(12),
        border: Border.all(color: AppColors.error.withValues(alpha: 0.35)),
      ),
      child: Row(
        children: [
          const Icon(Icons.error_outline_rounded, color: AppColors.error, size: 20),
          const SizedBox(width: 10),
          Expanded(
            child: Text(
              message,
              style: const TextStyle(color: AppColors.error, fontSize: 12.5, fontWeight: FontWeight.w600),
            ),
          ),
          if (onRetry != null)
            TextButton(
              onPressed: onRetry,
              child: const Text('Retry', style: TextStyle(fontWeight: FontWeight.bold)),
            ),
        ],
      ),
    );
  }
}
