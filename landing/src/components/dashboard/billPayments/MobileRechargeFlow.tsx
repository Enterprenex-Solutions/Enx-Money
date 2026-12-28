import React, { useState, useEffect } from 'react';
import { Smartphone, Sparkles, CheckCircle2, ArrowRight, Loader2, AlertCircle } from 'lucide-react';
import { billPaymentApi, type RechargePlan } from '../../../services/billPaymentService';

interface MobileRechargeFlowProps {
  onProceedToCheckout: (checkoutRequest: {
    category: 'MOBILE_RECHARGE';
    title: string;
    billerId: string;
    billerName: string;
    accountReference: string;
    amountPaise: number;
    payload: Record<string, unknown>;
  }) => void;
}

const PLAN_TABS = ['Popular', 'Unlimited', 'Data', 'Validity', 'Annual', 'Top-up', 'Special Plans'];
const OPERATORS = [
  { id: 'JIO', name: 'Reliance Jio' },
  { id: 'AIRTEL', name: 'Bharti Airtel' },
  { id: 'VI', name: 'Vodafone Idea (Vi)' },
  { id: 'BSNL', name: 'BSNL Mobile' },
];

export const MobileRechargeFlow: React.FC<MobileRechargeFlowProps> = ({ onProceedToCheckout }) => {
  const [mobileNumber, setMobileNumber] = useState('');
  const [operator, setOperator] = useState('JIO');
  const [circle, setCircle] = useState('Pan India');
  const [rechargeType, setRechargeType] = useState<'PREPAID' | 'POSTPAID'>('PREPAID');
  const [activePlanTab, setActivePlanTab] = useState('Popular');
  const [plans, setPlans] = useState<RechargePlan[]>([]);
  const [selectedPlan, setSelectedPlan] = useState<RechargePlan | null>(null);
  const [loadingPlans, setLoadingPlans] = useState(false);
  const [detecting, setDetecting] = useState(false);
  const [saveNickname, setSaveNickname] = useState('');
  const [savingBiller, setSavingBiller] = useState(false);
  const [saveNotice, setSaveNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    async function loadPlans() {
      setLoadingPlans(true);
      setError(null);
      try {
        const res = await billPaymentApi.getRechargePlans({
          operator,
          type: rechargeType,
          planCategory: rechargeType === 'PREPAID' ? activePlanTab : undefined,
        });
        if (!cancelled) {
          setPlans(res.plans || []);
          setSelectedPlan(res.plans?.[0] || null);
        }
      } catch (err: unknown) {
        if (!cancelled) setError(err instanceof Error ? err.message : 'Unable to load plans');
      } finally {
        if (!cancelled) setLoadingPlans(false);
      }
    }
    loadPlans();
    return () => {
      cancelled = true;
    };
  }, [operator, rechargeType, activePlanTab]);

  const handleMobileChange = async (value: string) => {
    const digits = value.replace(/\D/g, '').slice(0, 10);
    setMobileNumber(digits);
    setError(null);

    if (digits.length === 10) {
      setDetecting(true);
      try {
        const detected = await billPaymentApi.detectOperator(digits);
        setOperator(detected.operator);
        setCircle(detected.circle);
      } catch (err: unknown) {
        setError(err instanceof Error ? err.message : 'Invalid mobile number');
      } finally {
        setDetecting(false);
      }
    }
  };

  const handleContinue = () => {
    if (!/^[6-9]\d{9}$/.test(mobileNumber)) {
      setError('Enter a valid 10-digit Indian mobile number.');
      return;
    }
    if (!selectedPlan) {
      setError('Please select a recharge plan to continue.');
      return;
    }
    const opObj = OPERATORS.find((o) => o.id === operator);
    onProceedToCheckout({
      category: 'MOBILE_RECHARGE',
      title: `${opObj?.name || operator} ${rechargeType} Recharge`,
      billerId: operator,
      billerName: opObj?.name || operator,
      accountReference: mobileNumber,
      amountPaise: selectedPlan.amountPaise,
      payload: {
        category: 'MOBILE_RECHARGE',
        operator,
        billerId: operator,
        mobileNumber,
        accountReference: mobileNumber,
        rechargeType,
        planId: selectedPlan.id,
        customerParams: { mobileNumber, rechargeType },
      },
    });
  };

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
      {/* Left Form & Operator Selection */}
      <div className="lg:col-span-5 bg-white rounded-2xl border border-slate-200 p-5 shadow-sm space-y-4">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-blue-50 text-blue-600 flex items-center justify-center">
              <Smartphone className="w-5 h-5" />
            </div>
            <div>
              <h3 className="text-sm font-bold text-slate-900">Mobile Recharge</h3>
              <p className="text-[11px] text-slate-500">Jio, Airtel, Vi & BSNL • Instant Activation</p>
            </div>
          </div>
          <div className="inline-flex rounded-xl bg-slate-100 p-1">
            {(['PREPAID', 'POSTPAID'] as const).map((t) => (
              <button
                key={t}
                type="button"
                onClick={() => setRechargeType(t)}
                className={`px-3 py-1 rounded-lg text-[11px] font-bold transition-all ${
                  rechargeType === t ? 'bg-blue-600 text-white shadow-sm' : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {t}
              </button>
            ))}
          </div>
        </div>

        <div>
          <label className="block text-xs font-semibold text-slate-700 mb-1.5">
            10-Digit Mobile Number
          </label>
          <div className="relative">
            <span className="absolute left-3.5 top-2.5 text-xs font-bold text-slate-400">+91</span>
            <input
              type="tel"
              value={mobileNumber}
              onChange={(e) => handleMobileChange(e.target.value)}
              placeholder="e.g. 9876543210"
              className="w-full pl-11 pr-9 py-2.5 text-sm font-semibold rounded-xl border border-slate-200 focus:outline-none focus:ring-2 focus:ring-blue-500"
            />
            {detecting && <Loader2 className="w-4 h-4 animate-spin text-blue-600 absolute right-3 top-3" />}
          </div>
          {mobileNumber.length === 10 && !error && (
            <div className="mt-1.5 flex items-center gap-1.5 text-[11px] text-emerald-700 font-semibold">
              <Sparkles className="w-3.5 h-3.5" />
              <span>Detected: {OPERATORS.find((o) => o.id === operator)?.name} ({circle})</span>
            </div>
          )}
        </div>

        <div>
          <label className="block text-xs font-semibold text-slate-700 mb-1.5">Telecom Operator</label>
          <div className="grid grid-cols-2 gap-2">
            {OPERATORS.map((op) => (
              <button
                key={op.id}
                type="button"
                onClick={() => setOperator(op.id)}
                className={`px-3 py-2.5 rounded-xl border text-left text-xs font-bold transition-all ${
                  operator === op.id
                    ? 'border-blue-600 bg-blue-50/70 text-blue-700'
                    : 'border-slate-200 text-slate-700 hover:bg-slate-50'
                }`}
              >
                {op.name}
              </button>
            ))}
          </div>
        </div>

        {/* Summary Card */}
        {selectedPlan && (
          <div className="rounded-xl bg-slate-50 border border-slate-200 p-4 space-y-2">
            <div className="flex items-center justify-between text-xs text-slate-600">
              <span>Selected Plan</span>
              <span className="font-bold text-slate-900">{selectedPlan.name}</span>
            </div>
            <div className="flex items-center justify-between text-xs text-slate-600">
              <span>Validity</span>
              <span className="font-semibold text-slate-800">{selectedPlan.validity}</span>
            </div>
            <div className="pt-2 border-t border-slate-200 flex items-center justify-between">
              <span className="text-xs font-bold text-slate-800">Payable Amount</span>
              <span className="text-lg font-black text-blue-600">
                ₹{(selectedPlan.amountPaise / 100).toFixed(2)}
              </span>
            </div>
          </div>
        )}

        {error && (
          <div className="flex items-center gap-2 rounded-xl bg-rose-50 border border-rose-200 px-3 py-2.5 text-xs text-rose-700 font-medium">
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span>{error}</span>
          </div>
        )}

        <button
          type="button"
          onClick={handleContinue}
          disabled={!selectedPlan || mobileNumber.length !== 10}
          className="w-full py-3 rounded-xl bg-blue-600 hover:bg-blue-700 disabled:bg-slate-300 text-white font-bold text-xs flex items-center justify-center gap-2 shadow-md shadow-blue-500/20 transition-all"
        >
          <span>Continue to UPI Checkout</span>
          <ArrowRight className="w-4 h-4" />
        </button>

        {mobileNumber.length === 10 && (
          <div className="pt-2 border-t border-slate-100 flex items-center gap-2">
            <input
              type="text"
              value={saveNickname}
              onChange={(e) => setSaveNickname(e.target.value)}
              placeholder="Nickname e.g. My Jio SIM"
              className="flex-1 px-3 py-2 text-xs rounded-xl border border-slate-200 focus:outline-none focus:ring-2 focus:ring-blue-500"
            />
            <button
              type="button"
              disabled={savingBiller}
              onClick={async () => {
                setSavingBiller(true);
                setSaveNotice(null);
                try {
                  await billPaymentApi.saveBiller({
                    category: 'MOBILE_RECHARGE',
                    billerId: operator,
                    accountReference: mobileNumber,
                    customerParams: { mobileNumber, rechargeType },
                    nickname: saveNickname.trim() || `${operator} (${mobileNumber.slice(-4)})`,
                  });
                  setSaveNotice('Saved to Saved Billers');
                } catch (err: unknown) {
                  setError(err instanceof Error ? err.message : 'Unable to save number');
                } finally {
                  setSavingBiller(false);
                }
              }}
              className="px-3 py-2 rounded-xl border border-blue-600 text-blue-600 font-bold text-xs hover:bg-blue-50 whitespace-nowrap"
            >
              {savingBiller ? 'Saving...' : 'Save Number'}
            </button>
          </div>
        )}
        {saveNotice && <div className="text-[11px] font-semibold text-emerald-700">{saveNotice}</div>}
      </div>

      {/* Right Plan Browser */}
      <div className="lg:col-span-7 bg-white rounded-2xl border border-slate-200 p-5 shadow-sm flex flex-col">
        <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-slate-100">
          <h4 className="text-sm font-bold text-slate-900">Available Recharge Plans</h4>
          {rechargeType === 'PREPAID' && (
            <div className="flex flex-wrap gap-1.5">
              {PLAN_TABS.map((tab) => (
                <button
                  key={tab}
                  type="button"
                  onClick={() => setActivePlanTab(tab)}
                  className={`px-3 py-1.5 rounded-lg text-[11px] font-bold transition-all ${
                    activePlanTab === tab
                      ? 'bg-blue-600 text-white'
                      : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                  }`}
                >
                  {tab}
                </button>
              ))}
            </div>
          )}
        </div>

        <div className="mt-4 space-y-3 flex-1">
          {loadingPlans ? (
            <div className="space-y-3">
              {[1, 2, 3].map((n) => (
                <div key={n} className="h-20 rounded-xl bg-slate-100 animate-pulse" />
              ))}
            </div>
          ) : plans.length === 0 ? (
            <div className="py-12 text-center text-xs text-slate-500">
              No plans available for this filter. Try another plan category.
            </div>
          ) : (
            plans.map((plan) => {
              const isSelected = selectedPlan?.id === plan.id;
              return (
                <button
                  key={plan.id}
                  type="button"
                  onClick={() => setSelectedPlan(plan)}
                  className={`w-full text-left p-4 rounded-xl border transition-all flex items-center justify-between gap-4 ${
                    isSelected
                      ? 'border-blue-600 bg-blue-50/50 ring-2 ring-blue-500/20'
                      : 'border-slate-200 hover:border-blue-300 bg-white'
                  }`}
                >
                  <div className="space-y-1.5">
                    <div className="flex items-center gap-2">
                      <span className="text-sm font-bold text-slate-900">{plan.name}</span>
                      <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-slate-100 text-slate-600">
                        {plan.planCategory}
                      </span>
                    </div>
                    <div className="grid grid-cols-2 sm:grid-cols-3 gap-x-4 gap-y-1 text-[11px] text-slate-600">
                      <span>Validity: <strong className="text-slate-900">{plan.validity}</strong></span>
                      <span>Daily Data: <strong className="text-slate-900">{plan.dailyData || plan.data || 'N/A'}</strong></span>
                      <span>Total Data: <strong className="text-slate-900">{plan.totalData || plan.data || 'N/A'}</strong></span>
                      <span>Calling: <strong className="text-slate-900">{plan.calling || plan.voice || 'Unlimited'}</strong></span>
                      <span>SMS: <strong className="text-slate-900">{plan.sms || '100 SMS/Day'}</strong></span>
                    </div>
                    {plan.benefits && <p className="text-[11px] text-blue-700 font-medium">{plan.benefits}</p>}
                  </div>
                  <div className="text-right shrink-0">
                    <div className="text-base font-black text-blue-600">
                      ₹{(plan.amountPaise / 100).toFixed(0)}
                    </div>
                    {isSelected && (
                      <span className="inline-flex items-center gap-1 text-[10px] font-bold text-emerald-600 mt-1">
                        <CheckCircle2 className="w-3.5 h-3.5" /> Selected
                      </span>
                    )}
                  </div>
                </button>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
};
