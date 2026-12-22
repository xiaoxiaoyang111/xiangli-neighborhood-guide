ALTER TABLE note_image MODIFY payload MEDIUMBLOB NULL,
    ADD COLUMN object_key VARCHAR(100) NULL,
    ADD CONSTRAINT note_image_storage CHECK ((object_key IS NULL) <> (payload IS NULL)),
    ADD KEY note_image_offload (object_key,blog_id,created_at);
