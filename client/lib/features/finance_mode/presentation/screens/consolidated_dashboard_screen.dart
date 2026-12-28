import 'package:flutter/material.dart';
import '../../../../core/constants/app_colors.dart';
import '../../../../core/utils/currency_formatter.dart';
import '../../../../core/widgets/finance/app_card.dart';
import '../../data/finance_mode_repository.dart';

class ConsolidatedDashboardScreen extends StatefulWidget {
  final Future<Map<String, dynamic>> Function()? loadOverview;

  const ConsolidatedDashboardScreen({
    super.key,
    this.loadOverview,
  });

  @override
  State<ConsolidatedDashboardScreen> createState() =>
      _ConsolidatedDashboardScreenState();
}

class _ConsolidatedDashboardScreenState
    extends State<ConsolidatedDashboardScreen> {
  final _repo = FinanceModeRepository();

  bool _isLoading = true;
  bool _verified = false;

  double _business = 0;
  double _personal = 0;
  double _total = 0;

  @override
  void initState() {
    super.initState();
    _loadOverview();
  }

  Future<void> _loadOverview() async {
    setState(() {
      _isLoading = true;
      _verified = false;
    });

    try {
      final data = await (widget.loadOverview ?? _repo.getConsolidatedOverview)();

      final business = data['businessNetWorth'];
      final personal = data['personalNetWorth'];
      final total = data['totalNetWorth'];

      if (business is! num ||
          personal is! num ||
          total is! num ||
          !business.isFinite ||
          !personal.isFinite ||
          !total.isFinite ||
          data['currency'] != 'INR' ||
          (business + personal - total).abs() > 0.005) {
        throw StateError('Invalid consolidated balance response.');
      }

      if (!mounted) return;

      setState(() {
        _business = business.toDouble();
        _personal = personal.toDouble();
        _total = total.toDouble();
        _verified = true;
        _isLoading = false;
      });
    } catch (_) {
      if (!mounted) return;

      setState(() {
        _verified = false;
        _isLoading = false;
      });
    }
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      backgroundColor: AppColors.surfaceBackground(context),
      appBar: AppBar(
        title: const Text(
          'Consolidated Wealth',
          maxLines: 1,
          overflow: TextOverflow.ellipsis,
        ),
        backgroundColor: AppColors.surfaceBackground(context),
        foregroundColor: AppColors.primaryText(context),
        elevation: 0,
        actions: [
          IconButton(
            icon: const Icon(Icons.refresh),
            tooltip: 'Refresh balances',
            onPressed: _isLoading ? null : _loadOverview,
          ),
          IconButton(
            icon: const Icon(Icons.swap_horiz_rounded),
            tooltip: 'Fund Transfer',
            onPressed: () =>
                Navigator.pushNamed(context, '/fund-transfer'),
          ),
        ],
      ),
      body: _isLoading
          ? const Center(child: CircularProgressIndicator())
          : !_verified
              ? Center(
                  child: Padding(
                    padding: const EdgeInsets.all(24),
                    child: Column(
                      mainAxisSize: MainAxisSize.min,
                      children: [
                        const Icon(Icons.cloud_off, size: 48),
                        const SizedBox(height: 16),
                        const Text(
                          'Financial data unavailable',
                          textAlign: TextAlign.center,
                        ),
                        const SizedBox(height: 12),
                        ElevatedButton(
                          onPressed: _loadOverview,
                          child: const Text('Retry Connection'),
                        ),
                      ],
                    ),
                  ),
                )
              : RefreshIndicator(
                  onRefresh: _loadOverview,
                  child: ListView(
                    physics: const AlwaysScrollableScrollPhysics(),
                    padding: const EdgeInsets.all(16),
                    children: [
                      _balanceCard('Total Account Balance', _total),
                      const SizedBox(height: 16),
                      Row(
                        children: [
                          Expanded(
                            child: _balanceCard(
                              'Business Balance', _business,
                            ),
                          ),
                          const SizedBox(width: 12),
                          Expanded(
                            child: _balanceCard(
                              'Personal Balance', _personal,
                            ),
                          ),
                        ],
                      ),
                      const SizedBox(height: 16),
                      AppCard(
                        child: Text(
                          'These figures represent recorded account '
                          'balances. Complete asset, investment and '
                          'liability breakdown is not yet available.',
                          style: TextStyle(
                            color: AppColors.secondaryText(context),
                          ),
                        ),
                      ),
                    ],
                  ),
                ),
    );
  }

  Widget _balanceCard(String title, double amount) {
    return AppCard(
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Text(
            title,
            style: TextStyle(
              color: AppColors.secondaryText(context),
              fontWeight: FontWeight.w600,
            ),
          ),
          const SizedBox(height: 12),
          FittedBox(
            fit: BoxFit.scaleDown,
            child: Text(
              CurrencyFormatter.format(amount),
              style: TextStyle(
                color: AppColors.primaryText(context),
                fontSize: 25,
                fontWeight: FontWeight.w800,
              ),
            ),
          ),
        ],
      ),
    );
  }
}
