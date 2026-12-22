package com.xiangli.community;

import java.net.URI;
import java.time.Duration;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;
import jakarta.annotation.PreDestroy;
import software.amazon.awssdk.auth.credentials.AwsBasicCredentials;
import software.amazon.awssdk.auth.credentials.StaticCredentialsProvider;
import software.amazon.awssdk.core.exception.SdkException;
import software.amazon.awssdk.core.sync.RequestBody;
import software.amazon.awssdk.http.urlconnection.UrlConnectionHttpClient;
import software.amazon.awssdk.regions.Region;
import software.amazon.awssdk.services.s3.S3Client;
import software.amazon.awssdk.services.s3.model.BucketAlreadyOwnedByYouException;
import software.amazon.awssdk.services.s3.model.S3Exception;

@Component
@ConditionalOnProperty(name = "xiangli.storage.enabled", havingValue = "true")
class NoteObjectStorage {
    private static final Logger LOG = LoggerFactory.getLogger(NoteObjectStorage.class);

    private record Pending(String id, String mediaType, byte[] payload) {}

    private final JdbcClient jdbc;
    private final S3Client s3;
    private final String bucket;
    private final boolean createBucket;

    NoteObjectStorage(JdbcClient jdbc,
                      @Value("${xiangli.storage.endpoint}") URI endpoint,
                      @Value("${xiangli.storage.region}") String region,
                      @Value("${xiangli.storage.access-key}") String accessKey,
                      @Value("${xiangli.storage.secret-key}") String secretKey,
                      @Value("${xiangli.storage.bucket}") String bucket,
                      @Value("${xiangli.storage.create-bucket}") boolean createBucket) {
        if (accessKey.isBlank() || secretKey.isBlank() || bucket.isBlank()
                || !("https".equals(endpoint.getScheme()) || "http".equals(endpoint.getScheme()))) {
            throw new IllegalArgumentException("Object storage requires an HTTP endpoint, bucket and access credentials");
        }
        this.jdbc = jdbc;
        this.bucket = bucket;
        this.createBucket = createBucket;
        this.s3 = S3Client.builder().endpointOverride(endpoint).region(Region.of(region)).forcePathStyle(true)
                .credentialsProvider(StaticCredentialsProvider.create(AwsBasicCredentials.create(accessKey, secretKey)))
                .httpClientBuilder(UrlConnectionHttpClient.builder().connectionTimeout(Duration.ofSeconds(2))
                        .socketTimeout(Duration.ofSeconds(3)))
                .overrideConfiguration(config -> config.apiCallTimeout(Duration.ofSeconds(8)))
                .build();
    }

    byte[] fetch(String key) {
        return s3.getObjectAsBytes(request -> request.bucket(bucket).key(key)).asByteArray();
    }

    @Scheduled(fixedDelay = 5000)
    void offloadPublishedImages() {
        var pending = jdbc.sql("""
                SELECT id,media_type,payload FROM note_image WHERE blog_id IS NOT NULL AND object_key IS NULL
                ORDER BY created_at,id LIMIT 8
                """).query((rs, row) -> new Pending(rs.getString("id"), rs.getString("media_type"), rs.getBytes("payload")))
                .list();
        if (pending.isEmpty()) return;

        try {
            if (createBucket) ensureBucket();
            for (var image : pending) {
                String key = "notes/" + image.id();
                s3.putObject(request -> request.bucket(bucket).key(key).contentType(image.mediaType()),
                        RequestBody.fromBytes(image.payload()));
                jdbc.sql("""
                        UPDATE note_image SET object_key=:key,payload=NULL WHERE id=:id AND object_key IS NULL
                        """).param("key", key).param("id", image.id()).update();
            }
        } catch (SdkException failure) {
            LOG.warn("Note image offload will retry ({})", failure.getClass().getSimpleName());
        }
    }

    private void ensureBucket() {
        try {
            s3.headBucket(request -> request.bucket(bucket));
        } catch (S3Exception missing) {
            if (missing.statusCode() != 404) throw missing;
            try {
                s3.createBucket(request -> request.bucket(bucket));
            } catch (BucketAlreadyOwnedByYouException concurrent) {
                // Another uploader created the same configured bucket.
            }
        }
    }

    @PreDestroy
    void close() {
        s3.close();
    }
}
