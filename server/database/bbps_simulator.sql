CREATE TABLE IF NOT EXISTS bbps_sim_quotes (
    id CHAR(36) PRIMARY KEY,
    user_id VARBINARY(128) NOT NULL,
    expires_at BIGINT UNSIGNED NOT NULL,
    payload JSON NOT NULL,
    INDEX idx_quote_owner (user_id)
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS bbps_sim_transactions (
    id CHAR(36) PRIMARY KEY,
    quote_id CHAR(36) NOT NULL UNIQUE,
    user_id VARBINARY(128) NOT NULL,
    payload JSON NOT NULL,
    created_at TIMESTAMP(6) DEFAULT CURRENT_TIMESTAMP(6),
    INDEX idx_tx_owner (user_id, created_at),
    CONSTRAINT fk_bbps_quote
        FOREIGN KEY (quote_id)
        REFERENCES bbps_sim_quotes(id)
) ENGINE=InnoDB;
