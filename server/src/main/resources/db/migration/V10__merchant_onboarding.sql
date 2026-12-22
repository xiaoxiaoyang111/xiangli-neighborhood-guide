ALTER TABLE tb_shop ADD UNIQUE KEY shop_name_address (name,address);

CREATE TABLE merchant_application (
    id BIGINT PRIMARY KEY AUTO_INCREMENT,
    applicant_id BIGINT NOT NULL,
    district_id INT NOT NULL,
    type_id INT NOT NULL,
    shop_name VARCHAR(80) NOT NULL,
    address VARCHAR(160) NOT NULL,
    description VARCHAR(500) NOT NULL,
    average_cents INT NOT NULL CHECK (average_cents >= 0),
    longitude DECIMAL(9,6) NOT NULL,
    latitude DECIMAL(8,6) NOT NULL,
    opens_at TIME NOT NULL,
    closes_at TIME NOT NULL,
    business_name VARCHAR(100) NOT NULL,
    registration_number VARCHAR(40) NOT NULL,
    contact_name VARCHAR(40) NOT NULL,
    contact_phone VARCHAR(24) NOT NULL,
    license_type VARCHAR(20) NOT NULL,
    license_data MEDIUMBLOB NOT NULL,
    status ENUM('PENDING','APPROVED','REJECTED','WITHDRAWN') NOT NULL DEFAULT 'PENDING',
    reviewer_id BIGINT,
    decision_reason VARCHAR(400),
    shop_id BIGINT UNIQUE,
    submitted_at TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    reviewed_at TIMESTAMP(3),
    pending_applicant BIGINT GENERATED ALWAYS AS (IF(status='PENDING',applicant_id,NULL)) STORED,
    UNIQUE KEY merchant_one_pending (pending_applicant),
    KEY merchant_application_owner (applicant_id,id),
    KEY merchant_application_queue (status,id),
    FOREIGN KEY (applicant_id) REFERENCES tb_user (id),
    FOREIGN KEY (reviewer_id) REFERENCES tb_user (id),
    FOREIGN KEY (district_id) REFERENCES district (id),
    FOREIGN KEY (type_id) REFERENCES tb_shop_type (id),
    FOREIGN KEY (shop_id) REFERENCES tb_shop (id)
);

CREATE TABLE shop_geo_pending (
    shop_id BIGINT PRIMARY KEY,
    FOREIGN KEY (shop_id) REFERENCES tb_shop (id)
);
