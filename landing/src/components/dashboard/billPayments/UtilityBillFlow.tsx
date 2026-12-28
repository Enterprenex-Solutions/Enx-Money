import React, { useState, useEffect } from 'react';
import { Receipt, Search, CheckCircle2, AlertCircle, ArrowRight, Loader2, ShieldCheck } from 'lucide-react';
import {
  billPaymentApi,
  type BillCategoryId,
  type BillOperator,
  type FetchedBill,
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
}

export const UtilityBillFlow: React.FC<UtilityBillFlowProps> = ({
  category,
  categoryLabel,
  onProceedToCheckout,
}) => {
  const [states, setStates] = useState<string[]>([]);
  const [selectedState, setSelectedState] = useState<string>('ALL');
  const [operators, setOperators] = useState<BillOperator[]>([]);
  const [selectedBiller, setSelectedBiller] = useState<BillOperator | null>(null);
  const [params, setParams] = useState<Record<string, string>>({});
  const [fetchedBill, setFetchedBill] = useState<FetchedBill | null>(null);
  const [customAmountRupees, setCustomAmountRupees] = useState('');
  const [loadingOps, setLoadingOps] = useState(false);
  const [fetchingBill, setFetchingBill] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const supportsStateFilter = ['ELECTRICITY', 'PIPED_GAS', 'WATER'].includes(category);

  useEffect(() => {
    setSelectedState('ALL');
    setFetchedBill(null);
    setParams({});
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

  const handleFetchOrValidate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedBiller) return;
    setFetchingBill(true);
    setError(null);
    setFetchedBill(null);

    const accountReference = params.consumerNumber || Object.values(params)[0] || '';
    try {
      if (category === 'DTH') {
        await billPaymentApi.validateAccount({
          category,
          billerId: selectedBiller.id,
          accountReference,
          customerParams: params,
        });
        const dthPlans = await billPaymentApi.getRechargePlans({ operator: selectedBiller.id, type: 'DTH' });
        const plan = dthPlans.plans?.[0];
        const amountPaise = customAmountRupees ? Math.round(Number(customAmountRupees) * 100) : (plan?.amountPaise || 29900);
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
            amountPaise,
            planId: plan?.id,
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
      accountReference,
      amountPaise: fetchedBill.amountPaise,
      payload: {
        category,
        billerId: selectedBiller.id,
        quoteId: fetchedBill.quoteId,
        accountReference,
        customerParams: params,
      },
    });
  };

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
                ? 'Book LPG Cylinder & Pay Online'
                : category === 'PIPED_GAS'
                  ? 'Pay Piped Natural Gas (PNG) Utility Bill'
                  : 'BBPS Instant Bill Fetch & Verified Settlement'}
            </p>
          </div>
        </div>

        <form onSubmit={handleFetchOrValidate} className="mt-4 space-y-4">
          {supportsStateFilter && (
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">Select State</label>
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
              Select Board / Biller Provider
            </label>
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
                {operators.map((op) => (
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

          {(category === 'FASTAG' || category === 'DTH') && (
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                Recharge Amount (₹) {category === 'DTH' ? '(Optional, defaults to base pack)' : ''}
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
            <span>{category === 'DTH' ? 'Validate & Continue to Pay' : 'Validate & Fetch Bill'}</span>
          </button>
        </form>
      </div>

      {/* Right Fetched Bill Card */}
      <div className="lg:col-span-6 bg-white rounded-2xl border border-slate-200 p-5 shadow-sm flex flex-col justify-between">
        {!fetchedBill ? (
          <div className="flex-1 flex flex-col items-center justify-center py-12 text-center space-y-2">
            <div className="w-12 h-12 rounded-2xl bg-slate-100 text-slate-400 flex items-center justify-center">
              <ShieldCheck className="w-6 h-6" />
            </div>
            <h4 className="text-sm font-bold text-slate-800">Bill Summary Preview</h4>
            <p className="text-xs text-slate-500 max-w-xs">
              Enter your consumer details and fetch your outstanding bill to verify customer name, due date, and payable amount before payment.
            </p>
          </div>
        ) : (
          <div className="space-y-4">
            <div className="flex items-center justify-between pb-3 border-b border-slate-100">
              <div className="flex items-center gap-2 text-emerald-700">
                <CheckCircle2 className="w-5 h-5" />
                <span className="text-sm font-bold">Bill Verified & Fetched</span>
              </div>
              {fetchedBill.simulated && (
                <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-100 text-amber-800">
                  SANDBOX BILL
                </span>
              )}
            </div>

            <div className="rounded-xl bg-slate-50 border border-slate-200 p-4 space-y-2.5 text-xs">
              <div className="flex justify-between">
                <span className="text-slate-500">Customer Name</span>
                <span className="font-bold text-slate-900">{fetchedBill.customerName}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-500">Biller / Board</span>
                <span className="font-semibold text-slate-800">{fetchedBill.billerName}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-500">Bill Number</span>
                <span className="font-mono font-semibold text-slate-800">{fetchedBill.billNumber}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-500">Bill Date / Due Date</span>
                <span className="font-semibold text-slate-800">
                  {fetchedBill.billDate} • Due {fetchedBill.dueDate}
                </span>
              </div>
              <div className="pt-2.5 border-t border-slate-200 flex justify-between items-center">
                <span className="font-bold text-slate-800">Payable Amount</span>
                <span className="text-xl font-black text-blue-600">
                  ₹{(fetchedBill.amountPaise / 100).toFixed(2)}
                </span>
              </div>
            </div>

            <button
              type="button"
              onClick={handleConfirmBill}
              className="w-full py-3 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs flex items-center justify-center gap-2 shadow-md shadow-emerald-500/20"
            >
              <span>Confirm & Pay via UPI / Razorpay</span>
              <ArrowRight className="w-4 h-4" />
            </button>
          </div>
        )}
      </div>
    </div>
  );
};
