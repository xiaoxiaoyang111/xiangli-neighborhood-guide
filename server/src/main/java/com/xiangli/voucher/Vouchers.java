package com.xiangli.voucher;

import com.xiangli.account.Accounts;
import com.xiangli.account.Accounts.Viewer;
import com.xiangli.shared.ApiProblem;
import com.xiangli.events.Outbox;
import java.security.SecureRandom;
import java.sql.Timestamp;
import java.time.*;
import java.util.List;
import java.util.Locale;
import java.util.Optional;
import java.util.UUID;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Isolation;
import org.springframework.transaction.annotation.Transactional;

@Service
class Vouchers {
    private static final SecureRandom RANDOM = new SecureRandom();
    private static final String HELD = """
            SELECT h.id,h.voucher_id,h.user_id,v.shop_id,s.name shop_name,v.title,v.rules,h.usable_until,h.revoked_at,
                   r.redeemed_at
              FROM held_voucher h JOIN tb_voucher v ON v.id=h.voucher_id
              JOIN tb_shop s ON s.id=v.shop_id LEFT JOIN redemption r ON r.held_id=h.id
            """;
    private static final String ORDERS = """
            SELECT o.id,o.user_id,o.voucher_id,o.price_cents,o.status,o.accepted_at,o.pay_by,
                   v.shop_id,v.title,h.id held_id
              FROM tb_voucher_order o JOIN tb_voucher v ON v.id=o.voucher_id
              LEFT JOIN held_voucher h ON h.order_id=o.id
            """;
    private static final String CAMPAIGNS = """
            SELECT id,shop_id,title,rules,kind,price_cents,stock,starts_at,ends_at,usable_until,status,stopped_at
              FROM tb_voucher
            """;

    record Campaign(long id, long shopId, String title, String rules, String kind, int priceCents,
                    int stock, Instant startsAt, Instant endsAt, Instant usableUntil, String status, Instant stoppedAt) {
        String availability(Instant now) {
            if (status.equals("STOPPED")) return "STOPPED";
            if (now.isBefore(startsAt)) return "UPCOMING";
            if (!now.isBefore(endsAt)) return "ENDED";
            if (stock == 0) return "SOLD_OUT";
            return "AVAILABLE";
        }
    }
    record Offer(Campaign campaign, String availability) {}
    record HeldRow(String id, long voucherId, long userId, long shopId, String shopName, String title, String rules,
                   LocalDateTime usableUntil, LocalDateTime revokedAt, LocalDateTime redeemedAt) {
        Held view(Instant now) {
            Instant expiration = usableUntil.toInstant(ZoneOffset.UTC);
            return new Held(id, voucherId, shopId, shopName, title, rules, expiration, utc(redeemedAt),
                    revokedAt != null ? "REFUNDED" : redeemedAt != null ? "REDEEMED"
                            : now.isBefore(expiration) ? "USABLE" : "EXPIRED");
        }
    }
    record Held(String id, long voucherId, long shopId, String shopName, String title, String rules,
                Instant usableUntil, Instant redeemedAt, String status) {}
    record OrderRow(String id, long userId, long voucherId, int priceCents, String status, LocalDateTime acceptedAt,
                    LocalDateTime payBy, long shopId, String title, String heldId) {
        Order view() {
            return new Order(id, voucherId, priceCents, status, utc(acceptedAt), utc(payBy), shopId, title, heldId);
        }
    }
    record Order(String id, long voucherId, int priceCents, String status, Instant acceptedAt, Instant payBy,
                 long shopId, String title, String heldId) {}
    record Pin(String code, Instant expiresAt) {}
    record PinRow(String code, String heldId, LocalDateTime expiresAt) {}
    record StockReturn(String orderId, long voucherId) {}
    record Failure(String orderId, long voucherId, String reason) {}

    private final JdbcClient jdbc;
    private final Accounts accounts;
    private final Outbox outbox;

    Vouchers(JdbcClient jdbc, Accounts accounts, Outbox outbox) {
        this.jdbc = jdbc;
        this.accounts = accounts;
        this.outbox = outbox;
    }

