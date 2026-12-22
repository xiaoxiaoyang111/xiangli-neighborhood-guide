package com.xiangli.account;

import com.xiangli.shared.ApiProblem;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.time.Duration;
import java.util.List;
import java.util.UUID;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.ApplicationArguments;
import org.springframework.boot.ApplicationRunner;
import org.springframework.data.redis.core.StringRedisTemplate;
import org.springframework.data.redis.core.script.DefaultRedisScript;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;

@Service
public class Accounts implements ApplicationRunner {
    public enum Role { CONSUMER, MERCHANT, PLATFORM }
    public record Viewer(long id, String account, String nickname, Role role, boolean canManageShops) {}
    public record Login(String token, Viewer viewer) {}

    private static final String PREFIX = "xiangli:";
    private static final String VIEWER = """
            SELECT u.id,u.account,u.nickname,u.role,
                   EXISTS (SELECT 1 FROM merchant_shop m WHERE m.merchant_id=u.id) can_manage_shops
            FROM tb_user u
            """;
    private static final DefaultRedisScript<Long> ATTEMPT = new DefaultRedisScript<>("""
            local attempts = redis.call('INCR', KEYS[1])
            if attempts == 1 then redis.call('EXPIRE', KEYS[1], 300) end
            return attempts
            """, Long.class);

    private final JdbcClient jdbc;
    private final StringRedisTemplate redis;
    private final String consumerCode;
    private final String merchantCode;
    private final String platformCode;
    private final String platformPhone;

    public Accounts(JdbcClient jdbc, StringRedisTemplate redis,
                    @Value("${xiangli.demo.consumer-code}") String consumerCode,
                    @Value("${xiangli.demo.merchant-code}") String merchantCode,
                    @Value("${xiangli.demo.platform-code}") String platformCode,
                    @Value("${xiangli.sms.platform-phone}") String platformPhone) {
        this.jdbc = jdbc;
        this.redis = redis;
        this.consumerCode = consumerCode;
        this.merchantCode = merchantCode;
        this.platformCode = platformCode;
        this.platformPhone = platformPhone;
        if (!platformPhone.isBlank() && !platformPhone.matches("1[3-9][0-9]{9}")) {
            throw new IllegalArgumentException("Enter a valid platform phone number");
        }
        var codes = java.util.stream.Stream.of(consumerCode, merchantCode, platformCode)
                .filter(code -> !code.isBlank()).toList();
        if (codes.stream().distinct().count() != codes.size()) {
            throw new IllegalArgumentException("Demo codes must differ between roles");
        }
    }

    public Login login(String account, String code) {
        String attempts = PREFIX + "demo-attempts:" + account;
        Long count = redis.execute(ATTEMPT, List.of(attempts));
        if (count == null || count > 5) {
            throw new ApiProblem(HttpStatus.TOO_MANY_REQUESTS, "LOGIN_LIMIT", "尝试次数过多，请稍后再试");
        }
        var viewer = jdbc.sql(VIEWER + " WHERE u.account = :account")
                .param("account", account).query(Viewer.class).optional().orElse(null);
        String expected = viewer == null ? "" : switch (viewer.role()) {
            case CONSUMER -> consumerCode;
            case MERCHANT -> merchantCode;
            case PLATFORM -> platformCode;
        };
        if (expected.isBlank() || !MessageDigest.isEqual(expected.getBytes(StandardCharsets.UTF_8),
                code.getBytes(StandardCharsets.UTF_8))) {
            throw new ApiProblem(HttpStatus.UNAUTHORIZED, "INVALID_DEMO_LOGIN", "演示账号或口令有误");
        }
        redis.delete(attempts);
        return session(viewer);
    }

    @Override
    public void run(ApplicationArguments args) {
        if (platformPhone.isBlank()) return;
        jdbc.sql("UPDATE tb_user SET phone=:phone WHERE account='platform-a' AND role='PLATFORM'")
                .param("phone", platformPhone).update();
    }

    boolean demoAvailable() {
        return !consumerCode.isBlank() || !merchantCode.isBlank() || !platformCode.isBlank();
    }

    Login loginByVerifiedPhone(String phone) {
        String key = UUID.randomUUID().toString().replace("-", "");
        jdbc.sql("""
                INSERT INTO tb_user (account,nickname,role,phone) VALUES (:account,:nickname,'CONSUMER',:phone)
                ON DUPLICATE KEY UPDATE id=id
                """).param("account", "sms-" + key.substring(0, 24)).param("nickname", "巷友" + key.substring(0, 6))
                .param("phone", phone).update();
        var viewer = jdbc.sql(VIEWER + " WHERE u.phone = :phone").param("phone", phone)
                .query(Viewer.class).single();
        return session(viewer);
    }

    private Login session(Viewer viewer) {
        String token = UUID.randomUUID().toString();
        redis.opsForValue().set(PREFIX + "session:" + token, Long.toString(viewer.id()), Duration.ofHours(8));
        return new Login(token, viewer);
    }

    public Viewer require(String authorization, Role role) {
        String key = sessionKey(authorization);
        String id = redis.opsForValue().get(key);
        if (id == null) throw unauthorized();
        var viewer = jdbc.sql(VIEWER + " WHERE u.id = :id")
                .param("id", Long.parseLong(id)).query(Viewer.class).optional().orElseThrow(Accounts::unauthorized);
        if (role != null && (role == Role.MERCHANT ? !viewer.canManageShops() : viewer.role() != role)) {
            throw new ApiProblem(HttpStatus.FORBIDDEN, "ROLE_REQUIRED", "当前账号无权执行此操作");
        }
        return viewer;
    }

    public void logout(String authorization) {
        redis.delete(sessionKey(authorization));
    }

    public void requireShop(Viewer viewer, long shopId) {
        boolean allowed = jdbc.sql("""
                SELECT EXISTS (SELECT 1 FROM merchant_shop WHERE merchant_id = :merchant AND shop_id = :shop)
                """).param("merchant", viewer.id()).param("shop", shopId).query(Boolean.class).single();
        if (!allowed) throw new ApiProblem(HttpStatus.FORBIDDEN, "SHOP_SCOPE", "此门店不在账号的经营范围内");
    }

    private static String sessionKey(String authorization) {
        if (authorization == null || !authorization.startsWith("Bearer ")) throw unauthorized();
        String token = authorization.substring(7);
        if (token.length() != 36 || !token.matches("[0-9a-f-]{36}")) throw unauthorized();
        return PREFIX + "session:" + token;
    }

    private static ApiProblem unauthorized() {
        return new ApiProblem(HttpStatus.UNAUTHORIZED, "LOGIN_REQUIRED", "请先登录");
    }
}
