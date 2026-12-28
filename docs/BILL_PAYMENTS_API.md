# ENX Money — Third-Party Bill Payments & Recharge Module

## 1. Architecture Overview

The **Bill Payments & Recharge** module integrates cleanly into the existing ENX Money stack without duplicating authentication, payment gateways, or databases:

- **Backend (`server/`):** Node.js + Express + MySQL (with automatic In-Memory/disk resilience fallback).
- **Web Frontend (`landing/`):** React + Vite + TypeScript + Tailwind CSS (`BillPaymentsTab` inside `DashboardLayout`).
- **Mobile Client (`client/`):** Flutter (`BbpsScreen` & `BbpsRepository` integrated with `rzp_checkout` & `url_launcher`).
- **Payment Gateway:** Existing ENX Money `razorpay.service.js`, `paymentIntent.model.js`, and server-side HMAC signature verification.

### Separation of Payment Collection & BBPS Settlement
1. **Initiate (`POST /api/bill-payments/initiate`):** Server resolves authoritative price from a fetched bill quote (`quoteId`) or validated plan (`planId`), creates a `paymentIntent` + Razorpay Order (`PAYMENT_PENDING`), and protects against duplicate submissions via `Idempotency-Key` + 60-second in-flight locking.
2. **Verify & Settle (`POST /api/bill-payments/payment/verify`):** Server validates the Razorpay HMAC-SHA256 signature (and confirms `captured` status via Razorpay API in live mode), transitions `PAYMENT_PENDING -> PAYMENT_SUCCESS -> PROCESSING`, and **only then** calls the configured BBPS Provider Adapter (`executeBillPayment`).
3. **Failure & Auto-Refund:** If BBPS settlement fails after payment capture, the transaction records `FAILED` and automatically triggers `REFUND_PENDING -> REFUNDED`.

---

## 2. Database Schema & Indexes

Defined in [`server/database/bill_payments.sql`](../server/database/bill_payments.sql):

- `bill_payment_quotes`: Short-lived server quotes storing bill summaries & hashed account refs.
- `bill_payment_transactions`: Full transaction ledger supporting all 8 required statuses (`INITIATED`, `PAYMENT_PENDING`, `PAYMENT_SUCCESS`, `PROCESSING`, `SUCCESS`, `FAILED`, `REFUND_PENDING`, `REFUNDED`), masked references (`masked_account_ref`), gateway/provider refs, refund tracking, and indexes:
  - `uk_bp_idempotency (user_id, idempotency_key)`
  - `uk_bp_gateway_order (gateway_order_id)`
  - `idx_bp_tx_user_created (user_id, created_at)`
  - `idx_bp_tx_status (status, created_at)`
  - `idx_bp_tx_category (category, created_at)`
  - `idx_bp_tx_provider_ref (provider_tx_ref)`
  - `idx_bp_tx_dup_guard (user_id, biller_id, account_hash, amount_paise, created_at)`
- `bill_payment_audit_logs`: Immutable event trail for every state transition (`USER`, `GATEWAY`, `PROVIDER`, `WEBHOOK`, `ADMIN`).
- `bill_payment_provider_config`: Provider mode & enabled categories metadata.

---

## 3. API Documentation

### Customer & Catalog Endpoints

