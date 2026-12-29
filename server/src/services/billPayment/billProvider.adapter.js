/**
 * ENX Money — BBPS & Recharge Provider Adapter Contract
 * Separates core billing/payment orchestration from provider-specific integrations.
 */
const crypto = require('crypto');

const BILL_CATEGORIES = [
  { id: 'MOBILE_RECHARGE', name: 'Mobile Recharge', group: 'RECHARGE', supportsPlanBrowse: true, supportsBillFetch: false },
  { id: 'DTH', name: 'DTH Recharge', group: 'RECHARGE', supportsPlanBrowse: true, supportsBillFetch: false },
  { id: 'DATA_CARD', name: 'Data Card Recharge', group: 'RECHARGE', supportsPlanBrowse: true, supportsBillFetch: false },
  { id: 'ELECTRICITY', name: 'Electricity Bill', group: 'UTILITY', supportsPlanBrowse: false, supportsBillFetch: true },
  { id: 'LPG_GAS', name: 'LPG Gas Cylinder', group: 'UTILITY', supportsPlanBrowse: false, supportsBillFetch: true },
  { id: 'PIPED_GAS', name: 'Piped Gas', group: 'UTILITY', supportsPlanBrowse: false, supportsBillFetch: true },
  { id: 'WATER', name: 'Water Bill', group: 'UTILITY', supportsPlanBrowse: false, supportsBillFetch: true },
  { id: 'BROADBAND', name: 'Broadband', group: 'UTILITY', supportsPlanBrowse: false, supportsBillFetch: true },
  { id: 'LANDLINE', name: 'Landline', group: 'UTILITY', supportsPlanBrowse: false, supportsBillFetch: true },
  { id: 'FASTAG', name: 'FASTag Recharge', group: 'FINANCE', supportsPlanBrowse: false, supportsBillFetch: true },
  { id: 'INSURANCE', name: 'Insurance Premium', group: 'FINANCE', supportsPlanBrowse: false, supportsBillFetch: true },
  { id: 'LOAN_REPAYMENT', name: 'Loan Repayment', group: 'FINANCE', supportsPlanBrowse: false, supportsBillFetch: true },
  { id: 'CREDIT_CARD', name: 'Credit Card Bill Payment', group: 'FINANCE', supportsPlanBrowse: false, supportsBillFetch: true },
  { id: 'OTHER_BBPS', name: 'Other BBPS Bill Payments', group: 'FINANCE', supportsPlanBrowse: false, supportsBillFetch: true },
];

const PROVIDER_COMMISSION_BPS = {
  MOBILE_RECHARGE: 125, // 1.25% provider commission
  DTH: 180,             // 1.80%
  DATA_CARD: 140,       // 1.40%
  ELECTRICITY: 25,      // 0.25%
  LPG_GAS: 35,          // 0.35%
  PIPED_GAS: 35,        // 0.35%
  WATER: 25,            // 0.25%
  BROADBAND: 60,        // 0.60%
  LANDLINE: 50,         // 0.50%
  FASTAG: 20,           // 0.20%
  INSURANCE: 45,        // 0.45%
  LOAN_REPAYMENT: 20,   // 0.20%
  CREDIT_CARD: 15,      // 0.15%
  OTHER_BBPS: 30,       // 0.30%
};

function calculateProviderCommissionPaise(category, amountPaise) {
  const bps = PROVIDER_COMMISSION_BPS[String(category || '').toUpperCase()] || 25;
  const amt = Number(amountPaise || 0);
  if (!Number.isFinite(amt) || amt <= 0) return 0;
  return Math.max(10, Math.round((amt * bps) / 10000));
}

const TRANSACTION_STATUSES = [
  'INITIATED',
  'VALIDATION_PENDING',
  'CUSTOMER_VERIFIED',
  'PAYMENT_PENDING',
  'PAYMENT_SUCCESS',
  'PROCESSING',
  'SUCCESS',
  'FAILED',
  'REFUND_PENDING',
  'REFUNDED',
];

function maskAccountReference(rawRef = '') {
  const clean = String(rawRef || '').trim();
  if (!clean) return '****';
  if (clean.length <= 4) return '****';
  return `${'*'.repeat(Math.min(clean.length - 4, 8))}${clean.slice(-4)}`;
}

function hashAccountReference(rawRef = '') {
  return crypto
    .createHash('sha256')
    .update(String(rawRef || '').trim().toUpperCase())
    .digest('hex');
}

/**
 * Base adapter interface any third-party BBPS provider (Setu, BharatConnect, Cashfree, Razorpay BBPS, Mock) must implement.
 */
class BaseBillProviderAdapter {
  constructor(name = 'BASE') {
    this.name = name;
  }

  getMode() {
    return 'MOCK';
  }

  isConfigured() {
    return false;
  }

  async getCategories() {
    return BILL_CATEGORIES;
  }

  async getOperators(_filters = {}) {
    throw new Error('getOperators not implemented');
  }

  async getBillerMetadata(_billerId) {
    throw new Error('getBillerMetadata not implemented');
  }

  async detectOperator(_mobileNumber) {
    throw new Error('detectOperator not implemented');
  }

  async getRechargePlans(_params = {}) {
    throw new Error('getRechargePlans not implemented');
  }

