/**
 * ENX Money — Bill Payments & Recharge Frontend API Service
 */

export type BillCategoryId =
  | 'MOBILE_RECHARGE'
  | 'DTH'
  | 'DATA_CARD'
  | 'ELECTRICITY'
  | 'LPG_GAS'
  | 'PIPED_GAS'
  | 'WATER'
  | 'BROADBAND'
  | 'LANDLINE'
  | 'FASTAG'
  | 'INSURANCE'
  | 'LOAN_REPAYMENT'
  | 'CREDIT_CARD'
  | 'OTHER_BBPS';

export type BillTransactionStatus =
  | 'INITIATED'
  | 'PAYMENT_PENDING'
  | 'PAYMENT_SUCCESS'
  | 'PROCESSING'
  | 'SUCCESS'
  | 'FAILED'
  | 'REFUND_PENDING'
  | 'REFUNDED';

export interface BillCategory {
  id: BillCategoryId;
  name: string;
  group: string;
  supportsPlanBrowse: boolean;
  supportsBillFetch: boolean;
}

export interface BillerField {
  key: string;
  label: string;
  type: 'text' | 'tel' | 'select';
  required: boolean;
  pattern?: string;
  placeholder?: string;
  options?: string[];
}

export interface BillOperator {
  id: string;
  billerId?: string;
  billerName?: string;
  name: string;
  category: BillCategoryId;
  type?: string;
  states: string[];
  circles?: string[];
  fields: BillerField[];
  customerLookupSupported?: boolean;
  billFetchSupported?: boolean;
  rechargeSupported?: boolean;
  paymentSupported?: boolean;
}

export interface CustomerValidationResult {
  valid: boolean;
  verificationStatus?: string;
  category: BillCategoryId;
  billerId: string;
  billerName: string;
  accountReference?: string;
  maskedAccountRef: string;
  customerName: string | null;
  customerLookupSupported?: boolean;
  nameVerificationSupported?: boolean;
  verificationMessage?: string;
  connectionStatus?: string;
  billingAddress?: string;
  lpgBookingInfo?: {
    cylinderType: string;
    distributorName: string;
    bookingEligible: boolean;
    estimatedDelivery: string;
    connectionStatus?: string;
  };
  fastagAccountInfo?: {
    tagStatus: string;
    currentBalancePaise: number;
    vehicleClass: string;
  };
  dthAccountInfo?: {
    accountStatus: string;
    currentPack: string;
    nextRechargeDate: string;
  };
}

export interface RechargePlan {
  id: string;
  planCategory: string;
  name: string;
  amountPaise: number;
  validity: string;
  dailyData?: string;
  totalData?: string;
  calling?: string;
  sms?: string;
  data?: string;
  voice?: string;
  benefits?: string;
  operator: string;
  simulated?: boolean;
}

export interface SavedBiller {
  id: string;
  category: BillCategoryId;
  billerId: string;
  billerName: string;
  nickname: string;
  maskedAccountRef: string;
  createdAt: string;
  updatedAt: string;
}

export interface FetchedBill {
  billId: string;
  billNumber: string;
  customerName: string;
  consumerNumber?: string;
  maskedAccountRef?: string;
  billerId: string;
  billerName: string;
  category: BillCategoryId;
  billDate: string;
  dueDate: string;
  billingPeriod?: string;
  billAmountPaise?: number;
  outstandingAmountPaise?: number;
  convenienceFeePaise?: number;
  amountPaise: number;
  currency: string;
  partialPayAllowed?: boolean;
  lpgBookingInfo?: {
    cylinderType: string;
    distributorName: string;
    bookingEligible: boolean;
    estimatedDelivery: string;
  };
  fastagAccountInfo?: {
    tagStatus: string;
    currentBalancePaise: number;
    vehicleClass: string;
  };
  quoteId: string;
  expiresAt: number;
  simulated?: boolean;
}

