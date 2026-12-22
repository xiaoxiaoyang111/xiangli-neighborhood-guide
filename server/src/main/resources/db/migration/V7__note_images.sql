CREATE TABLE note_image (
    id CHAR(36) PRIMARY KEY,
    owner_id BIGINT NOT NULL,
    blog_id BIGINT,
    seq INT,
    media_type VARCHAR(20) NOT NULL,
    payload MEDIUMBLOB NOT NULL,
    created_at TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    FOREIGN KEY (owner_id) REFERENCES tb_user(id),
    FOREIGN KEY (blog_id) REFERENCES tb_blog(id),
    UNIQUE KEY note_images_sequence (blog_id,seq),
    INDEX pending_note_images (owner_id,blog_id,created_at)
);
