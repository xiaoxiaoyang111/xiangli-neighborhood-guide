package com.xiangli.events;

import com.xiangli.shared.ApiProblem;
import java.sql.Timestamp;
import java.time.*;
import java.util.List;
import java.util.UUID;
import org.slf4j.MDC;
import org.springframework.dao.DuplicateKeyException;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

@Service
public class Outbox {
    public enum Kind {
        VOUCHER_ISSUED("voucher.issued.v1"), VOUCHER_REDEEMED("voucher.redeemed.v1"),
        REPORT_RESOLVED("report.resolved.v1"), VOUCHER_REFUNDED("voucher.refunded.v1");

        final String route;
        Kind(String route) { this.route = route; }
    }
    public record Event(String eventId, Kind eventType, String entityId, long userId, Long shopId,
                        int version, Instant occurredAt, String traceId) {}
    record Notification(String eventId, Kind eventType, String entityId, LocalDateTime occurredAt) {}
    record Summary(long pending, long failed, long deadLetters) {}
    record AuditRow(String id, Kind eventType, String entityId, String status, int attempts,
                    LocalDateTime occurredAt, String lastError) {}

    private final JdbcClient jdbc;

    Outbox(JdbcClient jdbc) { this.jdbc = jdbc; }

    public void append(Kind type, String entity, long user, Long shop) {
        String id = UUID.randomUUID().toString();
        String trace = MDC.get("requestId");
        jdbc.sql("""
                INSERT INTO domain_outbox (id,event_type,entity_id,user_id,shop_id,trace_id)
                VALUES (:id,:kind,:entity,:user,:shop,:trace)
                """).param("id", id).param("kind", type.name()).param("entity", entity).param("user", user)
                .param("shop", shop, java.sql.Types.BIGINT).param("trace", trace == null ? id : trace).update();
    }

    List<String> candidates() {
        return jdbc.sql("""
                SELECT id FROM domain_outbox WHERE status='PENDING' AND available_at<=CURRENT_TIMESTAMP(3)
                AND (leased_until IS NULL OR leased_until<CURRENT_TIMESTAMP(3)) ORDER BY available_at,id LIMIT 8
                """).query(String.class).list();
    }

    boolean lease(String id, String lease) {
        return jdbc.sql("""
                UPDATE domain_outbox SET lease_id=:lease,leased_until=CURRENT_TIMESTAMP(3)+INTERVAL 20 SECOND,
                       attempts=attempts+1 WHERE id=:id AND status='PENDING' AND available_at<=CURRENT_TIMESTAMP(3)
                       AND (leased_until IS NULL OR leased_until<CURRENT_TIMESTAMP(3))
                """).param("id", id).param("lease", lease).update() == 1;
    }

    Event event(String id) {
        return jdbc.sql("""
                SELECT id,event_type,entity_id,user_id,shop_id,occurred_at,trace_id FROM domain_outbox WHERE id=:id
                """).param("id", id).query((rs, row) -> new Event(rs.getString("id"),
                Kind.valueOf(rs.getString("event_type")), rs.getString("entity_id"), rs.getLong("user_id"),
                rs.getObject("shop_id", Long.class), 1, rs.getTimestamp("occurred_at").toInstant(), rs.getString("trace_id")
        )).optional().orElseThrow(() -> ApiProblem.missing("EVENT_NOT_FOUND", "事件不存在"));
    }

    void published(String id, String lease) {
        jdbc.sql("""
                UPDATE domain_outbox SET status='PUBLISHED',published_at=CURRENT_TIMESTAMP(3),
                       lease_id=NULL,leased_until=NULL,last_error=NULL WHERE id=:id AND lease_id=:lease
                """).param("id", id).param("lease", lease).update();
    }