export interface BillTransaction {
  id: string;
  quoteId?: string | null;
  userId: string;
  category: BillCategoryId;
  billerId: string;
  billerName: string;
  maskedAccountRef: string;
  amountPaise: number;
  currency: string;
  paymentMethod: string;
  gatewayOrderId?: string | null;
  gatewayPaymentId?: string | null;
  providerTxRef?: string | null;
  providerResponseRef?: string | null;
  status: BillTransactionStatus;
  refundStatus?: string | null;
  refundRef?: string | null;
  failureReason?: string | null;
  providerMode?: string;
  simulated?: boolean;
  paidAt?: string | null;
  reconciledAt?: string | null;
  createdAt: string;
}

export interface InitiatePaymentResponse {
  transaction: BillTransaction;
  deduplicated: boolean;
  payment: {
    intent_id: string;
    order_id: string;
    amount: number;
    currency: string;
    key_id: string | null;
    upi_apps: Array<{ id: string; name: string; packageHint?: string | null }>;
    upi_intent_url: string | null;
    _simulated: boolean;
  };
}

function getHeaders(extra: Record<string, string> = {}): Record<string, string> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    Accept: 'application/json',
    ...extra,
  };
  try {
    const token = localStorage.getItem('enx_token');
    if (token) headers['Authorization'] = `Bearer ${token}`;
  } catch {
    // Ignore localStorage access error
  }
  return headers;
}

async function requestJson<T>(url: string, options: RequestInit = {}): Promise<T> {
  const res = await fetch(url, {
    ...options,
    headers: getHeaders((options.headers as Record<string, string>) || {}),
  });
  const payload = await res.json().catch(() => ({}));
  if (!res.ok || payload.success === false) {
    throw new Error(payload.message || payload.error || `Request failed (${res.status})`);
  }
  return (payload.data !== undefined ? payload.data : payload) as T;
}

