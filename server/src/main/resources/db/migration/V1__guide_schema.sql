CREATE TABLE tb_user (
    id BIGINT PRIMARY KEY AUTO_INCREMENT,
    account VARCHAR(32) NOT NULL UNIQUE,
    nickname VARCHAR(40) NOT NULL,
    role ENUM('CONSUMER','MERCHANT','PLATFORM') NOT NULL
);

CREATE TABLE tb_shop_type (
    id INT PRIMARY KEY,
    name VARCHAR(24) NOT NULL UNIQUE
);

CREATE TABLE district (
    id INT PRIMARY KEY,
    name VARCHAR(24) NOT NULL UNIQUE
);

CREATE TABLE tb_shop (
    id BIGINT PRIMARY KEY AUTO_INCREMENT,
    type_id INT NOT NULL REFERENCES tb_shop_type(id),
    district_id INT NOT NULL REFERENCES district(id),
    name VARCHAR(80) NOT NULL,
    address VARCHAR(160) NOT NULL,
    description VARCHAR(500) NOT NULL,
    average_cents INT NOT NULL CHECK (average_cents >= 0),
    longitude DECIMAL(9,6) NOT NULL,
    latitude DECIMAL(8,6) NOT NULL,
    opens_at TIME NOT NULL,
    closes_at TIME NOT NULL,
    photo_index INT NOT NULL,
    status ENUM('PUBLISHED','PAUSED','HIDDEN') NOT NULL DEFAULT 'PUBLISHED',
    INDEX shop_district_status (district_id, status)
);

CREATE TABLE merchant_shop (
    merchant_id BIGINT NOT NULL REFERENCES tb_user(id),
    shop_id BIGINT NOT NULL REFERENCES tb_shop(id),
    PRIMARY KEY (merchant_id, shop_id)
);

CREATE TABLE tb_voucher (
    id BIGINT PRIMARY KEY AUTO_INCREMENT,
    shop_id BIGINT NOT NULL REFERENCES tb_shop(id),
    title VARCHAR(100) NOT NULL,
    rules VARCHAR(500) NOT NULL,
    kind ENUM('FREE','FLASH') NOT NULL,
    price_cents INT NOT NULL CHECK (price_cents >= 0),
    stock INT NOT NULL CHECK (stock >= 0),
    starts_at TIMESTAMP NOT NULL,
    ends_at TIMESTAMP NOT NULL,
    usable_until TIMESTAMP NOT NULL,
    status ENUM('ACTIVE','STOPPED') NOT NULL DEFAULT 'ACTIVE',
    CHECK (starts_at < ends_at AND ends_at <= usable_until),
    CHECK ((kind = 'FREE' AND price_cents = 0) OR (kind = 'FLASH' AND price_cents > 0)),
    INDEX voucher_shop_status (shop_id, status)
);

CREATE TABLE tb_voucher_order (
    id CHAR(36) PRIMARY KEY,
    voucher_id BIGINT NOT NULL REFERENCES tb_voucher(id),
    user_id BIGINT NOT NULL REFERENCES tb_user(id),
    price_cents INT NOT NULL,
    status ENUM('AWAITING_PAYMENT','PAID','EXPIRED') NOT NULL,
    accepted_at TIMESTAMP(3) NOT NULL,
    pay_by TIMESTAMP(3) NOT NULL,
    UNIQUE KEY order_one_per_activity (user_id, voucher_id),
    INDEX order_expiration (status, pay_by)
);

CREATE TABLE held_voucher (
    id CHAR(36) PRIMARY KEY,
    voucher_id BIGINT NOT NULL REFERENCES tb_voucher(id),
    user_id BIGINT NOT NULL REFERENCES tb_user(id),
    order_id CHAR(36) UNIQUE REFERENCES tb_voucher_order(id),
    issued_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    usable_until TIMESTAMP NOT NULL,
    UNIQUE KEY held_once (user_id, voucher_id)
);

CREATE TABLE redemption_pin (
    code CHAR(12) PRIMARY KEY,
    held_id CHAR(36) NOT NULL UNIQUE REFERENCES held_voucher(id),
    expires_at TIMESTAMP(3) NOT NULL
);

CREATE TABLE redemption (
    held_id CHAR(36) PRIMARY KEY REFERENCES held_voucher(id),
    shop_id BIGINT NOT NULL REFERENCES tb_shop(id),
    merchant_id BIGINT NOT NULL REFERENCES tb_user(id),
    redeemed_at TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    INDEX redemption_shop_time (shop_id, redeemed_at)
);

CREATE TABLE tb_blog (
    id BIGINT PRIMARY KEY AUTO_INCREMENT,
    shop_id BIGINT NOT NULL REFERENCES tb_shop(id),
    user_id BIGINT NOT NULL REFERENCES tb_user(id),
    title VARCHAR(100) NOT NULL,
    content VARCHAR(2000) NOT NULL,
    status ENUM('VISIBLE','HIDDEN') NOT NULL DEFAULT 'VISIBLE',
    created_at TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    INDEX blog_visibility (status, id)
);

CREATE TABLE tb_follow (
    follower_id BIGINT NOT NULL REFERENCES tb_user(id),
    author_id BIGINT NOT NULL REFERENCES tb_user(id),
    PRIMARY KEY (follower_id, author_id),
    INDEX follow_author (author_id, follower_id),
    CHECK (follower_id <> author_id)
);

CREATE TABLE blog_like (
    blog_id BIGINT NOT NULL REFERENCES tb_blog(id),
    user_id BIGINT NOT NULL REFERENCES tb_user(id),
    PRIMARY KEY (blog_id, user_id)
);

CREATE TABLE tb_blog_comments (
    id BIGINT PRIMARY KEY AUTO_INCREMENT,
    blog_id BIGINT NOT NULL REFERENCES tb_blog(id),
    user_id BIGINT NOT NULL REFERENCES tb_user(id),
    content VARCHAR(500) NOT NULL,
    status ENUM('VISIBLE','HIDDEN') NOT NULL DEFAULT 'VISIBLE',
    created_at TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    INDEX comments_blog (blog_id, status, id)
);

CREATE TABLE shop_review (
    id BIGINT PRIMARY KEY AUTO_INCREMENT,
    shop_id BIGINT NOT NULL REFERENCES tb_shop(id),
    user_id BIGINT NOT NULL REFERENCES tb_user(id),
    rating INT NOT NULL CHECK (rating BETWEEN 1 AND 5),
    content VARCHAR(1000) NOT NULL,
    verified BOOLEAN NOT NULL,
    status ENUM('VISIBLE','HIDDEN') NOT NULL DEFAULT 'VISIBLE',
    created_at TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    UNIQUE KEY review_one_per_shop (shop_id, user_id),
    INDEX review_shop_visibility (shop_id, status, id)
);

CREATE TABLE content_report (
    id BIGINT PRIMARY KEY AUTO_INCREMENT,
    reporter_id BIGINT NOT NULL REFERENCES tb_user(id),
    target_type ENUM('BLOG','COMMENT','REVIEW') NOT NULL,
    target_id BIGINT NOT NULL,
    reason VARCHAR(500) NOT NULL,
    status ENUM('PENDING','DISMISSED','REMOVED') NOT NULL DEFAULT 'PENDING',
    resolver_id BIGINT REFERENCES tb_user(id),
    decision_note VARCHAR(500),
    created_at TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    resolved_at TIMESTAMP(3),
    UNIQUE KEY report_once_per_user (reporter_id, target_type, target_id),
    INDEX report_queue (status, id)
);
