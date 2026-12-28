import React, { useState, useEffect } from 'react';
import { Receipt, Search, CheckCircle2, AlertCircle, ArrowRight, Loader2, ShieldCheck, BookmarkPlus } from 'lucide-react';
import {
  billPaymentApi,
  type BillCategoryId,
  type BillOperator,
  type FetchedBill,
  type RechargePlan,
} from '../../../services/billPaymentService';

interface UtilityBillFlowProps {
  category: BillCategoryId;
  categoryLabel: string;
  onProceedToCheckout: (checkoutRequest: {
    category: BillCategoryId;
    title: string;
    billerId: string;
    billerName: string;
    accountReference: string;
    amountPaise: number;
    payload: Record<string, unknown>;
  }) => void;
  onBillerSaved?: () => void;
}

export const UtilityBillFlow: React.FC<UtilityBillFlowProps> = ({
  category,
  categoryLabel,
  onProceedToCheckout,
  onBillerSaved,
}) => {
  const [states, setStates] = useState<string[]>([]);
  const [selectedState, setSelectedState] = useState<string>('ALL');
  const [billerSearch, setBillerSearch] = useState('');
  const [operators, setOperators] = useState<BillOperator[]>([]);
  const [selectedBiller, setSelectedBiller] = useState<BillOperator | null>(null);
  const [params, setParams] = useState<Record<string, string>>({});
  const [fetchedBill, setFetchedBill] = useState<FetchedBill | null>(null);
  const [browsePlans, setBrowsePlans] = useState<RechargePlan[]>([]);
  const [selectedPlanId, setSelectedPlanId] = useState<string>('');
  const [customAmountRupees, setCustomAmountRupees] = useState('');
  const [saveNickname, setSaveNickname] = useState('');
  const [savingBiller, setSavingBiller] = useState(false);
  const [saveMessage, setSaveMessage] = useState<string | null>(null);
  const [loadingOps, setLoadingOps] = useState(false);
  const [fetchingBill, setFetchingBill] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const supportsStateFilter = ['ELECTRICITY', 'PIPED_GAS', 'WATER'].includes(category);
  const isPlanCategory = category === 'DTH' || category === 'DATA_CARD';

  useEffect(() => {
    setSelectedState('ALL');
    setBillerSearch('');
    setOperators([]);
    setSelectedBiller(null);
    setFetchedBill(null);
    setBrowsePlans([]);
    setSelectedPlanId('');
    setCustomAmountRupees('');
    setParams({});
    setSaveMessage(null);
    setError(null);
  }, [category]);

  useEffect(() => {
    let cancelled = false;
    async function loadOperators() {
      setLoadingOps(true);
      setError(null);
      try {
        const res = await billPaymentApi.getOperators({
          category,
          state: supportsStateFilter && selectedState !== 'ALL' ? selectedState : undefined,
        });
        if (!cancelled) {
          setStates(res.states || []);
          setOperators(res.operators || []);
          setSelectedBiller(res.operators?.[0] || null);
          setParams({});
          setFetchedBill(null);
        }
      } catch (err: unknown) {
        if (!cancelled) setError(err instanceof Error ? err.message : 'Failed to load billers');
      } finally {
        if (!cancelled) setLoadingOps(false);
      }
    }
    loadOperators();
    return () => {
      cancelled = true;
    };
  }, [category, selectedState, supportsStateFilter]);

  useEffect(() => {
    let cancelled = false;
    async function loadCategoryPlans() {
      if (!isPlanCategory || !selectedBiller) {
        setBrowsePlans([]);
        return;
      }
      try {
        const res = await billPaymentApi.getRechargePlans({
          operator: selectedBiller.id,
          type: category,
        });
        if (!cancelled) {
          setBrowsePlans(res.plans || []);
          setSelectedPlanId(res.plans?.[0]?.id || '');
        }
      } catch {
        if (!cancelled) setBrowsePlans([]);
      }
    }
    loadCategoryPlans();
    return () => {
      cancelled = true;
    };
  }, [category, isPlanCategory, selectedBiller]);

  const handleFetchOrValidate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedBiller) return;
    setFetchingBill(true);
    setError(null);
    setFetchedBill(null);

    const accountReference = params.consumerNumber || Object.values(params)[0] || '';
    try {
      if (isPlanCategory) {
        await billPaymentApi.validateAccount({
          category,
          billerId: selectedBiller.id,
          accountReference,
          customerParams: params,
        });
        const pickedPlan = browsePlans.find((p) => p.id === selectedPlanId) || browsePlans[0];
        const amountPaise = customAmountRupees
          ? Math.round(Number(customAmountRupees) * 100)
          : (pickedPlan?.amountPaise || 29900);
        onProceedToCheckout({
          category,
          title: `${selectedBiller.name} Recharge`,
          billerId: selectedBiller.id,
          billerName: selectedBiller.name,
          accountReference,
          amountPaise,
          payload: {
            category,
            billerId: selectedBiller.id,
            operator: selectedBiller.id,
            accountReference,
            rechargeType: category,
            amountPaise,
            planId: customAmountRupees ? undefined : pickedPlan?.id,
            customerParams: params,
          },
        });
        return;
      }

      const bill = await billPaymentApi.fetchBill({
        category,
        billerId: selectedBiller.id,
        accountReference,
        customerParams: params,
        customAmountPaise: customAmountRupees ? Math.round(Number(customAmountRupees) * 100) : undefined,
      });
      setFetchedBill(bill);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Unable to fetch bill details');
    } finally {
      setFetchingBill(false);
    }
  };

  const handleConfirmBill = () => {
    if (!fetchedBill || !selectedBiller) return;
    const accountReference = params.consumerNumber || Object.values(params)[0] || '';
    onProceedToCheckout({
      category,
      title: `${categoryLabel} — ${selectedBiller.name}`,
      billerId: selectedBiller.id,
      billerName: selectedBiller.name,
      accountReference: fetchedBill.consumerNumber || accountReference,
      amountPaise: fetchedBill.amountPaise,
      payload: {
        category,
        billerId: selectedBiller.id,
        quoteId: fetchedBill.quoteId,
        accountReference,
        customerParams: params,
        ...(customAmountRupees && fetchedBill.partialPayAllowed
          ? { customAmountPaise: Math.round(Number(customAmountRupees) * 100) }
          : {}),
      },
    });
  };

  const handleSaveCurrentBiller = async () => {
    if (!selectedBiller) return;
    const accountReference = params.consumerNumber || Object.values(params)[0] || '';
    if (!accountReference) {
      setError('Enter your consumer/account number first before saving.');
      return;
    }
    setSavingBiller(true);
    setSaveMessage(null);
    setError(null);
    try {
      await billPaymentApi.saveBiller({
        category,
        billerId: selectedBiller.id,
        billerName: selectedBiller.name,
        accountReference,
        customerParams: params,
        nickname: saveNickname.trim() || `${selectedBiller.name}`,
      });
      setSaveMessage('Saved to Saved Billers for quick repeat payments');
      onBillerSaved?.();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Unable to save biller');
    } finally {
      setSavingBiller(false);
    }
  };

  const filteredOperators = operators.filter((op) => {
    if (!billerSearch.trim()) return true;
    return op.name.toLowerCase().includes(billerSearch.trim().toLowerCase());
  });

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
      <div className="lg:col-span-6 bg-white rounded-2xl border border-slate-200 p-5 shadow-sm">
        <div className="flex items-center gap-2.5 pb-4 border-b border-slate-100">
          <div className="w-9 h-9 rounded-xl bg-blue-50 text-blue-600 flex items-center justify-center">
            <Receipt className="w-5 h-5" />
          </div>
          <div>
            <h3 className="text-sm font-bold text-slate-900">{categoryLabel}</h3>
            <p className="text-[11px] text-slate-500">
              {category === 'LPG_GAS'
                ? 'Validate LPG Consumer ID, View Cylinder Refill Details & Pay'
                : category === 'PIPED_GAS'
                  ? 'Pay Piped Natural Gas (PNG) Utility Bill'
                  : 'Provider-driven BBPS Dynamic Customer Verification & ₹0 Fee UPI'}
            </p>
          </div>
        </div>

        <form onSubmit={handleFetchOrValidate} className="mt-4 space-y-4">
          {supportsStateFilter && (
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">Step 1: Select State</label>
              <select
                value={selectedState}
                onChange={(e) => setSelectedState(e.target.value)}
                className="w-full px-3.5 py-2.5 text-xs font-semibold rounded-xl border border-slate-200 bg-white focus:outline-none focus:ring-2 focus:ring-blue-500"
              >
                <option value="ALL">All States / Union Territories</option>
                {states.map((st) => (
                  <option key={st} value={st}>
                    {st}
                  </option>
                ))}
              </select>
            </div>
          )}

          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1.5">
              {supportsStateFilter ? 'Step 2: Search & Select Board / Biller' : 'Search & Select Biller / Provider'}
            </label>
            <input
              type="text"
              value={billerSearch}
              onChange={(e) => setBillerSearch(e.target.value)}
              placeholder={`Search ${categoryLabel} provider...`}
              className="w-full mb-2 px-3.5 py-2 text-xs rounded-xl border border-slate-200 focus:outline-none focus:ring-2 focus:ring-blue-500"
            />
            {loadingOps ? (
              <div className="h-10 rounded-xl bg-slate-100 animate-pulse" />
            ) : (
              <select
                value={selectedBiller?.id || ''}
                onChange={(e) => {
                  const found = operators.find((o) => o.id === e.target.value) || null;
                  setSelectedBiller(found);
                  setParams({});
                  setFetchedBill(null);
                }}
                className="w-full px-3.5 py-2.5 text-xs font-semibold rounded-xl border border-slate-200 bg-white focus:outline-none focus:ring-2 focus:ring-blue-500"
              >
                {filteredOperators.map((op) => (
                  <option key={op.id} value={op.id}>
                    {op.name}
                  </option>
                ))}
              </select>
            )}
          </div>

          {selectedBiller?.fields?.map((field) => (
            <div key={field.key}>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                {field.label} {field.required && <span className="text-rose-500">*</span>}
              </label>
              <input
                type={field.type === 'tel' ? 'tel' : 'text'}
                required={field.required}
                value={params[field.key] || ''}
                onChange={(e) => {
                  setParams({ ...params, [field.key]: e.target.value });
                  setFetchedBill(null);
                }}
                placeholder={field.placeholder || ''}
                className="w-full px-3.5 py-2.5 text-xs font-semibold rounded-xl border border-slate-200 focus:outline-none focus:ring-2 focus:ring-blue-500"
              />
            </div>
          ))}

          {isPlanCategory && browsePlans.length > 0 && (
            <div className="space-y-2">
              <label className="block text-xs font-semibold text-slate-700">Available {categoryLabel} Plans</label>
              <div className="space-y-2 max-h-48 overflow-y-auto pr-1">
                {browsePlans.map((plan) => (
                  <label
                    key={plan.id}
                    className={`flex items-center justify-between p-3 rounded-xl border cursor-pointer text-xs ${
                      selectedPlanId === plan.id && !customAmountRupees
                        ? 'border-blue-600 bg-blue-50/50'
                        : 'border-slate-200 hover:bg-slate-50'
                    }`}
                  >
                    <div className="flex items-center gap-2.5">
                      <input
                        type="radio"
                        name="utilityPlan"
                        checked={selectedPlanId === plan.id && !customAmountRupees}
                        onChange={() => {
                          setSelectedPlanId(plan.id);
                          setCustomAmountRupees('');
                        }}
                      />
                      <div>
                        <div className="font-bold text-slate-900">{plan.name}</div>
                        <div className="text-[11px] text-slate-500">{plan.validity} • {plan.benefits || plan.totalData}</div>
                      </div>
                    </div>
                    <span className="font-black text-blue-600">₹{(plan.amountPaise / 100).toFixed(0)}</span>
                  </label>
                ))}
              </div>
            </div>
          )}

          {(category === 'FASTAG' || category === 'CREDIT_CARD' || isPlanCategory) && (
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                {isPlanCategory ? 'Or Enter Custom Amount (₹)' : 'Custom Amount (₹)'}
              </label>
              <input
                type="number"
                min="1"
                value={customAmountRupees}
                onChange={(e) => setCustomAmountRupees(e.target.value)}
                placeholder="e.g. 500"
                className="w-full px-3.5 py-2.5 text-xs font-semibold rounded-xl border border-slate-200 focus:outline-none focus:ring-2 focus:ring-blue-500"
              />
            </div>
          )}

          {error && (
            <div className="flex items-center gap-2 rounded-xl bg-rose-50 border border-rose-200 px-3 py-2.5 text-xs text-rose-700 font-medium">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>{error}</span>
            </div>
          )}

          <button
            type="submit"
            disabled={fetchingBill || !selectedBiller}
            className="w-full py-3 rounded-xl bg-blue-600 hover:bg-blue-700 disabled:bg-slate-300 text-white font-bold text-xs flex items-center justify-center gap-2 shadow-md shadow-blue-500/20"
          >
            {fetchingBill ? <Loader2 className="w-4 h-4 animate-spin" /> : <Search className="w-4 h-4" />}
            <span>{isPlanCategory ? 'Validate & Continue to Pay' : 'Validate & Fetch Bill'}</span>
          </button>

          {/* Save Biller with Nickname */}
          <div className="pt-2 border-t border-slate-100 flex items-center gap-2">
            <input
              type="text"
              value={saveNickname}
              onChange={(e) => setSaveNickname(e.target.value)}
              placeholder="Nickname (e.g. Home Meter)"
              className="flex-1 px-3 py-2 text-xs rounded-xl border border-slate-200 focus:outline-none focus:ring-2 focus:ring-blue-500"
            />
            <button
              type="button"
              disabled={savingBiller || !selectedBiller}
              onClick={handleSaveCurrentBiller}
              className="inline-flex items-center gap-1 px-3 py-2 rounded-xl border border-slate-300 text-slate-700 font-bold text-xs hover:bg-slate-50 whitespace-nowrap"
            >
              <BookmarkPlus className="w-3.5 h-3.5" />
              <span>{savingBiller ? 'Saving...' : 'Save Biller'}</span>
            </button>
          </div>
          {saveMessage && <div className="text-[11px] font-semibold text-emerald-700">{saveMessage}</div>}
        </form>
      </div>

      {/* Right Fetched Bill Card */}
      <div className="lg:col-span-6 bg-white rounded-2xl border border-slate-200 p-5 shadow-sm flex flex-col justify-between">
        {!fetchedBill ? (
          <div className="flex-1 flex flex-col items-center justify-center py-12 text-center space-y-2">
            <div className="w-12 h-12 rounded-2xl bg-slate-100 text-slate-400 flex items-center justify-center">
              <ShieldCheck className="w-6 h-6" />
            </div>
            <h4 className="text-sm font-bold text-slate-800">Verified Bill & Booking Preview</h4>
            <p className="text-xs text-slate-500 max-w-xs">
              Enter your consumer details to verify customer identity, billing period, due date, and payable amount (₹0 convenience fee).
            </p>
          </div>
        ) : (
          <div className="space-y-4">
            <div className="flex items-center justify-between pb-3 border-b border-slate-100">
              <div className="flex items-center gap-2 text-emerald-700">
                <CheckCircle2 className="w-5 h-5" />
                <span className="text-sm font-bold">
                  {category === 'LPG_GAS' ? 'LPG Customer & Cylinder Verified' : 'Bill Verified & Fetched'}
                </span>
              </div>
              {fetchedBill.simulated && (
                <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-100 text-amber-800">
                  SANDBOX
                </span>
              )}
            </div>

            <div className="rounded-xl bg-slate-50 border border-slate-200 p-4 space-y-2.5 text-xs">
              <div className="flex justify-between">
                <span className="text-slate-500">Customer Name</span>
                <span className="font-bold text-slate-900">{fetchedBill.customerName}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-500">Consumer / Account ID</span>
                <span className="font-mono font-semibold text-slate-800">{fetchedBill.consumerNumber || fetchedBill.maskedAccountRef}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-500">Biller / Board</span>
                <span className="font-semibold text-slate-800">{fetchedBill.billerName}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-500">Bill Number</span>
                <span className="font-mono font-semibold text-slate-800">{fetchedBill.billNumber}</span>
              </div>
              {fetchedBill.billingPeriod && (
                <div className="flex justify-between">
                  <span className="text-slate-500">Billing Period</span>
                  <span className="font-semibold text-slate-800">{fetchedBill.billingPeriod}</span>
                </div>
              )}
              <div className="flex justify-between">
                <span className="text-slate-500">Due Date</span>
                <span className="font-semibold text-slate-800">{fetchedBill.dueDate}</span>
              </div>
              {fetchedBill.lpgBookingInfo && (
                <div className="rounded-lg bg-orange-50 border border-orange-200 p-2.5 text-[11px] space-y-1">
                  <div className="font-bold text-orange-800">{fetchedBill.lpgBookingInfo.cylinderType}</div>
                  <div className="text-orange-700">Distributor: {fetchedBill.lpgBookingInfo.distributorName}</div>
                  <div className="text-orange-700">Delivery: {fetchedBill.lpgBookingInfo.estimatedDelivery}</div>
                </div>
              )}
              {fetchedBill.fastagAccountInfo && (
                <div className="rounded-lg bg-emerald-50 border border-emerald-200 p-2.5 text-[11px] space-y-1">
                  <div className="font-bold text-emerald-800">
                    Tag Status: {fetchedBill.fastagAccountInfo.tagStatus} • {fetchedBill.fastagAccountInfo.vehicleClass}
                  </div>
                  <div className="text-emerald-700">
                    Current Tag Balance: ₹{(fetchedBill.fastagAccountInfo.currentBalancePaise / 100).toFixed(2)}
                  </div>
                </div>
              )}
              <div className="flex justify-between text-emerald-700 font-semibold">
                <span>ENX Money Convenience Fee</span>
                <span>₹0.00</span>
              </div>
              <div className="pt-2.5 border-t border-slate-200 flex justify-between items-center">
                <span className="font-bold text-slate-800">Outstanding / Total Payable</span>
                <span className="text-xl font-black text-blue-600">
                  ₹{((fetchedBill.outstandingAmountPaise ?? fetchedBill.amountPaise) / 100).toFixed(2)}
                </span>
              </div>
            </div>

            <button
              type="button"
              onClick={handleConfirmBill}
              className="w-full py-3 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs flex items-center justify-center gap-2 shadow-md shadow-emerald-500/20"
            >
              <span>{category === 'LPG_GAS' ? 'Confirm Cylinder Booking & Pay' : 'Confirm & Pay via UPI / Razorpay'}</span>
              <ArrowRight className="w-4 h-4" />
            </button>
          </div>
        )}
      </div>
    </div>
  );
};
