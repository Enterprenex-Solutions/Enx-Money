import React, { useState, useRef } from 'react';
import {
  X,
  ShieldCheck,
  Smartphone,
  CheckCircle2,
  XCircle,
  Clock,
  AlertTriangle,
  Loader2,
  Download,
  ExternalLink,
} from 'lucide-react';
import {
  billPaymentApi,
  type BillCategoryId,
  type BillTransaction,
  generateIdempotencyKey,
  type InitiatePaymentResponse,
} from '../../../services/billPaymentService';

declare global {
  interface Window {
    Razorpay?: new (options: Record<string, unknown>) => { open: () => void };
  }
}

interface UpiCheckoutModalProps {
  request: {
    category: BillCategoryId;
    title: string;
    billerId: string;
    billerName: string;
    accountReference: string;
    amountPaise: number;
    payload: Record<string, unknown>;
  };
  onClose: () => void;
  onCompleted: () => void;
}

const UPI_APP_OPTIONS = [
  { id: 'UPI_GPAY', label: 'Google Pay', sub: 'Instant UPI App Checkout', badge: 'GPay' },
  { id: 'UPI_PHONEPE', label: 'PhonePe', sub: 'UPI Intent / Collect', badge: 'PhonePe' },
  { id: 'UPI_PAYTM', label: 'Paytm', sub: 'UPI / Wallet Linked', badge: 'Paytm' },
  { id: 'UPI_OTHER', label: 'Other UPI Apps', sub: 'BHIM, CRED, Amazon Pay & Razorpay', badge: 'UPI' },
];

