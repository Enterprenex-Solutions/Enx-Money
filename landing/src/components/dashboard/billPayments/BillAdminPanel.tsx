import React, { useState, useEffect, useCallback } from 'react';
import { ShieldAlert, Download, RefreshCw, RotateCcw, Settings2 } from 'lucide-react';
import { billPaymentApi, type BillTransaction } from '../../../services/billPaymentService';

export const BillAdminPanel: React.FC = () => {
  const [transactions, setTransactions] = useState<BillTransaction[]>([]);
  const [summary, setSummary] = useState<Record<string, unknown> | null>(null);
  const [category, setCategory] = useState('ALL');
  const [status, setStatus] = useState('ALL');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const loadAdminData = useCallback(async () => {
    setError(null);
    try {
      const [sumRes, txRes] = await Promise.all([
        billPaymentApi.adminGetSummary(),
        billPaymentApi.adminListTransactions({ category, status, from, to }),
      ]);
      setSummary(sumRes);
      setTransactions(txRes.transactions || []);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Admin authorization required');
    }
  }, [category, status, from, to]);

  useEffect(() => {
    loadAdminData();
  }, [loadAdminData]);

  const handleExportCsv = async () => {
    try {
      const url = billPaymentApi.adminExportCsvUrl({ category, status, from, to });
      const res = await fetch(url, {
        headers: { Authorization: `Bearer ${localStorage.getItem('enx_token') || ''}` },
      });
      if (!res.ok) throw new Error('Failed to export report');
      const csvText = await res.text();
      const blob = new Blob([csvText], { type: 'text/csv;charset=utf-8' });
      const link = document.createElement('a');
      link.href = URL.createObjectURL(blob);
      link.download = 'enx_bill_payments_report.csv';
      link.click();
    } catch (err: unknown) {
      setNotice(err instanceof Error ? err.message : 'Export failed');
    }
  };

  if (error) {
    return (
      <div className="bg-white rounded-2xl border border-rose-200 p-8 text-center space-y-2">
        <ShieldAlert className="w-8 h-8 text-rose-500 mx-auto" />
        <h4 className="text-sm font-bold text-slate-900">Admin Access Restricted</h4>
        <p className="text-xs text-slate-600">{error}</p>
      </div>
    );
  }

  const providerConfig = (summary?.providerConfig as Record<string, unknown>) || {};
  const providerHealth = (summary?.providerHealth as Record<string, unknown>) || {};
  const breakdown = (summary?.categoryBreakdown as Record<string, { count: number; volumePaise: number }>) || {};

  return (
    <div className="space-y-5">
      {/* KPI Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white rounded-2xl border border-slate-200 p-4">
          <div className="text-[11px] font-bold text-slate-500 uppercase">Total Bill Volume</div>
          <div className="text-xl font-black text-slate-900 mt-1">
            ₹{(Number(summary?.totalVolumePaise || 0) / 100).toFixed(2)}
          </div>
          <div className="text-[11px] text-slate-500 mt-0.5">
            {String(summary?.totalTransactions || 0)} Tx • {String(summary?.successCount || 0)} Successful
          </div>
        </div>
        <div className="bg-white rounded-2xl border border-slate-200 p-4">
          <div className="text-[11px] font-bold text-emerald-700 uppercase">ENX Net Earnings</div>
          <div className="text-xl font-black text-emerald-700 mt-1">
            ₹{(Number(summary?.netEarningsPaise || 0) / 100).toFixed(2)}
          </div>
          <div className="text-[11px] text-slate-500 mt-0.5">
            Comm: ₹{(Number(summary?.providerCommissionPaise || 0) / 100).toFixed(2)} • Charges: ₹{(Number(summary?.providerChargesPaise || 0) / 100).toFixed(2)} • Fee: ₹0
          </div>
          <div className="text-[10px] text-slate-400 mt-0.5">
            Refund Adj: ₹{(Number(summary?.refundAdjustmentPaise || 0) / 100).toFixed(2)} ({String(summary?.commissionSource || 'SANDBOX_SIMULATED')})
          </div>
        </div>
        <div className="bg-white rounded-2xl border border-slate-200 p-4">
          <div className="text-[11px] font-bold text-amber-600 uppercase">Pending / Failed</div>
          <div className="text-xl font-black text-amber-600 mt-1">
            {String(summary?.pendingCount || 0)} / <span className="text-rose-600">{String(summary?.failedCount || 0)}</span>
          </div>
          <div className="text-[11px] text-slate-500 mt-0.5">Reconcile pending or refund failed</div>
        </div>
        <div className="bg-white rounded-2xl border border-slate-200 p-4">
          <div className="text-[11px] font-bold text-blue-600 uppercase">Provider API Health</div>
          <div className="text-sm font-black text-slate-900 mt-1 flex items-center gap-1.5">
            <Settings2 className="w-4 h-4 text-blue-600" />
            <span>{String(providerHealth.status || 'HEALTHY')} ({String(providerConfig.providerMode || 'mock').toUpperCase()})</span>
          </div>
          <div className="text-[11px] text-slate-500 mt-0.5">
            Latency: {String(providerHealth.latencyMs || 0)}ms • Creds: {providerConfig.liveCredentialsReady ? 'Ready' : 'Sandbox'}
          </div>
        </div>
      </div>

      {/* Category Breakdown Row */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        {[
          { key: 'MOBILE_RECHARGE', label: 'Mobile Recharge' },
          { key: 'ELECTRICITY', label: 'Electricity Bills' },
          { key: 'GAS', label: 'Gas (LPG + Piped)' },
          { key: 'FINANCIAL', label: 'FASTag / Loan / Card' },
        ].map((item) => {
          const stats = breakdown[item.key] || { count: 0, volumePaise: 0 };
          return (
            <div key={item.key} className="bg-white rounded-xl border border-slate-200 px-4 py-3 flex items-center justify-between">
              <div>
                <div className="text-[11px] font-semibold text-slate-500">{item.label}</div>
                <div className="text-sm font-black text-slate-900">₹{(stats.volumePaise / 100).toFixed(2)}</div>
              </div>
              <span className="px-2 py-0.5 rounded-full bg-blue-50 text-blue-700 text-[11px] font-bold">
                {stats.count} tx
              </span>
            </div>
          );
        })}
      </div>

      {/* Filters & Export */}
      <div className="bg-white rounded-2xl border border-slate-200 p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h4 className="text-sm font-bold text-slate-900">Admin Transaction Monitor</h4>
          <div className="flex flex-wrap items-center gap-2">
            <input type="date" value={from} onChange={(e) => setFrom(e.target.value)} className="px-2.5 py-1.5 text-xs rounded-xl border border-slate-200" />
            <input type="date" value={to} onChange={(e) => setTo(e.target.value)} className="px-2.5 py-1.5 text-xs rounded-xl border border-slate-200" />
            <select value={category} onChange={(e) => setCategory(e.target.value)} className="px-2.5 py-1.5 text-xs rounded-xl border border-slate-200 bg-white">
              <option value="ALL">All Categories</option>
              <option value="MOBILE_RECHARGE">Mobile Recharge</option>
              <option value="DTH">DTH</option>
              <option value="DATA_CARD">Data Card</option>
              <option value="ELECTRICITY">Electricity</option>
              <option value="LPG_GAS">LPG Gas</option>
              <option value="PIPED_GAS">Piped Gas</option>
              <option value="WATER">Water</option>
              <option value="BROADBAND">Broadband</option>
              <option value="LANDLINE">Landline</option>
              <option value="FASTAG">FASTag</option>
              <option value="INSURANCE">Insurance</option>
              <option value="LOAN_REPAYMENT">Loan Repayment</option>
              <option value="CREDIT_CARD">Credit Card</option>
              <option value="OTHER_BBPS">Other BBPS</option>
            </select>
            <select value={status} onChange={(e) => setStatus(e.target.value)} className="px-2.5 py-1.5 text-xs rounded-xl border border-slate-200 bg-white">
              <option value="ALL">All Statuses</option>
              <option value="SUCCESS">SUCCESS</option>
              <option value="PROCESSING">PROCESSING</option>
              <option value="PAYMENT_SUCCESS">PAYMENT_SUCCESS</option>
              <option value="FAILED">FAILED</option>
              <option value="REFUND_PENDING">REFUND_PENDING</option>
              <option value="REFUNDED">REFUNDED</option>
            </select>
            <button
              type="button"
              onClick={handleExportCsv}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-blue-600 text-white font-bold text-xs hover:bg-blue-700"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Export CSV</span>
            </button>
          </div>
        </div>

        {notice && <div className="text-xs text-blue-700 bg-blue-50 rounded-xl px-3 py-2">{notice}</div>}

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs border-collapse">
            <thead>
              <tr className="border-b border-slate-200 text-slate-500 text-[11px] uppercase">
                <th className="py-2 px-3">ID / User</th>
                <th className="py-2 px-3">Biller</th>
                <th className="py-2 px-3">Amount</th>
                <th className="py-2 px-3">Provider Ref</th>
                <th className="py-2 px-3">Status</th>
                <th className="py-2 px-3 text-right">Admin Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {transactions.map((tx) => (
                <tr key={tx.id}>
                  <td className="py-2.5 px-3 font-mono text-[10px]">
                    <div className="font-bold text-slate-900">{tx.id.slice(0, 8)}...</div>
                    <div className="text-slate-500">User #{tx.userId}</div>
                  </td>
                  <td className="py-2.5 px-3">
                    <div className="font-bold">{tx.billerName}</div>
                    <div className="text-[10px] text-slate-500">{tx.maskedAccountRef}</div>
                  </td>
                  <td className="py-2.5 px-3 font-bold">₹{(tx.amountPaise / 100).toFixed(2)}</td>
                  <td className="py-2.5 px-3 font-mono text-[10px]">{tx.providerTxRef || 'Pending'}</td>
                  <td className="py-2.5 px-3 font-bold">{tx.status}</td>
                  <td className="py-2.5 px-3 text-right space-x-1.5">
                    {['PROCESSING', 'PAYMENT_SUCCESS'].includes(tx.status) && (
                      <button
                        type="button"
                        onClick={async () => {
                          await billPaymentApi.adminReconcile(tx.id);
                          setNotice(`Reconciled ${tx.id.slice(0, 8)}`);
                          loadAdminData();
                        }}
                        className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-indigo-50 text-indigo-700 font-bold text-[11px]"
                      >
                        <RefreshCw className="w-3 h-3" /> Reconcile
                      </button>
                    )}
                    {tx.gatewayPaymentId && tx.status !== 'REFUNDED' && (
                      <button
                        type="button"
                        onClick={async () => {
                          await billPaymentApi.adminRefund(tx.id, 'Admin initiated refund');
                          setNotice(`Refunded ${tx.id.slice(0, 8)}`);
                          loadAdminData();
                        }}
                        className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-rose-50 text-rose-700 font-bold text-[11px]"
                      >
                        <RotateCcw className="w-3 h-3" /> Refund
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};
