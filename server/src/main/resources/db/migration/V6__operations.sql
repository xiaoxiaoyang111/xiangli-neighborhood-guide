ALTER TABLE tb_shop ADD COLUMN revision BIGINT NOT NULL DEFAULT 0;
ALTER TABLE tb_voucher ADD COLUMN stopped_at TIMESTAMP(3) NULL,
                       ADD COLUMN flash_ready BOOLEAN NOT NULL DEFAULT FALSE;

CREATE TABLE operation_audit (
    id BIGINT AUTO_INCREMENT PRIMARY KEY,
    operator_id BIGINT NOT NULL,
    action VARCHAR(35) NOT NULL,
    resource_id BIGINT NOT NULL,
    detail VARCHAR(400) NOT NULL,
    operated_at TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    FOREIGN KEY (operator_id) REFERENCES tb_user(id),
    INDEX audit_time (operated_at,id)
);