    void failed(String id, String lease, String reason) {
        jdbc.sql("""
                UPDATE domain_outbox SET status=IF(attempts>=6,'FAILED','PENDING'),
                       available_at=TIMESTAMPADD(SECOND,LEAST(30,POW(2,attempts)),CURRENT_TIMESTAMP(3)),
                       lease_id=NULL,leased_until=NULL,last_error=:reason WHERE id=:id AND lease_id=:lease
                """).param("id", id).param("lease", lease).param("reason", reason).update();
    }

    @Transactional
    public void project(String consumer, Event event) {
        try {
            jdbc.sql("INSERT INTO event_receipt(consumer,event_id) VALUES (:consumer,:id)")
                    .param("consumer", consumer).param("id", event.eventId()).update();
        } catch (DuplicateKeyException duplicate) {
            return;
        }
        if (consumer.equals("notifications")) {
            jdbc.sql("""
                    INSERT INTO user_notification (event_id,user_id,event_type,entity_id,occurred_at)
                    VALUES (:event,:user,:kind,:entity,:time)
                    """).param("event", event.eventId()).param("user", event.userId())
                    .param("kind", event.eventType().name()).param("entity", event.entityId())
                    .param("time", Timestamp.from(event.occurredAt())).update();
        } else {
            jdbc.sql("""
                    INSERT INTO merchant_redemption_stats (shop_id,redeemed_count) VALUES (:shop,1)
                    ON DUPLICATE KEY UPDATE redeemed_count=redeemed_count+1
                    """).param("shop", event.shopId()).update();
        }
    }

    void deadLetter(String event, String source) {
        jdbc.sql("""
                INSERT INTO event_dead_letter (event_id,source) VALUES (:id,:source)
                ON DUPLICATE KEY UPDATE failed_at=CURRENT_TIMESTAMP(3)
                """).param("id", event).param("source", source).update();
    }

    List<Notification> notifications(long user) {
        return jdbc.sql("""
                SELECT event_id,event_type,entity_id,occurred_at FROM user_notification WHERE user_id=:user
                ORDER BY occurred_at DESC,event_id LIMIT 50
                """).param("user", user).query(Notification.class).list();
    }

    long redeemed(long shop) {
        return jdbc.sql("SELECT redeemed_count FROM merchant_redemption_stats WHERE shop_id=:shop")
                .param("shop", shop).query(Long.class).optional().orElse(0L);
    }

    Summary summary() {
        return jdbc.sql("""
                SELECT (SELECT COUNT(*) FROM domain_outbox WHERE status='PENDING') pending,
                       (SELECT COUNT(*) FROM domain_outbox WHERE status='FAILED') failed,
                       (SELECT COUNT(*) FROM event_dead_letter) dead_letters
                """).query(Summary.class).single();
    }

    List<AuditRow> attention() {
        return jdbc.sql("""
                SELECT o.id,o.event_type,o.entity_id,o.status,o.attempts,o.occurred_at,o.last_error
                  FROM domain_outbox o
                 WHERE o.status='FAILED' OR EXISTS(SELECT 1 FROM event_dead_letter d WHERE d.event_id=o.id)
                 ORDER BY o.occurred_at DESC LIMIT 50
                """).query(AuditRow.class).list();
    }

    @Transactional
    public void replay(String id, long operator, String reason) {
        int changed = jdbc.sql("""
                UPDATE domain_outbox o SET status='PENDING',available_at=CURRENT_TIMESTAMP(3),attempts=0,
                       lease_id=NULL,leased_until=NULL
                WHERE id=:id AND (status='FAILED' OR (status='PUBLISHED' AND EXISTS
                    (SELECT 1 FROM event_dead_letter d WHERE d.event_id=o.id)))
                """).param("id", id).update();
        if (changed != 1) throw ApiProblem.conflict("EVENT_NOT_REPLAYABLE", "此事件当前无需重放");
        jdbc.sql("DELETE FROM event_dead_letter WHERE event_id=:id").param("id", id).update();
        jdbc.sql("INSERT INTO event_replay_audit(event_id,operator_id,reason) VALUES (:id,:operator,:reason)")
                .param("id", id).param("operator", operator).param("reason", reason).update();
    }
}