    List<Offer> offers(long shop) {
        Instant now = Instant.now();
        return readCampaigns(jdbc.sql(CAMPAIGNS + " WHERE shop_id=:shop AND status='ACTIVE' ORDER BY id")
                .param("shop", shop)).stream().map(item -> new Offer(item, item.availability(now))).toList();
    }

    List<Campaign> flashCampaigns() {
        return readCampaigns(jdbc.sql(CAMPAIGNS + " WHERE kind='FLASH' AND flash_ready=FALSE ORDER BY id LIMIT 100"));
    }

    void markFlashReady(long id) {
        jdbc.sql("UPDATE tb_voucher SET flash_ready=TRUE WHERE id=:id").param("id", id).update();
    }

    List<Campaign> shopCampaigns(long shop, boolean activeOnly) {
        return readCampaigns(jdbc.sql(CAMPAIGNS + " WHERE shop_id=:shop"
                + (activeOnly ? " AND status='ACTIVE'" : "") + " ORDER BY id DESC LIMIT 100").param("shop", shop));
    }

    Campaign campaign(long id) {
        return campaign(id, false);
    }

    private Campaign campaign(long id, boolean lock) {
        return readCampaigns(jdbc.sql(CAMPAIGNS + " WHERE id=:id" + (lock ? " FOR UPDATE" : ""))
                .param("id", id)).stream().findFirst()
                .orElseThrow(() -> ApiProblem.missing("CAMPAIGN_NOT_FOUND", "活动不存在"));
    }

    private List<Campaign> readCampaigns(JdbcClient.StatementSpec query) {
        return query.query((rs, row) -> new Campaign(rs.getLong("id"), rs.getLong("shop_id"),
                rs.getString("title"), rs.getString("rules"), rs.getString("kind"), rs.getInt("price_cents"),
                rs.getInt("stock"), rs.getTimestamp("starts_at").toInstant(), rs.getTimestamp("ends_at").toInstant(),
                rs.getTimestamp("usable_until").toInstant(), rs.getString("status"),
                rs.getTimestamp("stopped_at") == null ? null : rs.getTimestamp("stopped_at").toInstant())).list();
    }

    @Transactional(isolation = Isolation.READ_COMMITTED)
    public Held claim(long campaignId, long userId) {
        Campaign offer = campaign(campaignId, true);
        if (!offer.kind().equals("FREE")) throw ApiProblem.conflict("PURCHASE_REQUIRED", "此券需参与限时抢购");
        Instant now = Instant.now();
        var prior = jdbc.sql(HELD + " WHERE h.user_id=:user AND h.voucher_id=:voucher")
                .param("user", userId).param("voucher", campaignId).query(HeldRow.class).optional();
        if (prior.isPresent()) return prior.get().view(now);
        if (!offer.availability(now).equals("AVAILABLE")) {
            throw ApiProblem.conflict(offer.availability(now), "当前无法领取此券");
        }
        decreaseStock(campaignId);
        return held(issue(offer, userId, null), userId);
    }

    @Transactional(isolation = Isolation.READ_COMMITTED)
    public boolean persistFlash(String id, long campaignId, long userId, Instant acceptedAt) {
        Campaign offer = campaign(campaignId, true);
        if (order(id, userId).isPresent()) return true;
        if (failure(id, userId).isPresent()) return false;
        if (offer.stoppedAt() != null && !acceptedAt.isBefore(offer.stoppedAt())) {
            saveFailure(id, userId, campaignId, "STOPPED");
            return false;
        }
        if (!offer.kind().equals("FLASH") || acceptedAt.isBefore(offer.startsAt())
                || !acceptedAt.isBefore(offer.endsAt())) {
            saveFailure(id, userId, campaignId, "INVALID_WINDOW");
            return false;
        }
        if (findActivityOrder(userId, campaignId).isPresent()) {
            saveFailure(id, userId, campaignId, "ALREADY_ORDERED");
            return false;
        }
        if (offer.stock() < 1) {
            saveFailure(id, userId, campaignId, "SOLD_OUT");
            return false;
        }
        decreaseStock(campaignId);
        Instant now = Instant.now();
        Instant payBy = now.plus(Duration.ofMinutes(15));
        if (offer.usableUntil().isBefore(payBy)) payBy = offer.usableUntil();
        jdbc.sql("""
                INSERT INTO tb_voucher_order (id,voucher_id,user_id,price_cents,status,accepted_at,pay_by)
                VALUES (:id,:voucher,:user,:price,'AWAITING_PAYMENT',:accepted,:payBy)
                """).param("id", id).param("voucher", campaignId).param("user", userId)
                .param("price", offer.priceCents()).param("accepted", Timestamp.from(acceptedAt))
                .param("payBy", Timestamp.from(payBy)).update();
        return true;
    }

