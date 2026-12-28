import React, { useState, useEffect, useCallback } from 'react';
import { RefreshCw, Download, RotateCcw, Search, Receipt, Loader2 } from 'lucide-react';
import { billPaymentApi, type BillTransaction } from '../../../services/billPaymentService';

const STATUS_BADGE: Record<string, string> = {
  INITIATED: 'bg-slate-100 text-slate-700',
  PAYMENT_PENDING: 'bg-amber-100 text-amber-800',
  PAYMENT_SUCCESS: 'bg-blue-100 text-blue-800',
  PROCESSING: 'bg-indigo-100 text-indigo-800',
  SUCCESS: 'bg-emerald-100 text-emerald-800',
  FAILED: 'bg-rose-100 text-rose-800',
  REFUND_PENDING: 'bg-orange-100 text-orange-800',
  REFUNDED: 'bg-purple-100 text-purple-800',
};

export const BillTransactionsPanel: React.FC<{ refreshTrigger?: number }> = ({ refreshTrigger }) => {
  const [transactions, setTransactions] = useState<BillTransaction[]>([]);
  const [statusFilter, setStatusFilter] = useState('ALL');
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const loadHistory = useCallback(async () => {
    setLoading(true);
    try {
      const res = await billPaymentApi.getTransactions({
        status: statusFilter,
        search: search || undefined,
      });
      setTransactions(res.transactions || []);
    } catch (err: unknown) {
      setNotice(err instanceof Error ? err.message : 'Unable to load transactions');
    } finally {
      setLoading(false);
    }
  }, [statusFilter, search]);

  useEffect(() => {
    loadHistory();
  }, [loadHistory, refreshTrigger]);

  const handleReconcile = async (id: string) => {
    setBusyId(id);
    setNotice(null);
    try {
      const res = await billPaymentApi.reconcileTransaction(id);
      setNotice(`Reconciled ${id.slice(0, 8)}: ${res.transaction.status}`);
      await loadHistory();
    } catch (err: unknown) {
      setNotice(err instanceof Error ? err.message : 'Reconciliation failed');
    } finally {
      setBusyId(null);
    }
  };

  const handleRefund = async (id: string) => {
    setBusyId(id);
    setNotice(null);
    try {
      const res = await billPaymentApi.refundTransaction(id, 'Customer requested refund');
      setNotice(`Refund ${res.transaction.refundStatus}: ${res.transaction.refundRef}`);
      await loadHistory();
    } catch (err: unknown) {
      setNotice(err instanceof Error ? err.message : 'Refund failed');
    } finally {
      setBusyId(null);
    }
  };

  const handleDownloadReceipt = async (id: string) => {
    try {
      const receipt = await billPaymentApi.getReceipt(id);
      const lines = [
        'ENX MONEY — BILL PAYMENT RECEIPT',
        `Receipt No:      ${receipt.receiptNumber}`,
        `Transaction ID:  ${receipt.transactionId}`,
        `Category:        ${receipt.category}`,
        `Biller:          ${receipt.billerName}`,
        `Account Ref:     ${receipt.maskedAccountRef}`,
        `Amount:          INR ${receipt.amountRupees}`,
        `Gateway Ref:     ${receipt.gatewayPaymentId || 'N/A'}`,
        `Provider Ref:    ${receipt.providerTxRef || 'N/A'}`,
        `Status:          ${receipt.status}`,
        `Created At:      ${receipt.createdAt}`,
      ].join('\n');
      const blob = new Blob([lines], { type: 'text/plain;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `${receipt.receiptNumber}.txt`;
      a.click();
      URL.revokeObjectURL(url);
    } catch (err: unknown) {
      setNotice(err instanceof Error ? err.message : 'Receipt unavailable');
    }
  };

  return (
    <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-sm space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3 className="text-sm font-bold text-slate-900">Bill Payment & Recharge History</h3>
          <p className="text-[11px] text-slate-500">Masked account details, gateway references & reconciliation</p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="relative">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-2.5" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search biller or ref..."
              className="pl-8 pr-3 py-1.5 text-xs rounded-xl border border-slate-200 focus:outline-none focus:ring-2 focus:ring-blue-500"
            />
          </div>
          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className="px-3 py-1.5 text-xs font-semibold rounded-xl border border-slate-200 bg-white"
          >
            <option value="ALL">All Statuses</option>
            <option value="SUCCESS">SUCCESS</option>
            <option value="PROCESSING">PROCESSING</option>
            <option value="PAYMENT_PENDING">PAYMENT_PENDING</option>
            <option value="PAYMENT_SUCCESS">PAYMENT_SUCCESS</option>
            <option value="FAILED">FAILED</option>
            <option value="REFUND_PENDING">REFUND_PENDING</option>
            <option value="REFUNDED">REFUNDED</option>
          </select>
          <button
            type="button"
            onClick={loadHistory}
            className="p-2 rounded-xl border border-slate-200 hover:bg-slate-50 text-slate-600"
            title="Refresh"
          >
            <RefreshCw className="w-4 h-4" />
          </button>
        </div>
      </div>

      {notice && (
        <div className="rounded-xl bg-blue-50 border border-blue-200 px-3 py-2 text-xs text-blue-800 font-medium">
          {notice}
        </div>
      )}

      {loading ? (
        <div className="space-y-2.5">
          {[1, 2, 3].map((i) => (
            <div key={i} className="h-16 rounded-xl bg-slate-100 animate-pulse" />
          ))}
        </div>
      ) : transactions.length === 0 ? (
        <div className="py-12 text-center space-y-2">
          <Receipt className="w-8 h-8 text-slate-300 mx-auto" />
          <p className="text-xs font-semibold text-slate-500">No bill payment transactions yet.</p>
        </div>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="border-b border-slate-200 text-slate-500 text-[11px] uppercase">
                <th className="py-2.5 px-3">Biller & Category</th>
                <th className="py-2.5 px-3">Account</th>
                <th className="py-2.5 px-3">Amount</th>
                <th className="py-2.5 px-3">References</th>
                <th className="py-2.5 px-3">Status</th>
                <th className="py-2.5 px-3 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {transactions.map((tx) => (
                <tr key={tx.id} className="hover:bg-slate-50/70">
                  <td className="py-3 px-3">
                    <div className="font-bold text-slate-900">{tx.billerName}</div>
                    <div className="text-[10px] text-slate-500">{tx.category} • {new Date(tx.createdAt).toLocaleString()}</div>
                  </td>
                  <td className="py-3 px-3 font-mono font-semibold text-slate-700">{tx.maskedAccountRef}</td>
                  <td className="py-3 px-3 font-black text-slate-900">₹{(tx.amountPaise / 100).toFixed(2)}</td>
                  <td className="py-3 px-3 font-mono text-[10px] text-slate-500">
                    <div>GW: {tx.gatewayPaymentId || tx.gatewayOrderId || '—'}</div>
                    <div>BBPS: {tx.providerTxRef || '—'}</div>
                  </td>
                  <td className="py-3 px-3">
                    <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${STATUS_BADGE[tx.status] || 'bg-slate-100 text-slate-700'}`}>
                      {tx.status}
                    </span>
                  </td>
                  <td className="py-3 px-3 text-right space-x-1.5 whitespace-nowrap">
                    {['PAYMENT_SUCCESS', 'PROCESSING'].includes(tx.status) && (
                      <button
                        type="button"
                        disabled={busyId === tx.id}
                        onClick={() => handleReconcile(tx.id)}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-indigo-50 text-indigo-700 font-bold text-[11px] hover:bg-indigo-100"
                      >
                        {busyId === tx.id ? <Loader2 className="w-3 h-3 animate-spin" /> : <RefreshCw className="w-3 h-3" />}
                        <span>Reconcile</span>
                      </button>
                    )}
                    {['FAILED', 'PROCESSING', 'PAYMENT_SUCCESS'].includes(tx.status) && tx.gatewayPaymentId && (
                      <button
                        type="button"
                        disabled={busyId === tx.id}
                        onClick={() => handleRefund(tx.id)}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-amber-50 text-amber-800 font-bold text-[11px] hover:bg-amber-100"
                      >
                        <RotateCcw className="w-3 h-3" />
                        <span>Refund</span>
                      </button>
                    )}
                    {['SUCCESS', 'PROCESSING', 'PAYMENT_SUCCESS', 'REFUND_PENDING', 'REFUNDED'].includes(tx.status) && (
                      <button
                        type="button"
                        onClick={() => handleDownloadReceipt(tx.id)}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-slate-100 text-slate-700 font-bold text-[11px] hover:bg-slate-200"
                      >
                        <Download className="w-3 h-3" />
                        <span>Receipt</span>
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
};
