import React, { useState, useEffect, useCallback } from 'react';
import {
  Smartphone,
  Zap,
  Flame,
  Gauge,
  Droplets,
  Tv,
  Wifi,
  Phone,
  Car,
  Shield,
  LayoutGrid,
  History,
  ShieldCheck,
  Radio,
  Landmark,
  CreditCard,
  Search,
  Bookmark,
  Trash2,
  RotateCw,
  Clock,
} from 'lucide-react';
import {
  billPaymentApi,
  type BillCategoryId,
  type BillTransaction,
  type SavedBiller,
} from '../../../services/billPaymentService';
import { useAuth } from '../../../context/AuthContext';
import { MobileRechargeFlow } from './MobileRechargeFlow';
import { UtilityBillFlow } from './UtilityBillFlow';
import { UpiCheckoutModal } from './UpiCheckoutModal';
import { BillTransactionsPanel } from './BillTransactionsPanel';
import { BillAdminPanel } from './BillAdminPanel';

const CATEGORIES: Array<{
  id: BillCategoryId;
  label: string;
  subtitle: string;
  section: 'Recharge' | 'Utilities' | 'Financial Services';
  icon: React.ComponentType<{ className?: string }>;
  accent: string;
}> = [
  // Recharge
  { id: 'MOBILE_RECHARGE', label: 'Mobile Recharge', subtitle: 'Jio, Airtel, Vi, BSNL', section: 'Recharge', icon: Smartphone, accent: 'bg-blue-50 text-blue-600' },
  { id: 'DTH', label: 'DTH Recharge', subtitle: 'Tata Play, Airtel TV', section: 'Recharge', icon: Tv, accent: 'bg-indigo-50 text-indigo-600' },
  { id: 'DATA_CARD', label: 'Data Card', subtitle: 'JioFi, Airtel Hotspot', section: 'Recharge', icon: Radio, accent: 'bg-sky-50 text-sky-600' },
  // Utilities
  { id: 'ELECTRICITY', label: 'Electricity', subtitle: 'State Power Boards', section: 'Utilities', icon: Zap, accent: 'bg-amber-50 text-amber-600' },
  { id: 'LPG_GAS', label: 'LPG Gas Cylinder', subtitle: 'Indane, Bharat, HP', section: 'Utilities', icon: Flame, accent: 'bg-orange-50 text-orange-600' },
  { id: 'PIPED_GAS', label: 'Piped Gas', subtitle: 'MGL, IGL, Adani PNG', section: 'Utilities', icon: Gauge, accent: 'bg-teal-50 text-teal-600' },
  { id: 'WATER', label: 'Water Bill', subtitle: 'Municipal Water Boards', section: 'Utilities', icon: Droplets, accent: 'bg-cyan-50 text-cyan-600' },
  { id: 'BROADBAND', label: 'Broadband', subtitle: 'Fiber & High-Speed', section: 'Utilities', icon: Wifi, accent: 'bg-violet-50 text-violet-600' },
  { id: 'LANDLINE', label: 'Landline', subtitle: 'Fixed Line Bills', section: 'Utilities', icon: Phone, accent: 'bg-slate-100 text-slate-700' },
  // Financial Services
  { id: 'FASTAG', label: 'FASTag Recharge', subtitle: 'Instant Toll Top-up', section: 'Financial Services', icon: Car, accent: 'bg-emerald-50 text-emerald-600' },
  { id: 'INSURANCE', label: 'Insurance Premium', subtitle: 'LIC & Policy Renewal', section: 'Financial Services', icon: Shield, accent: 'bg-rose-50 text-rose-600' },
  { id: 'LOAN_REPAYMENT', label: 'Loan Repayment', subtitle: 'EMI & Finance Bills', section: 'Financial Services', icon: Landmark, accent: 'bg-purple-50 text-purple-600' },
  { id: 'CREDIT_CARD', label: 'Credit Card Bill', subtitle: 'HDFC, SBI, ICICI', section: 'Financial Services', icon: CreditCard, accent: 'bg-pink-50 text-pink-600' },
  { id: 'OTHER_BBPS', label: 'Other BBPS', subtitle: 'Tax & Municipal', section: 'Financial Services', icon: LayoutGrid, accent: 'bg-blue-50 text-blue-700' },
];

