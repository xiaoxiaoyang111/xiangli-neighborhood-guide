CREATE TABLE domain_outbox (
    id CHAR(36) PRIMARY KEY,
    event_type VARCHAR(40) NOT NULL,
    entity_id VARCHAR(40) NOT NULL,
    user_id BIGINT NOT NULL,
    shop_id BIGINT,
    occurred_at TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    trace_id CHAR(36) NOT NULL,
    status ENUM('PENDING','PUBLISHED','FAILED') NOT NULL DEFAULT 'PENDING',
    attempts INT NOT NULL DEFAULT 0,
    available_at TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    lease_id CHAR(36),
    leased_until TIMESTAMP(3),
    published_at TIMESTAMP(3),
    last_error VARCHAR(300),
    INDEX outbox_due (status, available_at)
);

CREATE TABLE event_receipt (
    consumer VARCHAR(30) NOT NULL,
    event_id CHAR(36) NOT NULL,
    PRIMARY KEY (consumer, event_id)
);

CREATE TABLE user_notification (
    event_id CHAR(36) PRIMARY KEY,
    user_id BIGINT NOT NULL,
    event_type VARCHAR(40) NOT NULL,
    entity_id VARCHAR(40) NOT NULL,
    occurred_at TIMESTAMP(3) NOT NULL,
    INDEX notification_owner (user_id, occurred_at),
    FOREIGN KEY (user_id) REFERENCES tb_user(id)
);

CREATE TABLE merchant_redemption_stats (
    shop_id BIGINT PRIMARY KEY,
    redeemed_count BIGINT NOT NULL,
    FOREIGN KEY (shop_id) REFERENCES tb_shop(id)
);

CREATE TABLE event_dead_letter (
    event_id CHAR(36) NOT NULL,
    source VARCHAR(50) NOT NULL,
    failed_at TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    PRIMARY KEY (event_id, source)
);

CREATE TABLE event_replay_audit (
    id BIGINT AUTO_INCREMENT PRIMARY KEY,
    event_id CHAR(36) NOT NULL,
    operator_id BIGINT NOT NULL,
    reason VARCHAR(300) NOT NULL,
    replayed_at TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    FOREIGN KEY (operator_id) REFERENCES tb_user(id)
);