export const UpiCheckoutModal: React.FC<UpiCheckoutModalProps> = ({ request, onClose, onCompleted }) => {
  const [selectedApp, setSelectedApp] = useState('UPI_GPAY');
  const [stage, setStage] = useState<'SELECT' | 'PROCESSING' | 'AWAITING_GATEWAY' | 'RESULT'>('SELECT');
  const [session, setSession] = useState<InitiatePaymentResponse | null>(null);
  const [finalTx, setFinalTx] = useState<BillTransaction | null>(null);
  const [error, setError] = useState<string | null>(null);
  const idempotencyKeyRef = useRef<string>(generateIdempotencyKey());

  const loadRazorpaySdk = (): Promise<boolean> => {
    if (window.Razorpay) return Promise.resolve(true);
    return new Promise((resolve) => {
      const script = document.createElement('script');
      script.src = 'https://checkout.razorpay.com/v1/checkout.js';
      script.onload = () => resolve(true);
      script.onerror = () => resolve(false);
      document.body.appendChild(script);
    });
  };

  const handleStartPayment = async (simulateOutcome?: string) => {
    setStage('PROCESSING');
    setError(null);
    try {
      const initiated = await billPaymentApi.initiatePayment(
        {
          ...request.payload,
          paymentMethod: selectedApp,
          simulateOutcome,
        },
        idempotencyKeyRef.current
      );
      setSession(initiated);

      if (initiated.payment._simulated || !initiated.payment.key_id) {
        setStage('AWAITING_GATEWAY');
        return;
      }

      const sdkLoaded = await loadRazorpaySdk();
      if (!sdkLoaded || !window.Razorpay) {
        setStage('AWAITING_GATEWAY');
        return;
      }

      const rzp = new window.Razorpay({
        key: initiated.payment.key_id,
        amount: initiated.payment.amount,
        currency: initiated.payment.currency,
        name: 'ENX Money',
        description: request.title,
        order_id: initiated.payment.order_id,
        prefill: { method: 'upi' },
        theme: { color: '#2563EB' },
        handler: async (resp: {
          razorpay_order_id: string;
          razorpay_payment_id: string;
          razorpay_signature: string;
        }) => {
          setStage('PROCESSING');
          try {
            const verified = await billPaymentApi.verifyPayment({
              transactionId: initiated.transaction.id,
              order_id: resp.razorpay_order_id,
              payment_id: resp.razorpay_payment_id,
              razorpay_signature: resp.razorpay_signature,
            });
            setFinalTx(verified.transaction);
            setStage('RESULT');
            onCompleted();
          } catch (err: unknown) {
            setError(err instanceof Error ? err.message : 'Payment verification failed');
            setStage('RESULT');
          }
        },
        modal: {
          ondismiss: async () => {
            await handleCancelCheckout(initiated.transaction.id, initiated.payment.order_id);
          },
        },
      });
      rzp.open();
      setStage('AWAITING_GATEWAY');
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Unable to initiate payment');
      setStage('SELECT');
    }
  };

  const handleSandboxComplete = async () => {
    if (!session) return;
    setStage('PROCESSING');
    setError(null);
    try {
      const res = await fetch('/api/bill-payments/payment/sandbox-simulate', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${localStorage.getItem('enx_token') || ''}`,
        },
        body: JSON.stringify({
          transactionId: session.transaction.id,
          order_id: session.payment.order_id,
        }),
      });
      const payload = await res.json();
      if (!res.ok || payload.success === false) {
        throw new Error(payload.message || 'Sandbox verification failed');
      }
      setFinalTx(payload.data.transaction);
      setStage('RESULT');
      onCompleted();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Verification failed');
      setStage('AWAITING_GATEWAY');
    }
  };

  const handleCancelCheckout = async (txId?: string, orderId?: string) => {
    const id = txId || session?.transaction.id;
    const ord = orderId || session?.payment.order_id;
    if (!id) {
      onClose();
      return;
    }
    setStage('PROCESSING');
    try {
      const res = await billPaymentApi.cancelPayment({
        transactionId: id,
        order_id: ord,
        reason: 'Cancelled by user during UPI checkout',
      });
      setFinalTx(res.transaction);
      setStage('RESULT');
      onCompleted();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Cancellation failed');
      setStage('RESULT');
    }
  };

  const handleDownloadReceipt = async () => {
    if (!finalTx) return;
    try {
      const receipt = await billPaymentApi.getReceipt(finalTx.id);
      const text = [
        'ENX MONEY — BILL PAYMENT RECEIPT',
        '=======================================',
        `Receipt No:      ${receipt.receiptNumber}`,
        `Transaction ID:  ${receipt.transactionId}`,
        `Category:        ${receipt.category}`,
        `Biller:          ${receipt.billerName}`,
        `Account Ref:     ${receipt.maskedAccountRef}`,
        `Amount:          INR ${receipt.amountRupees}`,
        `Payment Method:  ${receipt.paymentMethod}`,
        `Gateway Ref:     ${receipt.gatewayPaymentId || 'N/A'}`,
        `Provider Ref:    ${receipt.providerTxRef || 'N/A'}`,
        `Status:          ${receipt.status}`,
        `Date:            ${receipt.createdAt}`,
      ].join('\n');
      const blob = new Blob([text], { type: 'text/plain;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `${receipt.receiptNumber}.txt`;
      a.click();
      URL.revokeObjectURL(url);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Receipt unavailable');
    }
  };

  return (
    <div className="fixed inset-0 z-[120] flex items-center justify-center p-4 bg-slate-900/65 backdrop-blur-sm">
      <div className="w-full max-w-md bg-white rounded-2xl shadow-2xl border border-slate-200 overflow-hidden">
        {/* Header */}
        <div className="px-6 py-4 bg-gradient-to-r from-blue-600 to-indigo-700 text-white flex items-center justify-between">
          <div>
            <h3 className="text-sm font-bold">{request.title}</h3>
            <p className="text-[11px] text-blue-100">Secure UPI & Razorpay Checkout</p>
          </div>
          <button onClick={onClose} className="text-white/80 hover:text-white">
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-6 space-y-4">
          {/* Amount Summary with Zero Convenience Fee */}
          <div className="rounded-xl bg-slate-50 border border-slate-200 p-4 space-y-2.5">
            <div className="flex items-center justify-between">
              <div>
                <div className="text-[11px] text-slate-500 font-medium">{request.billerName}</div>
                <div className="text-xs font-mono font-bold text-slate-800">{request.accountReference}</div>
              </div>
              <div className="text-right text-xs font-bold text-slate-700">
                Bill / Plan: ₹{(request.amountPaise / 100).toFixed(2)}
              </div>
            </div>
            <div className="flex items-center justify-between text-[11px] text-emerald-700 font-semibold">
              <span>ENX Money Convenience Fee</span>
              <span>₹0.00 (Zero Fee)</span>
            </div>
            <div className="pt-2 border-t border-slate-200 flex items-center justify-between">
              <div className="text-[10px] uppercase tracking-wider text-slate-500 font-bold">Total Payable</div>
              <div className="text-xl font-black text-blue-600">₹{(request.amountPaise / 100).toFixed(2)}</div>
            </div>
          </div>

          {stage === 'SELECT' && (
            <>
              <div className="space-y-2">
                <label className="block text-xs font-bold text-slate-700">Choose UPI Payment App</label>
                {UPI_APP_OPTIONS.map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => setSelectedApp(opt.id)}
                    className={`w-full flex items-center justify-between p-3 rounded-xl border text-left transition-all ${
                      selectedApp === opt.id
                        ? 'border-blue-600 bg-blue-50/70 ring-2 ring-blue-500/20'
                        : 'border-slate-200 hover:bg-slate-50'
                    }`}
                  >
                    <div className="flex items-center gap-3">
                      <span className="w-10 h-8 rounded-lg bg-slate-900 text-white text-[10px] font-black flex items-center justify-center">
                        {opt.badge}
                      </span>
                      <div>
                        <div className="text-xs font-bold text-slate-900">{opt.label}</div>
                        <div className="text-[11px] text-slate-500">{opt.sub}</div>
                      </div>
                    </div>
                    <Smartphone className="w-4 h-4 text-slate-400" />
                  </button>
                ))}
              </div>

              {error && (
                <div className="rounded-xl bg-rose-50 border border-rose-200 p-3 text-xs text-rose-700 font-medium">
                  {error}
                </div>
              )}

              <div className="flex items-center gap-2 text-[11px] text-slate-500">
                <ShieldCheck className="w-4 h-4 text-emerald-600 shrink-0" />
                <span>Protected by server-side signature verification & idempotency guard.</span>
              </div>

              <button
                type="button"
                onClick={() => handleStartPayment()}
                className="w-full py-3 rounded-xl bg-blue-600 hover:bg-blue-700 text-white font-bold text-xs shadow-md shadow-blue-500/20"
              >
                Proceed to Pay ₹{(request.amountPaise / 100).toFixed(2)}
              </button>
            </>
          )}

          {stage === 'PROCESSING' && (
            <div className="py-10 flex flex-col items-center justify-center space-y-3 text-center">
              <Loader2 className="w-10 h-10 text-blue-600 animate-spin" />
              <div className="text-sm font-bold text-slate-900">Verifying Payment & Settling Bill...</div>
              <p className="text-xs text-slate-500">Please do not close or refresh this window.</p>
            </div>
          )}

          {stage === 'AWAITING_GATEWAY' && session && (
            <div className="space-y-4">
              {session.payment.upi_intent_url && (
                <a
                  href={session.payment.upi_intent_url}
                  className="w-full py-2.5 rounded-xl border border-blue-600 text-blue-600 font-bold text-xs flex items-center justify-center gap-2 hover:bg-blue-50"
                >
                  <ExternalLink className="w-4 h-4" />
                  <span>Open Installed UPI App</span>
                </a>
              )}

              {session.payment._simulated && (
                <div className="rounded-xl bg-amber-50 border border-amber-200 p-4 space-y-3">
                  <div className="flex items-center gap-2 text-amber-800 text-xs font-bold">
                    <AlertTriangle className="w-4 h-4 shrink-0" />
                    <span>Sandbox Mode Active — Complete Server-Verified Payment</span>
                  </div>
                  <p className="text-[11px] text-amber-700">
                    Order <code className="font-mono">{session.payment.order_id}</code> created. Never assume success client-side—verify signature on server:
                  </p>
                  <div className="grid grid-cols-1 gap-2">
                    <button
                      type="button"
                      onClick={handleSandboxComplete}
                      className="w-full py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs"
                    >
                      Verify & Complete Payment
                    </button>
                    <button
                      type="button"
                      onClick={() => handleCancelCheckout()}
                      className="w-full py-2 rounded-xl border border-slate-300 text-slate-700 font-semibold text-xs hover:bg-slate-100"
                    >
                      Cancel Payment
                    </button>
                  </div>
                </div>
              )}

              {error && (
                <div className="rounded-xl bg-rose-50 border border-rose-200 p-3 text-xs text-rose-700">
                  {error}
                </div>
              )}
            </div>
          )}

          {stage === 'RESULT' && finalTx && (
            <div className="space-y-4 text-center">
              {finalTx.status === 'SUCCESS' ? (
                <div className="py-3 space-y-2">
                  <CheckCircle2 className="w-12 h-12 text-emerald-600 mx-auto" />
                  <h4 className="text-base font-black text-slate-900">Bill Paid Successfully!</h4>
                  <p className="text-xs text-slate-500">
                    Provider Ref: <span className="font-mono font-semibold">{finalTx.providerTxRef}</span>
                  </p>
                </div>
              ) : finalTx.status === 'PROCESSING' || finalTx.status === 'PAYMENT_PENDING' ? (
                <div className="py-3 space-y-2">
                  <Clock className="w-12 h-12 text-amber-500 mx-auto" />
                  <h4 className="text-base font-black text-slate-900">Settlement Pending ({finalTx.status})</h4>
                  <p className="text-xs text-slate-500">
                    Your payment is captured. You can reconcile status from Transaction History.
                  </p>
                </div>
              ) : (
                <div className="py-3 space-y-2">
                  <XCircle className="w-12 h-12 text-rose-600 mx-auto" />
                  <h4 className="text-base font-black text-slate-900">Status: {finalTx.status}</h4>
                  <p className="text-xs text-rose-600">{finalTx.failureReason || 'Transaction did not complete.'}</p>
                  {finalTx.refundRef && (
                    <p className="text-xs text-emerald-700 font-semibold">
                      Refund Processed: {finalTx.refundRef}
                    </p>
                  )}
                </div>
              )}

              <div className="flex gap-2">
                {['SUCCESS', 'PROCESSING', 'PAYMENT_SUCCESS', 'REFUNDED', 'REFUND_PENDING'].includes(finalTx.status) && (
                  <button
                    type="button"
                    onClick={handleDownloadReceipt}
                    className="flex-1 py-2.5 rounded-xl border border-blue-600 text-blue-600 font-bold text-xs flex items-center justify-center gap-1.5 hover:bg-blue-50"
                  >
                    <Download className="w-4 h-4" />
                    <span>Download Receipt</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={onClose}
                  className="flex-1 py-2.5 rounded-xl bg-slate-900 text-white font-bold text-xs"
                >
                  Done
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
