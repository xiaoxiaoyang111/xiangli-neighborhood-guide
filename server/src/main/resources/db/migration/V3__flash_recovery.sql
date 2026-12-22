CREATE TABLE flash_failure (
    order_id CHAR(36) PRIMARY KEY,
    user_id BIGINT NOT NULL,
    voucher_id BIGINT NOT NULL,
    reason VARCHAR(48) NOT NULL,
    created_at TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    FOREIGN KEY (user_id) REFERENCES tb_user(id),
    FOREIGN KEY (voucher_id) REFERENCES tb_voucher(id)
);

CREATE TABLE flash_stock_return (
    order_id CHAR(36) PRIMARY KEY,
    voucher_id BIGINT NOT NULL,
    applied BOOLEAN NOT NULL DEFAULT FALSE,
    FOREIGN KEY (order_id) REFERENCES tb_voucher_order(id),
    FOREIGN KEY (voucher_id) REFERENCES tb_voucher(id),
    INDEX flash_stock_unapplied (applied, order_id)
);
