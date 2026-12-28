-- ENX Money — Bill Payments & BBPS Recharge Module Schema (MySQL)

CREATE TABLE IF NOT EXISTS bill_payment_quotes (
    id CHAR(36) PRIMARY KEY,
    user_id VARCHAR(128) NOT NULL,
    category VARCHAR(48) NOT NULL,
    biller_id VARCHAR(80) NOT NULL,
    biller_name VARCHAR(160) NOT NULL,
    masked_account_ref VARCHAR(64) NOT NULL,
    account_hash CHAR(64) NOT NULL,
    customer_params JSON NOT NULL,
    bill_summary JSON NULL,
    amount_paise BIGINT UNSIGNED NOT NULL,
    currency VARCHAR(8) NOT NULL DEFAULT 'INR',
    provider_mode VARCHAR(24) NOT NULL DEFAULT 'MOCK',
    expires_at BIGINT UNSIGNED NOT NULL,
    created_at TIMESTAMP(6) DEFAULT CURRENT_TIMESTAMP(6),
    INDEX idx_bp_quotes_user (user_id, created_at),
    INDEX idx_bp_quotes_expires (expires_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS bill_payment_transactions (
    id CHAR(36) PRIMARY KEY,
    quote_id CHAR(36) NULL,
    user_id VARCHAR(128) NOT NULL,
    category VARCHAR(48) NOT NULL,
    biller_id VARCHAR(80) NOT NULL,
    biller_name VARCHAR(160) NOT NULL,
    masked_account_ref VARCHAR(64) NOT NULL,
    account_hash CHAR(64) NOT NULL,
    customer_params JSON NOT NULL,
    amount_paise BIGINT UNSIGNED NOT NULL,
    currency VARCHAR(8) NOT NULL DEFAULT 'INR',
    payment_method VARCHAR(32) NOT NULL DEFAULT 'RAZORPAY_UPI',
    gateway_order_id VARCHAR(128) NULL,
    gateway_payment_id VARCHAR(128) NULL,
    payment_intent_id VARCHAR(128) NULL,
    provider_tx_ref VARCHAR(128) NULL,
    provider_response_ref VARCHAR(128) NULL,
    status ENUM(
        'INITIATED',
        'PAYMENT_PENDING',
        'PAYMENT_SUCCESS',
        'PROCESSING',
        'SUCCESS',
        'FAILED',
        'REFUND_PENDING',
        'REFUNDED'
    ) NOT NULL DEFAULT 'INITIATED',
    refund_status VARCHAR(32) NULL,
    refund_ref VARCHAR(128) NULL,
    failure_reason VARCHAR(255) NULL,
    idempotency_key VARCHAR(128) NULL,
    provider_mode VARCHAR(24) NOT NULL DEFAULT 'MOCK',
    paid_at TIMESTAMP(6) NULL,
    reconciled_at TIMESTAMP(6) NULL,
    created_at TIMESTAMP(6) DEFAULT CURRENT_TIMESTAMP(6),
    updated_at TIMESTAMP(6) DEFAULT CURRENT_TIMESTAMP(6) ON UPDATE CURRENT_TIMESTAMP(6),
    UNIQUE KEY uk_bp_idempotency (user_id, idempotency_key),
    UNIQUE KEY uk_bp_gateway_order (gateway_order_id),
    INDEX idx_bp_tx_user_created (user_id, created_at),
    INDEX idx_bp_tx_status (status, created_at),
    INDEX idx_bp_tx_category (category, created_at),
    INDEX idx_bp_tx_provider_ref (provider_tx_ref),
    INDEX idx_bp_tx_dup_guard (user_id, biller_id, account_hash, amount_paise, created_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS bill_payment_audit_logs (
    id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    transaction_id CHAR(36) NOT NULL,
    actor_type VARCHAR(32) NOT NULL,
    actor_id VARCHAR(128) NULL,
    event_name VARCHAR(64) NOT NULL,
    from_status VARCHAR(32) NULL,
    to_status VARCHAR(32) NULL,
    metadata JSON NULL,
    created_at TIMESTAMP(6) DEFAULT CURRENT_TIMESTAMP(6),
    INDEX idx_bp_audit_tx (transaction_id, created_at),
    CONSTRAINT fk_bp_audit_tx
        FOREIGN KEY (transaction_id)
        REFERENCES bill_payment_transactions(id)
        ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS bill_payment_provider_config (
    config_key VARCHAR(64) PRIMARY KEY,
    provider_mode VARCHAR(24) NOT NULL DEFAULT 'mock',
    provider_name VARCHAR(64) NOT NULL DEFAULT 'MOCK_BBPS',
    enabled_categories JSON NOT NULL,
    updated_by VARCHAR(128) NULL,
    updated_at TIMESTAMP(6) DEFAULT CURRENT_TIMESTAMP(6) ON UPDATE CURRENT_TIMESTAMP(6)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
