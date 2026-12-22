ALTER TABLE tb_shop
    ADD FOREIGN KEY (type_id) REFERENCES tb_shop_type(id),
    ADD FOREIGN KEY (district_id) REFERENCES district(id);

ALTER TABLE merchant_shop
    ADD FOREIGN KEY (merchant_id) REFERENCES tb_user(id),
    ADD FOREIGN KEY (shop_id) REFERENCES tb_shop(id);

ALTER TABLE tb_voucher
    ADD FOREIGN KEY (shop_id) REFERENCES tb_shop(id);

ALTER TABLE tb_voucher_order
    ADD FOREIGN KEY (voucher_id) REFERENCES tb_voucher(id),
    ADD FOREIGN KEY (user_id) REFERENCES tb_user(id);

ALTER TABLE held_voucher
    ADD FOREIGN KEY (voucher_id) REFERENCES tb_voucher(id),
    ADD FOREIGN KEY (user_id) REFERENCES tb_user(id),
    ADD FOREIGN KEY (order_id) REFERENCES tb_voucher_order(id);

ALTER TABLE redemption_pin
    ADD FOREIGN KEY (held_id) REFERENCES held_voucher(id);

ALTER TABLE redemption
    ADD FOREIGN KEY (held_id) REFERENCES held_voucher(id),
    ADD FOREIGN KEY (shop_id) REFERENCES tb_shop(id),
    ADD FOREIGN KEY (merchant_id) REFERENCES tb_user(id);

ALTER TABLE tb_blog
    ADD FOREIGN KEY (shop_id) REFERENCES tb_shop(id),
    ADD FOREIGN KEY (user_id) REFERENCES tb_user(id);

ALTER TABLE tb_follow
    ADD FOREIGN KEY (follower_id) REFERENCES tb_user(id),
    ADD FOREIGN KEY (author_id) REFERENCES tb_user(id);

ALTER TABLE blog_like
    ADD FOREIGN KEY (blog_id) REFERENCES tb_blog(id),
    ADD FOREIGN KEY (user_id) REFERENCES tb_user(id);

ALTER TABLE tb_blog_comments
    ADD FOREIGN KEY (blog_id) REFERENCES tb_blog(id),
    ADD FOREIGN KEY (user_id) REFERENCES tb_user(id);

ALTER TABLE shop_review
    ADD FOREIGN KEY (shop_id) REFERENCES tb_shop(id),
    ADD FOREIGN KEY (user_id) REFERENCES tb_user(id);

ALTER TABLE content_report
    ADD FOREIGN KEY (reporter_id) REFERENCES tb_user(id),
    ADD FOREIGN KEY (resolver_id) REFERENCES tb_user(id);