    Optional<Order> order(String id, long user) {
        return jdbc.sql(ORDERS + " WHERE o.id=:id AND o.user_id=:user").param("id", id).param("user", user)
                .query(OrderRow.class).optional().map(OrderRow::view);
    }

    Optional<Order> findActivityOrder(long user, long campaign) {
        return jdbc.sql(ORDERS + " WHERE o.user_id=:user AND o.voucher_id=:voucher")
                .param("user", user).param("voucher", campaign).query(OrderRow.class).optional().map(OrderRow::view);
    }

    List<Order> orders(long user) {
        return jdbc.sql(ORDERS + " WHERE o.user_id=:user ORDER BY o.accepted_at DESC,o.id LIMIT 100")
                .param("user", user).query(OrderRow.class).list().stream().map(OrderRow::view).toList();
    }

    List<Order> merchantOrders(Viewer merchant, long shop) {
        accounts.requireShop(merchant, shop);
        return jdbc.sql(ORDERS + " WHERE v.shop_id=:shop ORDER BY o.accepted_at DESC,o.id LIMIT 100")
                .param("shop", shop).query(OrderRow.class).list().stream().map(OrderRow::view).toList();
    }

    Optional<Failure> failure(String id, long user) {
        return jdbc.sql("SELECT order_id,voucher_id,reason FROM flash_failure WHERE order_id=:id AND user_id=:user")
                .param("id", id).param("user", user).query(Failure.class).optional();
    }

    private void saveFailure(String id, long user, long campaign, String reason) {
        jdbc.sql("INSERT INTO flash_failure(order_id,user_id,voucher_id,reason) VALUES (:id,:user,:voucher,:reason)")
                .param("id", id).param("user", user).param("voucher", campaign).param("reason", reason).update();
    }

    @Transactional(isolation = Isolation.READ_COMMITTED)
    public Order pay(String id, long user) {
        Order current = order(id, user).orElseThrow(() -> ApiProblem.missing("ORDER_NOT_FOUND", "券订单不存在"));
        lockOrder(id);
        current = order(id, user).orElseThrow();
        if (current.status().equals("PAID")) return current;
        if (!current.status().equals("AWAITING_PAYMENT") || !Instant.now().isBefore(current.payBy())) {
            throw ApiProblem.conflict("PAYMENT_CLOSED", "付款时间已结束");
        }
        Campaign offer = campaign(current.voucherId());
        issue(offer, user, id);
        jdbc.sql("UPDATE tb_voucher_order SET status='PAID' WHERE id=:id").param("id", id).update();
        return order(id, user).orElseThrow();
    }

    @Transactional(isolation = Isolation.READ_COMMITTED)
    public Order cancel(String id, long user) {
        order(id, user).orElseThrow(() -> ApiProblem.missing("ORDER_NOT_FOUND", "券订单不存在"));
        lockOrder(id);
        var current = order(id, user).orElseThrow();
        if (current.status().equals("CANCELLED") || current.status().equals("EXPIRED")) return current;
        if (!current.status().equals("AWAITING_PAYMENT")) {
            throw ApiProblem.conflict("ORDER_NOT_CANCELLABLE", "仅可取消待付款订单");
        }
        String result = Instant.now().isBefore(current.payBy()) ? "CANCELLED" : "EXPIRED";
        jdbc.sql("UPDATE tb_voucher_order SET status=:status WHERE id=:id").param("status", result).param("id", id).update();
        returnStock(id, current.voucherId());
        return order(id, user).orElseThrow();
    }