  async validateAccount(_payload = {}) {
    throw new Error('validateAccount not implemented');
  }

  async fetchBill(_payload = {}) {
    throw new Error('fetchBill not implemented');
  }

  async executeBillPayment(_txPayload = {}) {
    throw new Error('executeBillPayment not implemented');
  }

  async checkStatus(_providerTxRef) {
    throw new Error('checkStatus not implemented');
  }

  async initiateRefund(_txPayload = {}, _reason = '') {
    throw new Error('initiateRefund not implemented');
  }

  verifyWebhookSignature(_rawBody, _headers = {}) {
    return false;
  }
}

const runtimeConfig = {
  providerMode: null,
  providerName: process.env.BBPS_PROVIDER_NAME || 'MOCK_BBPS_SANDBOX',
  enabledCategories: BILL_CATEGORIES.map((c) => c.id),
  updatedAt: null,
  updatedBy: null,
};

function resolveProviderMode() {
  if (runtimeConfig.providerMode) {
    return runtimeConfig.providerMode;
  }
  const configured = (process.env.BILL_PAYMENT_PROVIDER || '').trim().toLowerCase();
  if (configured) return configured;
  return process.env.NODE_ENV === 'production' ? 'live' : 'mock';
}

function getProviderAdapter() {
  const mode = resolveProviderMode();
  if (mode === 'live') {
    const LiveBbpsProviderAdapter = require('./liveBbpsProvider.adapter');
    return new LiveBbpsProviderAdapter();
  }
  if (mode === 'mock' || mode === 'sandbox' || mode === 'simulator') {
    if (process.env.NODE_ENV === 'production' && process.env.ALLOW_MOCK_BBPS_IN_PROD !== 'true') {
      const err = new Error('Mock BBPS provider is disabled in production without live credentials.');
      err.statusCode = 503;
      throw err;
    }
    const MockBbpsProviderAdapter = require('./mockBbpsProvider.adapter');
    return new MockBbpsProviderAdapter();
  }
  const err = new Error(`Unsupported BILL_PAYMENT_PROVIDER mode: ${mode}`);
  err.statusCode = 503;
  throw err;
}

function getAdminProviderConfig() {
  const mode = resolveProviderMode();
  const hasBaseUrl = Boolean((process.env.BBPS_PROVIDER_BASE_URL || '').trim());
  const hasApiKey = Boolean((process.env.BBPS_PROVIDER_API_KEY || '').trim());
  const hasApiSecret = Boolean((process.env.BBPS_PROVIDER_API_SECRET || '').trim());
  const hasAgentId = Boolean((process.env.BBPS_PROVIDER_AGENT_ID || '').trim());
  const hasWebhookSecret = Boolean((process.env.BBPS_WEBHOOK_SECRET || '').trim());

  return {
    providerMode: mode,
    providerName: runtimeConfig.providerName,
    enabledCategories: runtimeConfig.enabledCategories,
    liveCredentialsReady: hasBaseUrl && hasApiKey && hasApiSecret && hasAgentId,
    credentialChecks: {
      BBPS_PROVIDER_BASE_URL: hasBaseUrl,
      BBPS_PROVIDER_API_KEY: hasApiKey,
      BBPS_PROVIDER_API_SECRET: hasApiSecret,
      BBPS_PROVIDER_AGENT_ID: hasAgentId,
      BBPS_WEBHOOK_SECRET: hasWebhookSecret,
      RAZORPAY_KEY_ID: Boolean((process.env.RAZORPAY_KEY_ID || '').trim()),
      RAZORPAY_KEY_SECRET: Boolean((process.env.RAZORPAY_KEY_SECRET || '').trim()),
    },
    updatedAt: runtimeConfig.updatedAt,
    updatedBy: runtimeConfig.updatedBy,
  };
}

function updateAdminProviderConfig({ providerMode, providerName, enabledCategories } = {}, adminId = null) {
  if (providerMode) {
    const normalized = String(providerMode).trim().toLowerCase();
    if (!['mock', 'live'].includes(normalized)) {
      const err = new Error('providerMode must be "mock" or "live"');
      err.statusCode = 400;
      throw err;
    }
    if (normalized === 'mock' && process.env.NODE_ENV === 'production') {
      const err = new Error('Mock BBPS mode cannot be enabled in production.');
      err.statusCode = 400;
      throw err;
    }
    runtimeConfig.providerMode = normalized;
  }
  if (providerName) {
    runtimeConfig.providerName = String(providerName).trim().slice(0, 64);
  }
  if (Array.isArray(enabledCategories) && enabledCategories.length > 0) {
    const validIds = new Set(BILL_CATEGORIES.map((c) => c.id));
    runtimeConfig.enabledCategories = enabledCategories.filter((id) => validIds.has(id));
  }
  runtimeConfig.updatedAt = new Date().toISOString();
  runtimeConfig.updatedBy = adminId ? String(adminId) : null;
  return getAdminProviderConfig();
}

module.exports = {
  BILL_CATEGORIES,
  TRANSACTION_STATUSES,
  BaseBillProviderAdapter,
  maskAccountReference,
  hashAccountReference,
  calculateProviderCommissionPaise,
  getProviderAdapter,
  getAdminProviderConfig,
  updateAdminProviderConfig,
};
