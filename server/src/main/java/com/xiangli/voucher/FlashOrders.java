package com.xiangli.voucher;

import com.xiangli.shared.ApiProblem;
import java.time.*;
import java.util.List;
import java.util.UUID;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.boot.ApplicationArguments;
import org.springframework.boot.ApplicationRunner;
import org.springframework.core.io.ClassPathResource;
import org.springframework.data.domain.Range;
import org.springframework.data.redis.connection.stream.*;
import org.springframework.data.redis.core.StringRedisTemplate;
import org.springframework.data.redis.core.script.DefaultRedisScript;
import org.springframework.http.HttpStatus;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Service;

@Service
class FlashOrders implements ApplicationRunner {
    private static final Logger LOG = LoggerFactory.getLogger(FlashOrders.class);
    private static final String PREFIX = "xiangli:flash:";
    private static final String STREAM = PREFIX + "orders";
    private static final String GROUP = "orders";
    private static final Duration CLAIM_AFTER = Duration.ofSeconds(15);
    private static final DefaultRedisScript<String> ACCEPT = script("flash-accept.lua", String.class);
    private static final DefaultRedisScript<Long> COMPLETE = script("flash-complete.lua", Long.class);
    private static final DefaultRedisScript<Long> INIT = new DefaultRedisScript<>("""
            local reply = redis.pcall('XGROUP','CREATE',KEYS[1],ARGV[1],'0','MKSTREAM')
            if type(reply) == 'table' and reply.err and not string.find(reply.err,'BUSYGROUP',1,true) then
                return redis.error_reply(reply.err)
            end
            return 1
            """, Long.class);
    private static final DefaultRedisScript<Long> RETURN_STOCK = new DefaultRedisScript<>("""
            if redis.call('EXISTS', KEYS[1]) == 0 then return 0 end
            if redis.call('SADD', KEYS[2], ARGV[1]) == 1 then redis.call('INCR', KEYS[1]) end
            return 1
            """, Long.class);

    record State(String id, String status, long voucherId, Vouchers.Order order, String reason) {}

    private final Vouchers vouchers;
    private final StringRedisTemplate redis;
    private final Consumer consumer = Consumer.from(GROUP, UUID.randomUUID().toString());
    private volatile boolean ready;
    private String lastPendingId = "0-0";

    FlashOrders(Vouchers vouchers, StringRedisTemplate redis) {
        this.vouchers = vouchers;
        this.redis = redis;
    }

    @Override
    public void run(ApplicationArguments args) {
        redis.execute(INIT, List.of(STREAM), GROUP);
        prepareStock();
        ready = true;
    }

    private void prepareStock() {
        for (var voucher : vouchers.flashCampaigns()) {
            redis.opsForValue().setIfAbsent(stock(voucher.id()), Integer.toString(voucher.stock()));
            vouchers.markFlashReady(voucher.id());
        }
    }

    State accept(long voucherId, long userId) {
        var existing = vouchers.findActivityOrder(userId, voucherId);
        if (existing.isPresent()) return settled(existing.get());
        Vouchers.Campaign campaign = vouchers.campaign(voucherId);
        if (!campaign.kind().equals("FLASH")) throw ApiProblem.conflict("CLAIM_REQUIRED", "此活动为免费领券");
        if (!campaign.status().equals("ACTIVE")) throw ApiProblem.conflict("STOPPED", "活动已停止");
        String id = UUID.randomUUID().toString();
        String result = redis.execute(ACCEPT, List.of(stock(voucherId), users(voucherId), STREAM, pending(id)),
                Long.toString(userId), id, Long.toString(voucherId),
                Long.toString(campaign.startsAt().toEpochMilli()), Long.toString(campaign.endsAt().toEpochMilli()));
        if (result == null || result.equals("UNAVAILABLE")) {
            throw new ApiProblem(HttpStatus.SERVICE_UNAVAILABLE, "STOCK_NOT_READY", "库存暂不可用，请稍后再试");
        }
        return switch (result) {
            case "UPCOMING" -> throw ApiProblem.conflict(result, "活动尚未开始");
            case "ENDED" -> throw ApiProblem.conflict(result, "活动已结束");
            case "SOLD_OUT" -> throw ApiProblem.conflict(result, "优惠券已抢完");
            default -> status(result, userId);
        };
    }