    @Transactional(isolation = Isolation.READ_COMMITTED)
    public Order refund(String id, long user) {
        order(id, user).orElseThrow(() -> ApiProblem.missing("ORDER_NOT_FOUND", "券订单不存在"));
        lockOrder(id);
        var current = order(id, user).orElseThrow();
        if (current.status().equals("REFUNDED")) return current;
        if (!current.status().equals("PAID") || current.heldId() == null) {
            throw ApiProblem.conflict("ORDER_NOT_REFUNDABLE", "仅可退款已付款且未使用的券");
        }
        lockHeld(current.heldId());
        requireUsable(ownedHeld(current.heldId(), user).view(Instant.now()));
        jdbc.sql("UPDATE held_voucher SET revoked_at=CURRENT_TIMESTAMP(3) WHERE id=:id")
                .param("id", current.heldId()).update();
        jdbc.sql("UPDATE tb_voucher_order SET status='REFUNDED' WHERE id=:id").param("id", id).update();
        returnStock(id, current.voucherId());
        outbox.append(Outbox.Kind.VOUCHER_REFUNDED, current.heldId(), user, current.shopId());
        return order(id, user).orElseThrow();
    }

    List<String> expiringOrders() {
        return jdbc.sql("""
                SELECT id FROM tb_voucher_order WHERE status='AWAITING_PAYMENT' AND pay_by <= CURRENT_TIMESTAMP(3)
                ORDER BY pay_by LIMIT 50
                """).query(String.class).list();
    }

    @Transactional
    public void expire(String id) {
        int closed = jdbc.sql("""
                UPDATE tb_voucher_order SET status='EXPIRED'
                WHERE id=:id AND status='AWAITING_PAYMENT' AND pay_by<=CURRENT_TIMESTAMP(3)
                """).param("id", id).update();
        if (closed == 0) return;
        long voucher = jdbc.sql("SELECT voucher_id FROM tb_voucher_order WHERE id=:id").param("id", id)
                .query(Long.class).single();
        returnStock(id, voucher);
    }

    private void returnStock(String id, long voucher) {
        jdbc.sql("UPDATE tb_voucher SET stock=stock+1 WHERE id=:voucher").param("voucher", voucher).update();
        jdbc.sql("INSERT INTO flash_stock_return (order_id,voucher_id) VALUES (:id,:voucher)")
                .param("id", id).param("voucher", voucher).update();
    }

    List<StockReturn> stockReturns() {
        return jdbc.sql("SELECT order_id,voucher_id FROM flash_stock_return WHERE applied=FALSE LIMIT 50")
                .query(StockReturn.class).list();
    }

    void markReturned(String id) {
        jdbc.sql("UPDATE flash_stock_return SET applied=TRUE WHERE order_id=:id").param("id", id).update();
    }

    List<Held> wallet(long user) {
        Instant now = Instant.now();
        return jdbc.sql(HELD + " WHERE h.user_id=:user ORDER BY h.issued_at DESC,h.id LIMIT 100")
                .param("user", user).query(HeldRow.class).list().stream().map(row -> row.view(now)).toList();
    }

    Held held(String id, long user) {
        return ownedHeld(id, user).view(Instant.now());
    }

    @Transactional(isolation = Isolation.READ_COMMITTED)
    public Pin pin(String id, long user) {
        ownedHeld(id, user);
        lockHeld(id);
        var held = ownedHeld(id, user).view(Instant.now());
        requireUsable(held);
        Instant now = Instant.now();
        var existing = jdbc.sql("SELECT code,held_id,expires_at FROM redemption_pin WHERE held_id=:id")
                .param("id", id).query(PinRow.class).optional();
        if (existing.isPresent() && now.isBefore(utc(existing.get().expiresAt()))) {
            var current = existing.get();
            return new Pin(current.code(), utc(current.expiresAt()));
        }
        Instant limit = now.plusSeconds(300);
        Instant expires = held.usableUntil().isBefore(limit) ? held.usableUntil() : limit;
        String code = String.format(Locale.ROOT, "%012d", RANDOM.nextLong(1_000_000_000_000L));
        jdbc.sql("DELETE FROM redemption_pin WHERE held_id=:id").param("id", id).update();
        jdbc.sql("INSERT INTO redemption_pin (code,held_id,expires_at) VALUES (:code,:id,:expires)")
                .param("code", code).param("id", id).param("expires", Timestamp.from(expires)).update();
        return new Pin(code, expires);
    }

