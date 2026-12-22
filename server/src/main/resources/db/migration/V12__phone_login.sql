ALTER TABLE tb_user ADD COLUMN phone VARCHAR(11) NULL, ADD UNIQUE KEY user_verified_phone (phone);