export function generateIdempotencyKey(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `idem_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
}

export const billPaymentApi = {
  getCategories: () =>
    requestJson<{ categories: BillCategory[]; providerMode: string; simulated: boolean }>('/api/bill-payments/categories'),

  getOperators: (params: { category?: string; state?: string; search?: string } = {}) => {
    const qs = new URLSearchParams();
    if (params.category) qs.set('category', params.category);
    if (params.state) qs.set('state', params.state);
    if (params.search) qs.set('search', params.search);
    return requestJson<{ operators: BillOperator[]; states: string[]; mode: string; simulated: boolean }>(
      `/api/bill-payments/operators?${qs.toString()}`
    );
  },

  detectOperator: (mobileNumber: string) =>
    requestJson<{ mobileNumber: string; operator: string; operatorName: string; circle: string; rechargeType: string }>(
      '/api/bill-payments/detect-operator',
      { method: 'POST', body: JSON.stringify({ mobileNumber }) }
    ),

  getRechargePlans: (params: { operator: string; type?: string; planCategory?: string }) => {
    const qs = new URLSearchParams();
    qs.set('operator', params.operator);
    if (params.type) qs.set('type', params.type);
    if (params.planCategory) qs.set('planCategory', params.planCategory);
    return requestJson<{ operator: string; rechargeType: string; categories: string[]; plans: RechargePlan[] }>(
      `/api/recharge/plans?${qs.toString()}`
    );
  },

  getBillerMetadata: (billerId: string) =>
    requestJson<{ biller: BillOperator; mode: string; simulated: boolean }>(
      `/api/bill-payments/billers/${encodeURIComponent(billerId)}/metadata`
    ),

  validateAccount: (payload: Record<string, unknown>) =>
    requestJson<CustomerValidationResult>(
      '/api/bill-payments/customer/validate',
      { method: 'POST', body: JSON.stringify(payload) }
    ),

  validateCustomer: (payload: Record<string, unknown>) =>
    requestJson<CustomerValidationResult>(
      '/api/bill-payments/customer/validate',
      { method: 'POST', body: JSON.stringify(payload) }
    ),

  fetchBill: (payload: Record<string, unknown>) =>
    requestJson<FetchedBill>('/api/bill-payments/fetch-bill', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  initiatePayment: (payload: Record<string, unknown>, idempotencyKey: string) =>
    requestJson<InitiatePaymentResponse>('/api/bill-payments/initiate', {
      method: 'POST',
      headers: { 'Idempotency-Key': idempotencyKey },
      body: JSON.stringify({ ...payload, idempotencyKey }),
    }),

  verifyPayment: (payload: {
    transactionId: string;
    order_id: string;
    payment_id: string;
    razorpay_signature: string;
  }) =>
    requestJson<{ transaction: BillTransaction; pendingSettlement?: boolean; billFailed?: boolean }>(
      '/api/bill-payments/payment/verify',
      { method: 'POST', body: JSON.stringify(payload) }
    ),

  cancelPayment: (payload: { transactionId: string; order_id?: string; reason?: string }) =>
    requestJson<{ transaction: BillTransaction }>('/api/bill-payments/payment/cancel', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  getTransactions: (params: { category?: string; status?: string; search?: string } = {}) => {
    const qs = new URLSearchParams();
    if (params.category && params.category !== 'ALL') qs.set('category', params.category);
    if (params.status && params.status !== 'ALL') qs.set('status', params.status);
    if (params.search) qs.set('search', params.search);
    return requestJson<{ transactions: BillTransaction[]; total: number }>(
      `/api/bill-payments/transactions?${qs.toString()}`
    );
  },

  reconcileTransaction: (id: string) =>
    requestJson<{ transaction: BillTransaction }>(`/api/bill-payments/transactions/${encodeURIComponent(id)}/reconcile`, {
      method: 'POST',
      body: JSON.stringify({}),
    }),

  refundTransaction: (id: string, reason?: string) =>
    requestJson<{ transaction: BillTransaction }>(`/api/bill-payments/transactions/${encodeURIComponent(id)}/refund`, {
      method: 'POST',
      body: JSON.stringify({ reason }),
    }),

  getReceipt: (id: string) =>
    requestJson<Record<string, unknown>>(`/api/bill-payments/transactions/${encodeURIComponent(id)}/receipt`),

  getSavedBillers: () =>
    requestJson<{ savedBillers: SavedBiller[]; total: number }>('/api/bill-payments/saved-billers'),

  saveBiller: (payload: {
    category: BillCategoryId;
    billerId: string;
    billerName?: string;
    accountReference: string;
    customerParams?: Record<string, string>;
    nickname?: string;
  }) =>
    requestJson<{ savedBiller: SavedBiller }>('/api/bill-payments/saved-billers', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  deleteSavedBiller: (id: string) =>
    requestJson<{ id: string }>(`/api/bill-payments/saved-billers/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    }),

  // Admin endpoints
  adminListTransactions: (params: Record<string, string> = {}) => {
    const qs = new URLSearchParams(params);
    return requestJson<{ transactions: BillTransaction[]; total: number }>(
      `/api/admin/bill-payments/transactions?${qs.toString()}`
    );
  },

  adminGetSummary: () => requestJson<Record<string, unknown>>('/api/admin/bill-payments/summary'),

  adminGetProviderConfig: () => requestJson<Record<string, unknown>>('/api/admin/bill-payments/provider-config'),

  adminUpdateProviderConfig: (payload: Record<string, unknown>) =>
    requestJson<Record<string, unknown>>('/api/admin/bill-payments/provider-config', {
      method: 'PUT',
      body: JSON.stringify(payload),
    }),

  adminReconcile: (id: string) =>
    requestJson<{ transaction: BillTransaction }>(
      `/api/admin/bill-payments/transactions/${encodeURIComponent(id)}/reconcile`,
      { method: 'POST', body: JSON.stringify({}) }
    ),

  adminRefund: (id: string, reason?: string) =>
    requestJson<{ transaction: BillTransaction }>(
      `/api/admin/bill-payments/transactions/${encodeURIComponent(id)}/refund`,
      { method: 'POST', body: JSON.stringify({ reason }) }
    ),

  adminExportCsvUrl: (params: Record<string, string> = {}) => {
    const qs = new URLSearchParams(params);
    return `/api/admin/bill-payments/export?${qs.toString()}`;
  },
};
