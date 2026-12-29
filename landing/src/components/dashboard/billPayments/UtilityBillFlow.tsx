import React, { useState, useEffect } from 'react';
import {
  Receipt,
  Search,
  CheckCircle2,
  AlertCircle,
  ArrowRight,
  Loader2,
  ShieldCheck,
  BookmarkPlus,
  UserCheck,
  XCircle,
} from 'lucide-react';
import {
  billPaymentApi,
  type BillCategoryId,
  type BillOperator,
  type CustomerValidationResult,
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
  const [customerLookup, setCustomerLookup] = useState<CustomerValidationResult | null>(null);
  const [customerConfirmed, setCustomerConfirmed] = useState(false);
  const [fetchedBill, setFetchedBill] = useState<FetchedBill | null>(null);
  const [browsePlans, setBrowsePlans] = useState<RechargePlan[]>([]);
  const [selectedPlanId, setSelectedPlanId] = useState<string>('');
  const [customAmountRupees, setCustomAmountRupees] = useState('');
  const [saveNickname, setSaveNickname] = useState('');
  const [savingBiller, setSavingBiller] = useState(false);
  const [saveMessage, setSaveMessage] = useState<string | null>(null);
  const [loadingOps, setLoadingOps] = useState(false);
  const [validatingCustomer, setValidatingCustomer] = useState(false);
  const [fetchingBill, setFetchingBill] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const supportsStateFilter = ['ELECTRICITY', 'PIPED_GAS', 'WATER'].includes(category);
  const isPlanCategory = category === 'DTH' || category === 'DATA_CARD';

  useEffect(() => {
    setSelectedState('ALL');
    setBillerSearch('');
    setOperators([]);
    setSelectedBiller(null);
    setCustomerLookup(null);
    setCustomerConfirmed(false);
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
          setCustomerLookup(null);
          setCustomerConfirmed(false);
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

  const handleFetchCustomerDetails = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedBiller) return;
    setValidatingCustomer(true);
    setError(null);
    setCustomerLookup(null);
    setCustomerConfirmed(false);
    setFetchedBill(null);

    const accountReference = params.consumerNumber || Object.values(params)[0] || '';
    try {
      const lookup = await billPaymentApi.validateCustomer({
        category,
        billerId: selectedBiller.id,
        accountReference,
        customerParams: params,
      });
      setCustomerLookup(lookup);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Unable to verify customer details');
    } finally {
      setValidatingCustomer(false);
    }
  };

  const handleConfirmCustomerAccount = async () => {
    if (!selectedBiller || !customerLookup) return;
    setCustomerConfirmed(true);
    setError(null);

    if (isPlanCategory) {
      return;
    }

    setFetchingBill(true);
    const accountReference = params.consumerNumber || Object.values(params)[0] || '';
    try {
      const bill = await billPaymentApi.fetchBill({
        category,
        billerId: selectedBiller.id,
        accountReference,
        customerParams: params,
        customAmountPaise: customAmountRupees ? Math.round(Number(customAmountRupees) * 100) : undefined,
      });
      setFetchedBill(bill);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Unable to fetch outstanding bill');
      setCustomerConfirmed(false);
    } finally {
      setFetchingBill(false);
    }
  };

  const handleProceedPlanCategory = () => {
    if (!selectedBiller || !customerLookup || !customerConfirmed) return;
    const accountReference = params.consumerNumber || Object.values(params)[0] || '';
    const pickedPlan = browsePlans.find((p) => p.id === selectedPlanId) || browsePlans[0];
    const amountPaise = customAmountRupees
      ? Math.round(Number(customAmountRupees) * 100)
      : (pickedPlan?.amountPaise || 29900);

    onProceedToCheckout({
      category,
      title: `${selectedBiller.name} Recharge`,
      billerId: selectedBiller.id,
      billerName: selectedBiller.name,
      accountReference: customerLookup.maskedAccountRef || accountReference,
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
  };

  const handleConfirmBill = () => {
    if (!fetchedBill || !selectedBiller || !customerConfirmed) return;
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
                ? 'Fetch LPG customer details, confirm connection, then book cylinder'
                : 'Real-time customer identification before bill fetching & payment'}
            </p>
          </div>
        </div>

        <form onSubmit={handleFetchCustomerDetails} className="mt-4 space-y-4">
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
                  setCustomerLookup(null);
                  setCustomerConfirmed(false);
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
                  setCustomerLookup(null);
                  setCustomerConfirmed(false);
                  setFetchedBill(null);
                }}
                placeholder={field.placeholder || ''}
                className="w-full px-3.5 py-2.5 text-xs font-semibold rounded-xl border border-slate-200 focus:outline-none focus:ring-2 focus:ring-blue-500"
              />
            </div>
          ))}

          {error && (
            <div className="flex items-center gap-2 rounded-xl bg-rose-50 border border-rose-200 px-3 py-2.5 text-xs text-rose-700 font-medium">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>{error}</span>
            </div>
          )}

          <button
            type="submit"
            disabled={validatingCustomer || !selectedBiller}
            className="w-full py-3 rounded-xl bg-blue-600 hover:bg-blue-700 disabled:bg-slate-300 text-white font-bold text-xs flex items-center justify-center gap-2 shadow-md shadow-blue-500/20"
          >
            {validatingCustomer ? <Loader2 className="w-4 h-4 animate-spin" /> : <Search className="w-4 h-4" />}
            <span>Fetch Customer Details</span>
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

      {/* Right Customer Verification -> Confirmation -> Bill / Plan Panel */}
      <div className="lg:col-span-6 bg-white rounded-2xl border border-slate-200 p-5 shadow-sm flex flex-col justify-between space-y-4">
        {!customerLookup ? (
          <div className="flex-1 flex flex-col items-center justify-center py-12 text-center space-y-2">
            <div className="w-12 h-12 rounded-2xl bg-slate-100 text-slate-400 flex items-center justify-center">
              <UserCheck className="w-6 h-6" />
            </div>
            <h4 className="text-sm font-bold text-slate-800">Step 1: Verify Customer Account</h4>
            <p className="text-xs text-slate-500 max-w-xs">
              Enter your provider parameters and click <strong>Fetch Customer Details</strong> to confirm account ownership before fetching your bill.
            </p>
          </div>
        ) : (
          <div className="space-y-4">
            {/* Customer Verification Card */}
            <div className="rounded-xl border border-blue-200 bg-blue-50/40 p-4 space-y-2.5 text-xs">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2 font-bold text-blue-900">
                  <UserCheck className="w-4 h-4 text-blue-600" />
                  <span>{customerLookup.billerName}</span>
                </div>
                <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-blue-100 text-blue-800">
                  {customerLookup.connectionStatus || 'VERIFIED'}
                </span>
              </div>

              {customerLookup.nameVerificationSupported !== false && customerLookup.customerName ? (
                <div className="flex justify-between">
                  <span className="text-slate-500">Registered Customer Name</span>
                  <span className="font-bold text-slate-900">{customerLookup.customerName}</span>
                </div>
              ) : (
                <div className="rounded-lg bg-amber-50 border border-amber-200 px-3 py-2 text-[11px] font-medium text-amber-800">
                  {customerLookup.verificationMessage ||
                    'Customer name verification is not supported by this provider. Please verify your account details before continuing.'}
                </div>
              )}

              <div className="flex justify-between">
                <span className="text-slate-500">Masked Consumer / Account ID</span>
                <span className="font-mono font-bold text-slate-800">{customerLookup.maskedAccountRef}</span>
              </div>

              {customerLookup.billingAddress && (
                <div className="flex justify-between">
                  <span className="text-slate-500">Service Address</span>
                  <span className="font-semibold text-slate-700 text-right">{customerLookup.billingAddress}</span>
                </div>
              )}

              {customerLookup.lpgBookingInfo && (
                <div className="rounded-lg bg-orange-50 border border-orange-200 p-2.5 text-[11px] space-y-1">
                  <div className="font-bold text-orange-800">{customerLookup.lpgBookingInfo.cylinderType}</div>
                  <div className="text-orange-700">Distributor: {customerLookup.lpgBookingInfo.distributorName}</div>
                  <div className="text-orange-700">Estimated Delivery: {customerLookup.lpgBookingInfo.estimatedDelivery}</div>
                </div>
              )}

              {customerLookup.fastagAccountInfo && (
                <div className="rounded-lg bg-emerald-50 border border-emerald-200 p-2.5 text-[11px] space-y-1">
                  <div className="font-bold text-emerald-800">
                    Tag Status: {customerLookup.fastagAccountInfo.tagStatus} • {customerLookup.fastagAccountInfo.vehicleClass}
                  </div>
                  <div className="text-emerald-700">
                    Tag Balance: ₹{(customerLookup.fastagAccountInfo.currentBalancePaise / 100).toFixed(2)}
                  </div>
                </div>
              )}

              {customerLookup.dthAccountInfo && (
                <div className="rounded-lg bg-indigo-50 border border-indigo-200 p-2.5 text-[11px] space-y-1">
                  <div className="font-bold text-indigo-800">
                    Pack: {customerLookup.dthAccountInfo.currentPack} ({customerLookup.dthAccountInfo.accountStatus})
                  </div>
                  <div className="text-indigo-700">Next Due: {customerLookup.dthAccountInfo.nextRechargeDate}</div>
                </div>
              )}

              {!customerConfirmed && (
                <div className="pt-3 border-t border-blue-200 space-y-2.5">
                  <div className="font-bold text-slate-900">
                    {category === 'LPG_GAS'
                      ? 'Is this your LPG Gas connection?'
                      : 'Is this your account? Please confirm before continuing.'}
                  </div>
                  <div className="flex gap-2">
                    <button
                      type="button"
                      onClick={handleConfirmCustomerAccount}
                      disabled={fetchingBill}
                      className="flex-1 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs flex items-center justify-center gap-1.5"
                    >
                      {fetchingBill ? <Loader2 className="w-4 h-4 animate-spin" /> : <CheckCircle2 className="w-4 h-4" />}
                      <span>Yes, Continue</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setCustomerLookup(null);
                        setCustomerConfirmed(false);
                        setFetchedBill(null);
                      }}
                      className="flex-1 py-2.5 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 font-bold text-xs flex items-center justify-center gap-1.5"
                    >
                      <XCircle className="w-4 h-4" />
                      <span>No, Change Details</span>
                    </button>
                  </div>
                </div>
              )}
            </div>

            {/* After Confirmation: Plan Selection (DTH/DataCard) or Fetched Bill */}
            {customerConfirmed && isPlanCategory && (
              <div className="space-y-3">
                <h4 className="text-xs font-bold text-slate-800 uppercase">Select {categoryLabel} Plan</h4>
                <div className="space-y-2 max-h-56 overflow-y-auto pr-1">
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
                          name="confirmedPlan"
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
                <input
                  type="number"
                  min="1"
                  value={customAmountRupees}
                  onChange={(e) => setCustomAmountRupees(e.target.value)}
                  placeholder="Or enter custom amount in ₹"
                  className="w-full px-3.5 py-2.5 text-xs font-semibold rounded-xl border border-slate-200 focus:outline-none focus:ring-2 focus:ring-blue-500"
                />
                <button
                  type="button"
                  onClick={handleProceedPlanCategory}
                  className="w-full py-3 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs flex items-center justify-center gap-2"
                >
                  <span>Proceed to UPI Checkout</span>
                  <ArrowRight className="w-4 h-4" />
                </button>
              </div>
            )}

            {customerConfirmed && fetchedBill && (
              <div className="space-y-4">
                <div className="flex items-center justify-between pb-2 border-b border-slate-100">
                  <div className="flex items-center gap-2 text-emerald-700">
                    <ShieldCheck className="w-5 h-5" />
                    <span className="text-sm font-bold">
                      {category === 'LPG_GAS' ? 'Cylinder Booking Amount Ready' : 'Outstanding Bill Retrieved'}
                    </span>
                  </div>
                  {fetchedBill.simulated && (
                    <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-100 text-amber-800">
                      SANDBOX
                    </span>
                  )}
                </div>

                <div className="rounded-xl bg-slate-50 border border-slate-200 p-4 space-y-2 text-xs">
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
                  {(category === 'FASTAG' || category === 'CREDIT_CARD') && (
                    <div className="pt-1">
                      <input
                        type="number"
                        min="10"
                        value={customAmountRupees}
                        onChange={(e) => setCustomAmountRupees(e.target.value)}
                        placeholder={`Custom amount (default ₹${(fetchedBill.amountPaise / 100).toFixed(0)})`}
                        className="w-full px-3 py-2 text-xs font-semibold rounded-lg border border-slate-200 bg-white"
                      />
                    </div>
                  )}
                  <div className="flex justify-between text-emerald-700 font-semibold">
                    <span>ENX Money Convenience Fee</span>
                    <span>₹0.00 (Zero Fee)</span>
                  </div>
                  <div className="pt-2 border-t border-slate-200 flex justify-between items-center">
                    <span className="font-bold text-slate-800">Total Payable</span>
                    <span className="text-xl font-black text-blue-600">
                      ₹
                      {customAmountRupees && (category === 'FASTAG' || category === 'CREDIT_CARD')
                        ? Number(customAmountRupees).toFixed(2)
                        : ((fetchedBill.outstandingAmountPaise ?? fetchedBill.amountPaise) / 100).toFixed(2)}
                    </span>
                  </div>
                </div>

                <button
                  type="button"
                  onClick={handleConfirmBill}
                  className="w-full py-3 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs flex items-center justify-center gap-2 shadow-md shadow-emerald-500/20"
                >
                  <span>{category === 'LPG_GAS' ? 'Book Cylinder & Pay via UPI' : 'Confirm & Pay via UPI'}</span>
                  <ArrowRight className="w-4 h-4" />
                </button>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
};
