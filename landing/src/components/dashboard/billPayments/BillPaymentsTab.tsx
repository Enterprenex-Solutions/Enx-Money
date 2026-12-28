import React, { useState } from 'react';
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
} from 'lucide-react';
import { type BillCategoryId } from '../../../services/billPaymentService';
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
  icon: React.ComponentType<{ className?: string }>;
  accent: string;
}> = [
  { id: 'MOBILE_RECHARGE', label: 'Mobile Recharge', subtitle: 'Jio, Airtel, Vi, BSNL', icon: Smartphone, accent: 'bg-blue-50 text-blue-600' },
  { id: 'ELECTRICITY', label: 'Electricity Bill', subtitle: 'State Power Boards', icon: Zap, accent: 'bg-amber-50 text-amber-600' },
  { id: 'LPG_GAS', label: 'LPG Gas Booking', subtitle: 'Indane, Bharat, HP', icon: Flame, accent: 'bg-orange-50 text-orange-600' },
  { id: 'PIPED_GAS', label: 'Piped Gas Bill', subtitle: 'MGL, IGL, Adani PNG', icon: Gauge, accent: 'bg-teal-50 text-teal-600' },
  { id: 'WATER', label: 'Water Bill', subtitle: 'Municipal Water Boards', icon: Droplets, accent: 'bg-cyan-50 text-cyan-600' },
  { id: 'DTH', label: 'DTH Recharge', subtitle: 'Tata Play, Airtel TV', icon: Tv, accent: 'bg-indigo-50 text-indigo-600' },
  { id: 'BROADBAND', label: 'Broadband', subtitle: 'Fiber & High-Speed', icon: Wifi, accent: 'bg-violet-50 text-violet-600' },
  { id: 'LANDLINE', label: 'Landline', subtitle: 'Fixed Line Bills', icon: Phone, accent: 'bg-slate-100 text-slate-700' },
  { id: 'FASTAG', label: 'FASTag Recharge', subtitle: 'Instant Toll Top-up', icon: Car, accent: 'bg-emerald-50 text-emerald-600' },
  { id: 'INSURANCE', label: 'Insurance Premium', subtitle: 'LIC & Policy Renewal', icon: Shield, accent: 'bg-rose-50 text-rose-600' },
  { id: 'OTHER_BBPS', label: 'Other BBPS Bills', subtitle: 'Tax & Education', icon: LayoutGrid, accent: 'bg-blue-50 text-blue-700' },
];

export const BillPaymentsTab: React.FC = () => {
  const { user } = useAuth();
  const [subView, setSubView] = useState<'PAY' | 'HISTORY' | 'ADMIN'>('PAY');
  const [selectedCategory, setSelectedCategory] = useState<BillCategoryId>('MOBILE_RECHARGE');
  const [refreshTrigger, setRefreshTrigger] = useState(0);
  const [checkoutRequest, setCheckoutRequest] = useState<{
    category: BillCategoryId;
    title: string;
    billerId: string;
    billerName: string;
    accountReference: string;
    amountPaise: number;
    payload: Record<string, unknown>;
  } | null>(null);

  const isAdmin = String(user?.role || '').toLowerCase() === 'admin';
  const activeCatObj = CATEGORIES.find((c) => c.id === selectedCategory) || CATEGORIES[0];

  return (
    <div className="space-y-6">
      {/* Header Banner */}
      <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-sm flex flex-wrap items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2">
            <h2 className="text-lg font-black text-slate-900 font-display">Bill Payments & Recharge</h2>
            <span className="px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-emerald-100 text-emerald-700">
              BBPS & UPI
            </span>
          </div>
          <p className="text-xs text-slate-500 mt-0.5">
            Pay electricity, gas, water, FASTag, insurance & recharge mobiles with verified UPI checkout.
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
          {/* 11 Categories Grid */}
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-6 gap-3">
            {CATEGORIES.map((cat) => {
              const Icon = cat.icon;
              const isSelected = selectedCategory === cat.id;
              return (
                <button
                  key={cat.id}
                  type="button"
                  onClick={() => setSelectedCategory(cat.id)}
                  className={`p-3.5 rounded-2xl border text-left transition-all ${
                    isSelected
                      ? 'bg-white border-blue-600 ring-2 ring-blue-500/20 shadow-md'
                      : 'bg-white border-slate-200 hover:border-blue-300 hover:shadow-sm'
                  }`}
                >
                  <div className={`w-9 h-9 rounded-xl ${cat.accent} flex items-center justify-center mb-2.5`}>
                    <Icon className="w-4 h-4" />
                  </div>
                  <div className="text-xs font-bold text-slate-900 leading-tight">{cat.label}</div>
                  <div className="text-[10px] text-slate-500 mt-0.5 truncate">{cat.subtitle}</div>
                </button>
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
