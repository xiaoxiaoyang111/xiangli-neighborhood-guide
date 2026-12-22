package com.xiangli.community;

import com.xiangli.shared.ApiProblem;
import com.xiangli.shared.ImageFiles;
import java.util.List;
import java.util.UUID;
import org.springframework.beans.factory.ObjectProvider;
import software.amazon.awssdk.core.exception.SdkException;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

@Service
class NoteImages {
    record Asset(String mediaType, byte[] payload) {}
    record Saved(String id) {}
    private record Location(String mediaType, byte[] payload, String objectKey) {}

    private final JdbcClient jdbc;
    private final ObjectProvider<NoteObjectStorage> storage;
    NoteImages(JdbcClient jdbc, ObjectProvider<NoteObjectStorage> storage) {
        this.jdbc = jdbc;
        this.storage = storage;
    }

    @Transactional
    public Saved save(long owner, byte[] payload) {
        String mediaType = ImageFiles.validate(payload);
        jdbc.sql("SELECT id FROM tb_user WHERE id=:owner FOR UPDATE").param("owner",owner).query(Long.class).single();
        int pending = jdbc.sql("SELECT COUNT(*) FROM note_image WHERE owner_id=:owner AND blog_id IS NULL")
                .param("owner",owner).query(Integer.class).single();
        if (pending >= 15) throw new ApiProblem(HttpStatus.TOO_MANY_REQUESTS,"IMAGE_LIMIT","未发布图片过多，请先发布手记");
        String id=UUID.randomUUID().toString();
        jdbc.sql("INSERT INTO note_image(id,owner_id,media_type,payload) VALUES (:id,:owner,:type,:data)")
                .param("id",id).param("owner",owner).param("type",mediaType).param("data",payload).update();
        return new Saved(id);
    }

    void attach(long blog, long owner, List<UUID> ids) {
        if (ids == null) return;
        for (int i=0; i<ids.size(); i++) {
            int changed=jdbc.sql("""
                    UPDATE note_image SET blog_id=:blog,seq=:seq
                    WHERE id=:id AND owner_id=:owner AND blog_id IS NULL
                    """).param("blog",blog).param("seq",i).param("id",ids.get(i).toString()).param("owner",owner).update();
            if (changed!=1) throw ApiProblem.conflict("IMAGE_NOT_AVAILABLE","图片已使用或不属于当前账号");
        }
    }

    List<String> images(long blog) {
        return jdbc.sql("""
                SELECT i.id FROM note_image i JOIN tb_blog b ON b.id=i.blog_id JOIN tb_shop s ON s.id=b.shop_id
                WHERE b.id=:blog AND b.status='VISIBLE' AND s.status<>'HIDDEN' ORDER BY i.seq
                """).param("blog",blog).query(String.class).list();
    }

    Asset view(UUID id) {
        Location image = jdbc.sql("""
                SELECT i.media_type,i.payload,i.object_key FROM note_image i JOIN tb_blog b ON b.id=i.blog_id
                JOIN tb_shop s ON s.id=b.shop_id WHERE i.id=:id AND b.status='VISIBLE' AND s.status<>'HIDDEN'
                """).param("id",id.toString()).query((rs,row)->new Location(
                        rs.getString("media_type"),rs.getBytes("payload"),rs.getString("object_key")))
                .optional().orElseThrow(()->ApiProblem.missing("IMAGE_NOT_FOUND","图片不存在"));
        if (image.objectKey() == null) return new Asset(image.mediaType(), image.payload());
        var objectStorage = storage.getIfAvailable();
        if (objectStorage == null) throw storageUnavailable();
        try {
            return new Asset(image.mediaType(), objectStorage.fetch(image.objectKey()));
        } catch (SdkException unavailable) {
            throw storageUnavailable();
        }
    }

    private static ApiProblem storageUnavailable() {
        return new ApiProblem(HttpStatus.SERVICE_UNAVAILABLE, "IMAGE_STORAGE_UNAVAILABLE", "图片暂时无法读取");
    }

    @Scheduled(fixedDelay = 600_000)
    void removeExpiredDrafts() {
        jdbc.sql("DELETE FROM note_image WHERE blog_id IS NULL AND created_at<CURRENT_TIMESTAMP(3)-INTERVAL 1 DAY LIMIT 100")
                .update();
    }

}