    State status(String id, long user) {
        var saved = vouchers.order(id, user);
        if (saved.isPresent()) return settled(saved.get());
        var failed = vouchers.failure(id, user);
        if (failed.isPresent()) return new State(id, "FAILED", failed.get().voucherId(), null, failed.get().reason());
        String marker = redis.opsForValue().get(pending(id));
        String owner = user + ":";
        if (marker != null && marker.startsWith(owner)) {
            return new State(id, "ACCEPTED", Long.parseLong(marker.substring(owner.length())), null, null);
        }
        return vouchers.order(id, user).map(FlashOrders::settled)
                .or(() -> vouchers.failure(id, user).map(value -> new State(id, "FAILED", value.voucherId(), null, value.reason())))
                .orElseThrow(() -> ApiProblem.missing("ORDER_NOT_FOUND", "券订单不存在"));
    }

    @Scheduled(fixedDelay = 700)
    void consume() {
        if (!ready) return;
        var stream = redis.<String, String>opsForStream();
        var records = stream.read(consumer, StreamReadOptions.empty().count(30), StreamOffset.create(STREAM, ReadOffset.lastConsumed()));
        if (records != null) records.forEach(this::persist);
        var range = Range.rightUnbounded(Range.Bound.exclusive(lastPendingId));
        var pending = stream.pending(STREAM, GROUP, range, 30);
        if (pending == null || pending.isEmpty()) {
            lastPendingId = "0-0";
            return;
        }
        for (var message : pending) {
            lastPendingId = message.getIdAsString();
            if (message.getElapsedTimeSinceLastDelivery().compareTo(CLAIM_AFTER) < 0) continue;
            var claimed = stream.claim(STREAM, GROUP, consumer.getName(), CLAIM_AFTER, message.getId());
            if (claimed != null) claimed.forEach(this::persist);
        }
    }

    @Scheduled(fixedDelay = 5_000)
    void releaseExpired() {
        if (!ready) return;
        prepareStock();
        for (String id : vouchers.expiringOrders()) vouchers.expire(id);
        for (var item : vouchers.stockReturns()) {
            Long applied = redis.execute(RETURN_STOCK, List.of(stock(item.voucherId()), PREFIX + "returned"),
                    item.orderId());
            if (Long.valueOf(1).equals(applied)) vouchers.markReturned(item.orderId());
        }
    }

    private void persist(MapRecord<String, String, String> message) {
        var data = message.getValue();
        String id = data.get("orderId");
        try {
            long user = Long.parseLong(data.get("userId"));
            long voucher = Long.parseLong(data.get("voucherId"));
            boolean success = vouchers.persistFlash(id, voucher, user, Instant.ofEpochMilli(Long.parseLong(data.get("acceptedAt"))));
            redis.execute(COMPLETE, List.of(STREAM, pending(id), users(voucher)), message.getId().getValue(),
                    Long.toString(user), success ? "" : id);
        } catch (RuntimeException failure) {
            LOG.warn("Could not persist flash order {} from stream entry {}. It remains pending.", id, message.getId(), failure);
        }
    }

    private static State settled(Vouchers.Order order) {
        return new State(order.id(), order.status(), order.voucherId(), order, null);
    }

    private static String pending(String id) { return PREFIX + "pending:" + id; }
    private static String stock(long id) { return PREFIX + "stock:" + id; }
    private static String users(long id) { return PREFIX + "users:" + id; }

    private static <T> DefaultRedisScript<T> script(String file, Class<T> result) {
        var script = new DefaultRedisScript<T>();
        script.setLocation(new ClassPathResource("redis/" + file));
        script.setResultType(result);
        return script;
    }
}