    @Transactional(isolation = Isolation.READ_COMMITTED)
    public Held redeem(Viewer merchant, long shop, String code, boolean confirm) {
        accounts.requireShop(merchant, shop);
        var pin = lookupPin(code, shop);
        if (confirm) lockHeld(pin.heldId());
        pin = lookupPin(code, shop);
        var held = jdbc.sql(HELD + " WHERE h.id=:id").param("id", pin.heldId()).query(HeldRow.class)
                .single().view(Instant.now());
        if (!Instant.now().isBefore(utc(pin.expiresAt()))) {
            throw ApiProblem.conflict("PIN_EXPIRED", "核销码已过期，请顾客刷新");
        }
        if (held.status().equals("REDEEMED")) return held;
        requireUsable(held);
        if (!confirm) return held;
        jdbc.sql("INSERT INTO redemption (held_id,shop_id,merchant_id) VALUES (:id,:shop,:merchant)")
                .param("id", held.id()).param("shop", shop).param("merchant", merchant.id()).update();
        var owner = jdbc.sql("SELECT user_id FROM held_voucher WHERE id=:id").param("id", held.id()).query(Long.class).single();
        outbox.append(Outbox.Kind.VOUCHER_REDEEMED, held.id(), owner, shop);
        return jdbc.sql(HELD + " WHERE h.id=:id").param("id", held.id()).query(HeldRow.class).single().view(Instant.now());
    }

    List<Held> redemptionHistory(Viewer merchant, long shop) {
        accounts.requireShop(merchant, shop);
        return jdbc.sql(HELD + " WHERE r.shop_id=:shop ORDER BY r.redeemed_at DESC,h.id LIMIT 100")
                .param("shop", shop).query(HeldRow.class).list().stream().map(row -> row.view(Instant.now())).toList();
    }

    private PinRow lookupPin(String code, long shop) {
        return jdbc.sql("""
                SELECT p.code,p.held_id,p.expires_at FROM redemption_pin p
                  JOIN held_voucher h ON h.id=p.held_id JOIN tb_voucher v ON v.id=h.voucher_id
                 WHERE p.code=:code AND v.shop_id=:shop
                """).param("code", code).param("shop", shop).query(PinRow.class).optional()
                .orElseThrow(() -> ApiProblem.missing("PIN_NOT_FOUND", "本店无此核销码"));
    }

    private HeldRow ownedHeld(String id, long user) {
        return jdbc.sql(HELD + " WHERE h.id=:id AND h.user_id=:user").param("id", id).param("user", user)
                .query(HeldRow.class).optional().orElseThrow(() -> ApiProblem.missing("VOUCHER_NOT_FOUND", "券不存在"));
    }

    private String issue(Campaign offer, long user, String order) {
        String id = UUID.randomUUID().toString();
        jdbc.sql("""
                INSERT INTO held_voucher (id,voucher_id,user_id,order_id,usable_until)
                VALUES (:id,:voucher,:user,:order,:expires)
                """).param("id", id).param("voucher", offer.id()).param("user", user)
                .param("order", order, java.sql.Types.CHAR).param("expires", Timestamp.from(offer.usableUntil())).update();
        outbox.append(Outbox.Kind.VOUCHER_ISSUED, id, user, offer.shopId());
        return id;
    }

    private void decreaseStock(long campaign) {
        int changed = jdbc.sql("UPDATE tb_voucher SET stock=stock-1 WHERE id=:id AND stock>0")
                .param("id", campaign).update();
        if (changed != 1) throw ApiProblem.conflict("SOLD_OUT", "优惠券已领完");
    }

    private void lockHeld(String id) {
        jdbc.sql("SELECT id FROM held_voucher WHERE id=:id FOR UPDATE").param("id", id).query(String.class).single();
    }

    private void lockOrder(String id) {
        jdbc.sql("SELECT id FROM tb_voucher_order WHERE id=:id FOR UPDATE").param("id", id).query(String.class).single();
    }

    private static void requireUsable(Held held) {
        if (!held.status().equals("USABLE")) throw new ApiProblem(HttpStatus.CONFLICT, "VOUCHER_UNUSABLE", "此券已使用或已过期");
    }

    private static Instant utc(LocalDateTime value) {
        return value == null ? null : value.toInstant(ZoneOffset.UTC);
    }
}
