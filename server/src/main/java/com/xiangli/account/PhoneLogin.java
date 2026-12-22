package com.xiangli.account;

import com.xiangli.shared.ApiProblem;
import java.nio.charset.StandardCharsets;
import java.security.GeneralSecurityException;
import java.security.SecureRandom;
import java.time.Duration;
import java.util.HexFormat;
import java.util.List;
import java.util.Locale;
import java.util.Set;
import javax.crypto.Mac;
import javax.crypto.spec.SecretKeySpec;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.data.redis.core.StringRedisTemplate;
import org.springframework.data.redis.core.script.DefaultRedisScript;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;

@Service
class PhoneLogin {
    record SendResult(int expiresIn, int resendAfter, String testCode) {}

    private static final SecureRandom RANDOM = new SecureRandom();
    private static final String PREFIX = "xiangli:sms:";
    private static final Duration LIFETIME = Duration.ofMinutes(5);
    private static final DefaultRedisScript<Long> RESERVE = new DefaultRedisScript<>("""
            if redis.call('EXISTS', KEYS[1]) == 1 or tonumber(redis.call('GET', KEYS[2]) or '0') >= 5
                or tonumber(redis.call('GET', KEYS[3]) or '0') >= 50
                or tonumber(redis.call('GET', KEYS[4]) or '0') >= 500 then return 0 end
            redis.call('SET', KEYS[1], '1', 'EX', 60)
            for i = 2, 4 do
                if redis.call('INCR', KEYS[i]) == 1 then
                    redis.call('EXPIRE', KEYS[i], i == 3 and 60 or 86400)
                end
            end
            return 1
            """, Long.class);
    private static final DefaultRedisScript<Long> SAVE = new DefaultRedisScript<>("""
            redis.call('SET', KEYS[1], ARGV[1], 'EX', ARGV[2])
            redis.call('DEL', KEYS[2])
            return 1
            """, Long.class);
    private static final DefaultRedisScript<Long> VERIFY = new DefaultRedisScript<>("""
            local expected = redis.call('GET', KEYS[1])
            if not expected then return 0 end
            if expected == ARGV[1] then
                redis.call('DEL', KEYS[1], KEYS[2])
                return 1
            end
            local count = redis.call('INCR', KEYS[2])
            if count == 1 then redis.call('PEXPIRE', KEYS[2], redis.call('PTTL', KEYS[1])) end
            if count >= 5 then redis.call('DEL', KEYS[1], KEYS[2]) return -1 end
            return 0
            """, Long.class);

    private final StringRedisTemplate redis;
    private final Accounts accounts;
    private final SmsDelivery delivery;
    private final String mode;
    private final SecretKeySpec key;

    PhoneLogin(StringRedisTemplate redis, Accounts accounts, ObjectProvider<SmsDelivery> delivery,
               @Value("${xiangli.sms.mode}") String mode, @Value("${xiangli.sms.pepper}") String pepper,
               @Value("${server.address}") String bind) {
        if (!Set.of("disabled", "test", "aliyun").contains(mode)) throw new IllegalArgumentException("Unknown SMS mode");
        if (mode.equals("test") && !Set.of("127.0.0.1", "::1", "localhost").contains(bind)) {
            throw new IllegalArgumentException("SMS test mode requires a loopback bind address");
        }
        if (mode.equals("aliyun") && pepper.length() < 32) {
            throw new IllegalArgumentException("Aliyun SMS requires an independent random pepper of at least 32 characters");
        }
        this.redis = redis;
        this.accounts = accounts;
        this.mode = mode;
        this.delivery = delivery.getIfAvailable();
        byte[] bytes = pepper.isBlank() ? RANDOM.generateSeed(32) : pepper.getBytes(StandardCharsets.UTF_8);
        this.key = new SecretKeySpec(bytes, "HmacSHA256");
    }

    boolean available() {
        return !mode.equals("disabled");
    }

    SendResult send(String phone) {
        ensureEnabled();
        String id = digest("phone:" + phone);
        Long reserved = redis.execute(RESERVE, List.of(PREFIX + "cooldown:" + id, PREFIX + "day:" + id,
                PREFIX + "global:minute", PREFIX + "global:day"));
        if (!Long.valueOf(1).equals(reserved)) {
            throw new ApiProblem(HttpStatus.TOO_MANY_REQUESTS, "SMS_LIMIT", "发送次数过多，请稍后再试");
        }

        String code = String.format(Locale.ROOT, "%06d", RANDOM.nextInt(1_000_000));
        if (delivery != null) delivery.send(phone, code);
        redis.execute(SAVE, verificationKeys(id), digest(id + ":" + code), Long.toString(LIFETIME.toSeconds()));
        return new SendResult((int) LIFETIME.toSeconds(), 60, mode.equals("test") ? code : null);
    }

    Accounts.Login login(String phone, String code) {
        ensureEnabled();
        String id = digest("phone:" + phone);
        Long verified = redis.execute(VERIFY, verificationKeys(id), digest(id + ":" + code));
        if (!Long.valueOf(1).equals(verified)) {
            throw new ApiProblem(HttpStatus.UNAUTHORIZED, "SMS_CODE_INVALID", "验证码错误或已失效，请重新获取");
        }
        return accounts.loginByVerifiedPhone(phone);
    }

    private void ensureEnabled() {
        if (!available()) throw new ApiProblem(HttpStatus.SERVICE_UNAVAILABLE, "SMS_DISABLED", "该环境暂未启用短信登录");
    }

    private List<String> verificationKeys(String id) {
        return List.of(PREFIX + "code:" + id, PREFIX + "attempts:" + id);
    }

    private String digest(String text) {
        try {
            Mac mac = Mac.getInstance(key.getAlgorithm());
            mac.init(key);
            return HexFormat.of().formatHex(mac.doFinal(text.getBytes(StandardCharsets.UTF_8)));
        } catch (GeneralSecurityException unavailable) {
            throw new IllegalStateException("OTP storage digest unavailable", unavailable);
        }
    }
}