export const BillPaymentsTab: React.FC = () => {
  const { user } = useAuth();
  const [subView, setSubView] = useState<'PAY' | 'HISTORY' | 'ADMIN'>('PAY');
  const [selectedCategory, setSelectedCategory] = useState<BillCategoryId>('MOBILE_RECHARGE');
  const [searchQuery, setSearchQuery] = useState('');
  const [refreshTrigger, setRefreshTrigger] = useState(0);
  const [savedBillers, setSavedBillers] = useState<SavedBiller[]>([]);
  const [recentTransactions, setRecentTransactions] = useState<BillTransaction[]>([]);
  const [repeatBusyId, setRepeatBusyId] = useState<string | null>(null);
  const [hubError, setHubError] = useState<string | null>(null);
  const [checkoutRequest, setCheckoutRequest] = useState<{
    category: BillCategoryId;
    title: string;
    billerId: string;
    billerName: string;
    accountReference: string;
    amountPaise: number;
    payload: Record<string, unknown>;
  } | null>(null);

  const loadHubData = useCallback(async () => {
    try {
      const [sbRes, txRes] = await Promise.all([
        billPaymentApi.getSavedBillers().catch(() => ({ savedBillers: [] })),
        billPaymentApi.getTransactions().catch(() => ({ transactions: [] })),
      ]);
      setSavedBillers(sbRes.savedBillers || []);
      setRecentTransactions((txRes.transactions || []).slice(0, 4));
    } catch {
      // Optional hub enhancement
    }
  }, []);

  useEffect(() => {
    loadHubData();
  }, [loadHubData, refreshTrigger]);

  const handleRepeatSavedBiller = async (sb: SavedBiller) => {
    setHubError(null);
    if (sb.category === 'MOBILE_RECHARGE' || sb.category === 'DTH' || sb.category === 'DATA_CARD') {
      setSelectedCategory(sb.category);
      return;
    }
    setRepeatBusyId(sb.id);
    try {
      const bill = await billPaymentApi.fetchBill({ savedBillerId: sb.id });
      setCheckoutRequest({
        category: sb.category,
        title: `${sb.nickname || sb.billerName}`,
        billerId: sb.billerId,
        billerName: sb.billerName,
        accountReference: sb.maskedAccountRef,
        amountPaise: bill.amountPaise,
        payload: {
          category: sb.category,
          billerId: sb.billerId,
          quoteId: bill.quoteId,
          savedBillerId: sb.id,
        },
      });
    } catch (err: unknown) {
      setHubError(err instanceof Error ? err.message : 'Unable to fetch saved biller details');
    } finally {
      setRepeatBusyId(null);
    }
  };

  const isAdmin = String(user?.role || '').toLowerCase() === 'admin';
  const activeCatObj = CATEGORIES.find((c) => c.id === selectedCategory) || CATEGORIES[0];

  const filteredCategories = CATEGORIES.filter((c) => {
    if (!searchQuery.trim()) return true;
    const q = searchQuery.trim().toLowerCase();
    return c.label.toLowerCase().includes(q) || c.subtitle.toLowerCase().includes(q);
  });

  const sections: Array<'Recharge' | 'Utilities' | 'Financial Services'> = ['Recharge', 'Utilities', 'Financial Services'];
  const frequentCats = CATEGORIES.slice(0, 4);

  return (
    <div className="space-y-6">
      {/* Header Banner */}
      <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-sm flex flex-wrap items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2">
            <h2 className="text-lg font-black text-slate-900 font-display">Bill Payments & Recharge</h2>
            <span className="px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-emerald-100 text-emerald-700">
              BBPS & ₹0 Fee UPI
            </span>
          </div>
          <p className="text-xs text-slate-500 mt-0.5">
            Pay electricity, LPG cylinder, piped gas, water, FASTag, loan EMI, credit cards & recharge with zero convenience fee.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setSubView('PAY')}
            className={`px-3.5 py-2 rounded-xl text-xs font-bold transition-all ${
              subView === 'PAY' ? 'bg-blue-600 text-white shadow-sm' : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
            }`}
          >
            Pay & Recharge
          </button>
          <button
            type="button"
            onClick={() => setSubView('HISTORY')}
            className={`px-3.5 py-2 rounded-xl text-xs font-bold inline-flex items-center gap-1.5 transition-all ${
              subView === 'HISTORY' ? 'bg-blue-600 text-white shadow-sm' : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
            }`}
          >
            <History className="w-3.5 h-3.5" />
            <span>Transactions</span>
          </button>
          {isAdmin && (
            <button
              type="button"
              onClick={() => setSubView('ADMIN')}
              className={`px-3.5 py-2 rounded-xl text-xs font-bold inline-flex items-center gap-1.5 transition-all ${
                subView === 'ADMIN' ? 'bg-slate-900 text-white shadow-sm' : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
              }`}
            >
              <ShieldCheck className="w-3.5 h-3.5" />
              <span>Admin Monitor</span>
            </button>
          )}
        </div>
      </div>

      {subView === 'PAY' && (
        <>
          {/* Search + Frequently Used + Recent & Saved Billers */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
            <div className="lg:col-span-6 bg-white rounded-2xl border border-slate-200 p-4 space-y-3">
              <div className="relative">
                <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-2.5" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Search electricity, LPG gas, water, loan, credit card, DTH..."
                  className="w-full pl-10 pr-4 py-2 text-xs font-semibold rounded-xl border border-slate-200 focus:outline-none focus:ring-2 focus:ring-blue-500"
                />
              </div>
              <div>
                <div className="text-[11px] font-bold text-slate-500 uppercase mb-2">Frequently Used</div>
                <div className="grid grid-cols-4 gap-2">
                  {frequentCats.map((cat) => {
                    const Icon = cat.icon;
                    return (
                      <button
                        key={`freq-${cat.id}`}
                        type="button"
                        onClick={() => setSelectedCategory(cat.id)}
                        className="p-2 rounded-xl border border-slate-100 hover:border-blue-300 bg-slate-50/70 text-center transition-all"
                      >
                        <div className={`w-8 h-8 mx-auto rounded-lg ${cat.accent} flex items-center justify-center mb-1`}>
                          <Icon className="w-4 h-4" />
                        </div>
                        <div className="text-[10px] font-bold text-slate-800 truncate">{cat.label}</div>
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>

            <div className="lg:col-span-6 bg-white rounded-2xl border border-slate-200 p-4 space-y-3">
              <div className="flex items-center justify-between">
                <div className="text-[11px] font-bold text-slate-500 uppercase flex items-center gap-1.5">
                  <Bookmark className="w-3.5 h-3.5 text-blue-600" />
                  <span>Saved Billers & Recent</span>
                </div>
                {recentTransactions.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setSubView('HISTORY')}
                    className="text-[11px] font-bold text-blue-600 hover:underline"
                  >
                    {recentTransactions.length} Recent
                  </button>
                )}
              </div>

              {hubError && <div className="text-[11px] text-rose-600 font-semibold">{hubError}</div>}

              {savedBillers.length === 0 && recentTransactions.length === 0 ? (
                <div className="py-4 text-center text-xs text-slate-500">
                  Save any mobile number, electricity ID, or gas consumer ID after validating to repeat bills in 1 click.
                </div>
              ) : (
                <div className="space-y-2 max-h-36 overflow-y-auto pr-1">
                  {savedBillers.map((sb) => (
                    <div key={sb.id} className="flex items-center justify-between rounded-xl border border-slate-200 px-3 py-2 text-xs">
                      <div className="min-w-0">
                        <div className="font-bold text-slate-900 truncate">{sb.nickname || sb.billerName}</div>
                        <div className="text-[10px] text-slate-500 truncate">{sb.billerName} • {sb.maskedAccountRef}</div>
                      </div>
                      <div className="flex items-center gap-1.5 shrink-0">
                        <button
                          type="button"
                          disabled={repeatBusyId === sb.id}
                          onClick={() => handleRepeatSavedBiller(sb)}
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-blue-600 text-white font-bold text-[10px] hover:bg-blue-700"
                        >
                          <RotateCw className="w-3 h-3" />
                          <span>{repeatBusyId === sb.id ? '...' : 'Pay'}</span>
                        </button>
                        <button
                          type="button"
                          onClick={async () => {
                            await billPaymentApi.deleteSavedBiller(sb.id);
                            loadHubData();
                          }}
                          className="p-1 text-slate-400 hover:text-rose-600"
                          title="Remove Saved Biller"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  ))}
                  {recentTransactions.map((tx) => (
                    <div key={tx.id} className="flex items-center justify-between rounded-xl bg-slate-50 px-3 py-2 text-xs">
                      <div className="flex items-center gap-2 min-w-0">
                        <Clock className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                        <div className="min-w-0">
                          <div className="font-semibold text-slate-800 truncate">{tx.billerName}</div>
                          <div className="text-[10px] text-slate-500">{tx.maskedAccountRef} • {tx.status}</div>
                        </div>
                      </div>
                      <div className="font-bold text-slate-900 shrink-0">₹{(tx.amountPaise / 100).toFixed(0)}</div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>

          {/* All Bill Categories grouped into Recharge, Utilities, Financial Services */}
          <div className="space-y-4">
            {sections.map((sectionName) => {
              const items = filteredCategories.filter((c) => c.section === sectionName);
              if (items.length === 0) return null;
              return (
                <div key={sectionName} className="bg-white rounded-2xl border border-slate-200 p-4 shadow-sm">
                  <h3 className="text-xs font-extrabold uppercase tracking-wider text-slate-500 mb-3">
                    {sectionName}
                  </h3>
                  <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
                    {items.map((cat) => {
                      const Icon = cat.icon;
                      const isSelected = selectedCategory === cat.id;
                      return (
                        <button
                          key={cat.id}
                          type="button"
                          onClick={() => setSelectedCategory(cat.id)}
                          className={`p-3 rounded-2xl border text-left transition-all ${
                            isSelected
                              ? 'bg-blue-50/40 border-blue-600 ring-2 ring-blue-500/20 shadow-sm'
                              : 'bg-white border-slate-200 hover:border-blue-300'
                          }`}
                        >
                          <div className={`w-9 h-9 rounded-xl ${cat.accent} flex items-center justify-center mb-2`}>
                            <Icon className="w-4 h-4" />
                          </div>
                          <div className="text-xs font-bold text-slate-900 leading-tight">{cat.label}</div>
                          <div className="text-[10px] text-slate-500 mt-0.5 truncate">{cat.subtitle}</div>
                        </button>
                      );
                    })}
                  </div>
                </div>
              );
            })}
          </div>

          {/* Active Workflow */}
          {selectedCategory === 'MOBILE_RECHARGE' ? (
            <MobileRechargeFlow onProceedToCheckout={(req) => setCheckoutRequest(req)} />
          ) : (
            <UtilityBillFlow
              category={selectedCategory}
              categoryLabel={activeCatObj.label}
              onProceedToCheckout={(req) => setCheckoutRequest(req)}
              onBillerSaved={loadHubData}
            />
          )}
        </>
      )}

      {subView === 'HISTORY' && <BillTransactionsPanel refreshTrigger={refreshTrigger} />}

      {subView === 'ADMIN' && <BillAdminPanel />}

      {checkoutRequest && (
        <UpiCheckoutModal
          request={checkoutRequest}
          onClose={() => setCheckoutRequest(null)}
          onCompleted={() => setRefreshTrigger((prev) => prev + 1)}
        />
      )}
    </div>
  );
};