| Method | Endpoint | Auth | Purpose |
| :--- | :--- | :--- | :--- |
| `GET` | `/api/bill-payments/categories` | Public / Rate-Limited | List all 11 supported categories |
| `GET` | `/api/bill-payments/operators` | Public / Rate-Limited | List operators/billers filtered by `category`, `state`, `search` |
| `POST` | `/api/bill-payments/detect-operator` | Public / Rate-Limited | Auto-detect Jio/Airtel/Vi/BSNL operator & circle from 10-digit mobile |
| `GET` | `/api/recharge/plans` | Public / Rate-Limited | Browse recharge plans (`Popular`, `Unlimited`, `Data`, `Validity`, `Special Plans`) |
| `POST` | `/api/bill-payments/validate` | `Bearer JWT` | Validate dynamic customer parameters |
| `POST` | `/api/bill-payments/fetch-bill` | `Bearer JWT` | Fetch bill details & generate server-side `quoteId` |
| `POST` | `/api/bill-payments/initiate` | `Bearer JWT` + `Idempotency-Key` | Create Razorpay order + `PAYMENT_PENDING` bill transaction |
| `POST` | `/api/bill-payments/payment/verify` | `Bearer JWT` | Verify Razorpay HMAC signature & execute BBPS settlement |
| `POST` | `/api/bill-payments/payment/cancel` | `Bearer JWT` | Cancel pending checkout cleanly (`FAILED`) |
| `GET` | `/api/bill-payments/transactions` | `Bearer JWT` | List user's masked transaction history |
| `GET` | `/api/bill-payments/transactions/:id` | `Bearer JWT` | Get single transaction + audit logs |
| `GET` | `/api/bill-payments/transactions/:id/receipt` | `Bearer JWT` | Generate itemized receipt |
| `POST` | `/api/bill-payments/transactions/:id/reconcile` | `Bearer JWT` | Reconcile `PROCESSING` / `PAYMENT_SUCCESS` bills |
| `POST` | `/api/bill-payments/transactions/:id/refund` | `Bearer JWT` | Process refund for eligible failed/pending bills |
| `POST` | `/api/bill-payments/webhook` | `X-BBPS-Signature` HMAC | Asynchronous BBPS provider callback handler |

### Admin Endpoints (`authenticateToken` + `requireAdmin`)

| Method | Endpoint | Purpose |
| :--- | :--- | :--- |
| `GET` | `/api/admin/bill-payments/transactions` | Filter all transactions by `from`, `to`, `category`, `status`, `search`, `pendingOnly`, `failedOnly` |
| `GET` | `/api/admin/bill-payments/summary` | Volume metrics, pending/failed/refund counts & provider readiness |
| `GET` / `PUT` | `/api/admin/bill-payments/provider-config` | Inspect credentials readiness & update provider settings |
| `POST` | `/api/admin/bill-payments/transactions/:id/reconcile` | Admin manual reconciliation |
| `POST` | `/api/admin/bill-payments/transactions/:id/refund` | Admin refund trigger |
| `GET` | `/api/admin/bill-payments/export` | Export formula-safe CSV transaction report |

---

## 4. Provider Adapter & Pending Production Credentials

The provider interface in `server/src/services/billPayment/billProvider.adapter.js` routes to:
- **`mockBbpsProvider.adapter.js`** when `BILL_PAYMENT_PROVIDER=mock` (development & automated Jest testing).
- **`liveBbpsProvider.adapter.js`** when `BILL_PAYMENT_PROVIDER=live` (strictly throws `503 BBPS_PROVIDER_UNCONFIGURED` if real credentials are absent).

**Pending Third-Party Credentials Required for Production Go-Live:**
1. `BILL_PAYMENT_PROVIDER=live`
2. `BBPS_PROVIDER_NAME` (e.g., `SETU_BBPS`, `BHARAT_CONNECT`, or `CASHFREE_BBPS`)
3. `BBPS_PROVIDER_BASE_URL`
4. `BBPS_PROVIDER_API_KEY`
5. `BBPS_PROVIDER_API_SECRET`
6. `BBPS_PROVIDER_AGENT_ID`
7. `BBPS_WEBHOOK_SECRET`
8. Live `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, and `RAZORPAY_WEBHOOK_SECRET` (with `RAZORPAY_PROVIDER` unset).

---

## 5. Testing & Deployment

### Automated Test Execution
```powershell
cd server
npm test
# Run specifically the 14 BBPS/Bill Payment scenarios:
npx jest tests/bill_payments_integration.test.js --runInBand --forceExit
```

### Build Web App (`landing/`)
```powershell
cd landing
npm ci
npm run build
```

### Database Migration (MySQL)
Run `server/database/bill_payments.sql` against your production MySQL database (`enx_money`) before switching `BILL_PAYMENT_PROVIDER=live`.
