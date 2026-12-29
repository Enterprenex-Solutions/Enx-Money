/**
 * ENX Money — Production BBPS Provider Adapter Scaffold
 * Requires real third-party credentials in environment variables.
 * Never simulates or returns fake successful settlements in production.
 */
const crypto = require('crypto');
const { BaseBillProviderAdapter, BILL_CATEGORIES } = require('./billProvider.adapter');

class LiveBbpsProviderAdapter extends BaseBillProviderAdapter {
  constructor() {
    super(process.env.BBPS_PROVIDER_NAME || 'LIVE_BBPS_ADAPTER');
    this.baseUrl = (process.env.BBPS_PROVIDER_BASE_URL || '').trim().replace(/\/+$/, '');
    this.apiKey = (process.env.BBPS_PROVIDER_API_KEY || '').trim();
    this.apiSecret = (process.env.BBPS_PROVIDER_API_SECRET || '').trim();
    this.agentId = (process.env.BBPS_PROVIDER_AGENT_ID || '').trim();
    this.webhookSecret = (process.env.BBPS_WEBHOOK_SECRET || '').trim();
  }

  getMode() {
    return 'LIVE';
  }

  isConfigured() {
    return Boolean(this.baseUrl && this.apiKey && this.apiSecret && this.agentId);
  }

  _requireConfigured() {
    if (!this.isConfigured()) {
      const err = new Error(
        'Production BBPS provider credentials are not configured. Set BBPS_PROVIDER_BASE_URL, BBPS_PROVIDER_API_KEY, BBPS_PROVIDER_API_SECRET, and BBPS_PROVIDER_AGENT_ID.'
      );
      err.statusCode = 503;
      err.code = 'BBPS_PROVIDER_UNCONFIGURED';
      throw err;
    }
  }

  async _request(method, endpoint, body = null) {
    this._requireConfigured();
    const url = `${this.baseUrl}${endpoint}`;
    const timestamp = Date.now().toString();
    const payloadStr = body ? JSON.stringify(body) : '';
    const signature = crypto
      .createHmac('sha256', this.apiSecret)
      .update(`${method.toUpperCase()}:${endpoint}:${timestamp}:${payloadStr}`)
      .digest('hex');

    const response = await fetch(url, {
      method,
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
        'X-API-Key': this.apiKey,
        'X-Agent-Id': this.agentId,
        'X-Timestamp': timestamp,
        'X-Signature': signature,
      },
      body: body ? payloadStr : undefined,
    });

    const data = await response.json().catch(() => ({}));
    if (!response.ok) {
      const err = new Error(data.message || `BBPS provider request failed (${response.status})`);
      err.statusCode = response.status >= 400 && response.status < 600 ? response.status : 502;
      throw err;
    }
    return data;
  }

  async getCategories() {
    return BILL_CATEGORIES;
  }

  async getOperators(filters = {}) {
    const qs = new URLSearchParams(filters).toString();
    return this._request('GET', `/operators${qs ? `?${qs}` : ''}`);
  }

  async getBillerMetadata(billerId) {
    return this._request('GET', `/billers/${encodeURIComponent(billerId)}/metadata`);
  }

  async detectOperator(mobileNumber) {
    return this._request('POST', '/mobile/detect-operator', { mobileNumber });
  }

  async getRechargePlans(params = {}) {
    const qs = new URLSearchParams(params).toString();
    return this._request('GET', `/recharge/plans${qs ? `?${qs}` : ''}`);
  }

  async validateAccount(payload = {}) {
    return this._request('POST', '/billers/validate', payload);
  }

  async fetchBill(payload = {}) {
    return this._request('POST', '/bills/fetch', payload);
  }

  async executeBillPayment(txPayload = {}) {
    return this._request('POST', '/bills/pay', {
      agentId: this.agentId,
      referenceId: txPayload.id,
      billerId: txPayload.billerId,
      category: txPayload.category,
      customerParams: txPayload.customerParams,
      amountPaise: txPayload.amountPaise,
      gatewayPaymentId: txPayload.gatewayPaymentId,
    });
  }

  async checkStatus(providerTxRef) {
    return this._request('GET', `/transactions/${encodeURIComponent(providerTxRef)}/status`);
  }

  async initiateRefund(txPayload = {}, reason = 'Bill settlement failed') {
    return this._request('POST', '/transactions/refund', {
      referenceId: txPayload.id,
      providerTxRef: txPayload.providerTxRef,
      amountPaise: txPayload.amountPaise,
      reason,
    });
  }

  verifyWebhookSignature(rawBody, headers = {}) {
    if (!this.webhookSecret || !rawBody) return false;
    const signature = String(headers['x-bbps-signature'] || headers['x-webhook-signature'] || '').trim();
    if (!/^[a-fA-F0-9]{64}$/.test(signature)) return false;

    const expected = crypto
      .createHmac('sha256', this.webhookSecret)
      .update(rawBody)
      .digest();
    const received = Buffer.from(signature, 'hex');
    return expected.length === received.length && crypto.timingSafeEqual(expected, received);
  }
}

module.exports = LiveBbpsProviderAdapter;
