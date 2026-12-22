package com.xiangli.community;

import com.xiangli.catalog.Catalog;
import com.xiangli.shared.ApiProblem;
import com.xiangli.events.Outbox;
import java.time.*;
import java.time.temporal.ChronoUnit;
import java.util.List;
import java.util.UUID;
import org.springframework.data.redis.core.StringRedisTemplate;
import org.springframework.data.redis.core.script.DefaultRedisScript;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.jdbc.support.GeneratedKeyHolder;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Isolation;
import org.springframework.transaction.annotation.Transactional;

@Service
class Community {
    private static final int PAGE_SIZE = 20;
    private static final long FIRST_PAGE = Long.MAX_VALUE;
    private static final LocalDate SIGN_EPOCH = LocalDate.of(2020, 1, 1);
    private static final DefaultRedisScript<Long> STREAK = new DefaultRedisScript<>("""
            local day = tonumber(ARGV[1])
            if redis.call('GETBIT', KEYS[1], day) == 0 then day = day - 1 end
            local count = 0
            while day >= 0 do
                local width = math.min(day + 1, 32)
                local bits = redis.call('BITFIELD_RO', KEYS[1], 'GET', 'u' .. width, day - width + 1)[1]
                for i = 1, width do
                    if bits % 2 == 0 then return count end
                    bits = math.floor(bits / 2)
                    count = count + 1
                end
                day = day - width
            end
            return count
            """, Long.class);
    private static final String BLOGS = """
            SELECT b.id,b.shop_id,s.name shop_name,b.user_id,u.nickname,b.title,b.content,b.created_at,
                   (SELECT COUNT(*) FROM blog_like l WHERE l.blog_id=b.id) likes,
                   (SELECT COUNT(*) FROM tb_blog_comments c WHERE c.blog_id=b.id AND c.status='VISIBLE') replies,
                   EXISTS(SELECT 1 FROM blog_like l WHERE l.blog_id=b.id AND l.user_id=:viewer) liked,
                   EXISTS(SELECT 1 FROM tb_follow f WHERE f.follower_id=:viewer AND f.author_id=b.user_id) following
              FROM tb_blog b JOIN tb_user u ON u.id=b.user_id JOIN tb_shop s ON s.id=b.shop_id
             WHERE b.status='VISIBLE' AND s.status<>'HIDDEN'
            """;
    private static final String REVIEWS = """
            SELECT r.id,r.shop_id,r.user_id,u.nickname,r.rating,r.content,r.verified,r.created_at
              FROM shop_review r JOIN tb_user u ON u.id=r.user_id WHERE r.status='VISIBLE'
            """;
    private static final String REPORTS = """
            SELECT id,reporter_id,target_type,target_id,reason,status,resolver_id,decision_note,created_at,resolved_at
              FROM content_report
            """;

    enum Target {
        BLOG("tb_blog"), COMMENT("tb_blog_comments"), REVIEW("shop_review");
        final String table;

        Target(String table) { this.table = table; }
    }

    record Blog(long id, long shopId, String shopName, long userId, String nickname, String title, String content,
                LocalDateTime createdAt, int likes, int replies, boolean liked, boolean following) {}
    record Comment(long id, long blogId, long userId, String nickname, String content, LocalDateTime createdAt) {}
    record Review(long id, long shopId, long userId, String nickname, int rating, String content, boolean verified,
                  LocalDateTime createdAt) {}
    record Rating(int rating, int reviews) {}
    record Report(long id, long reporterId, Target targetType, long targetId, String reason, String status,
                  Long resolverId, String decisionNote, LocalDateTime createdAt, LocalDateTime resolvedAt) {}
    record Author(long id, String nickname) {}
    record Sign(LocalDate date, boolean signed, long streak) {}

    private final JdbcClient jdbc;
    private final StringRedisTemplate redis;
    private final Catalog catalog;
    private final Outbox outbox;
    private final NoteImages images;

    Community(JdbcClient jdbc, StringRedisTemplate redis, Catalog catalog, Outbox outbox, NoteImages images) {
        this.jdbc = jdbc;
        this.redis = redis;
        this.catalog = catalog;
        this.outbox = outbox;
        this.images = images;
    }

    List<Blog> feed(long viewer, String mode, Long shop, Long before) {
        String scope = switch (mode) {
            case "all" -> "";
            case "following" -> " AND EXISTS (SELECT 1 FROM tb_follow f WHERE f.follower_id=:viewer AND f.author_id=b.user_id)";
            case "mine" -> " AND b.user_id=:viewer";
            default -> throw new ApiProblem(HttpStatus.BAD_REQUEST, "INVALID_FEED", "手记类型无效");
        };
        return jdbc.sql(BLOGS + scope + " AND (:shop IS NULL OR b.shop_id=:shop) AND b.id<:before ORDER BY b.id DESC LIMIT :limit")
                .param("viewer", viewer).param("shop", shop, java.sql.Types.BIGINT).param("before", pageBefore(before))
                .param("limit", PAGE_SIZE).query(Blog.class).list();
    }

    Blog blog(long id, long viewer) {
        return jdbc.sql(BLOGS + " AND b.id=:id").param("viewer", viewer).param("id", id)
                .query(Blog.class).optional().orElseThrow(() -> ApiProblem.missing("BLOG_NOT_FOUND", "手记不存在或已下架"));
    }

    @Transactional
    public Blog publish(long user, long shop, String title, String content, List<UUID> imageIds) {
        catalog.shop(shop);
        var key = new GeneratedKeyHolder();
        jdbc.sql("INSERT INTO tb_blog (shop_id,user_id,title,content) VALUES (:shop,:user,:title,:content)")
                .param("shop", shop).param("user", user).param("title", title.strip()).param("content", content.strip())
                .update(key, "id");
        long id = key.getKey().longValue();
        images.attach(id, user, imageIds);
        return blog(id, user);
    }

    @Transactional(isolation = Isolation.READ_COMMITTED)
    public Blog like(long user, long id, boolean enabled) {
        blog(id, user);
        String sql = enabled
                ? "INSERT INTO blog_like (blog_id,user_id) VALUES (:id,:user) ON DUPLICATE KEY UPDATE user_id=:user"
                : "DELETE FROM blog_like WHERE blog_id=:id AND user_id=:user";
        jdbc.sql(sql).param("id", id).param("user", user).update();
        return blog(id, user);
    }

    void follow(long user, long author, boolean enabled) {
        if (user == author) throw ApiProblem.conflict("SELF_FOLLOW", "不能关注自己");
        ensureAuthor(author);
        String sql = enabled
                ? "INSERT INTO tb_follow (follower_id,author_id) VALUES (:user,:author) ON DUPLICATE KEY UPDATE author_id=:author"
                : "DELETE FROM tb_follow WHERE follower_id=:user AND author_id=:author";
        jdbc.sql(sql).param("user", user).param("author", author).update();
    }

    List<Author> following(long user) {
        return jdbc.sql("""
                SELECT u.id,u.nickname FROM tb_follow f JOIN tb_user u ON u.id=f.author_id
                WHERE f.follower_id=:user ORDER BY u.id LIMIT 100
                """).param("user", user).query(Author.class).list();
    }

    List<Author> commonFollows(long user, long author) {
        ensureAuthor(author);
        return jdbc.sql("""
                SELECT u.id,u.nickname FROM tb_follow a
                JOIN tb_follow b ON a.author_id=b.author_id JOIN tb_user u ON u.id=a.author_id
                WHERE a.follower_id=:user AND b.follower_id=:author ORDER BY u.id LIMIT 100
                """).param("user", user).param("author", author).query(Author.class).list();
    }

    List<Comment> comments(long blog, Long before) {
        blog(blog, 0);
        return jdbc.sql("""
                SELECT c.id,c.blog_id,c.user_id,u.nickname,c.content,c.created_at
                FROM tb_blog_comments c JOIN tb_user u ON u.id=c.user_id
                WHERE c.blog_id=:blog AND c.status='VISIBLE' AND c.id<:before ORDER BY c.id DESC LIMIT :limit
                """).param("blog", blog).param("before", pageBefore(before)).param("limit", PAGE_SIZE)
                .query(Comment.class).list();
    }

    void comment(long user, long blog, String content) {
        blog(blog, user);
        jdbc.sql("INSERT INTO tb_blog_comments (blog_id,user_id,content) VALUES (:blog,:user,:content)")
                .param("blog", blog).param("user", user).param("content", content.strip()).update();
    }

    List<Review> reviews(long shop, Integer rating, Long before) {
        catalog.shop(shop);
        return jdbc.sql(REVIEWS + """
                 AND r.shop_id=:shop AND (:rating IS NULL OR r.rating=:rating) AND r.id<:before
                ORDER BY r.id DESC LIMIT :limit
                """).param("shop", shop).param("rating", rating, java.sql.Types.INTEGER).param("before", pageBefore(before))
                .param("limit", PAGE_SIZE).query(Review.class).list();
    }

    List<Rating> ratings(long shop) {
        catalog.shop(shop);
        return jdbc.sql("""
                SELECT rating,COUNT(*) reviews FROM shop_review WHERE shop_id=:shop AND status='VISIBLE'
                GROUP BY rating ORDER BY rating DESC
                """).param("shop", shop).query(Rating.class).list();
    }

    void review(long user, long shop, int rating, String content) {
        catalog.shop(shop);
        boolean verified = jdbc.sql("""
                SELECT EXISTS (SELECT 1 FROM redemption r JOIN held_voucher h ON h.id=r.held_id
                WHERE h.user_id=:user AND r.shop_id=:shop)
                """).param("user", user).param("shop", shop).query(Boolean.class).single();
        try {
            jdbc.sql("INSERT INTO shop_review (shop_id,user_id,rating,content,verified) VALUES (:shop,:user,:rating,:content,:verified)")
                    .param("shop", shop).param("user", user).param("rating", rating).param("content", content.strip())
                    .param("verified", verified).update();
        } catch (org.springframework.dao.DuplicateKeyException duplicate) {
            throw ApiProblem.conflict("REVIEW_EXISTS", "你已评价该门店");
        }
    }

    @Transactional(isolation = Isolation.READ_COMMITTED)
    public void hideOwn(long user, Target target, long id) {
        int changed = jdbc.sql("UPDATE " + target.table + " SET status='HIDDEN' WHERE id=:id AND user_id=:user")
                .param("id", id).param("user", user).update();
        if (changed == 0) throw ApiProblem.missing("CONTENT_NOT_FOUND", "内容不存在");
    }

    @Transactional(isolation = Isolation.READ_COMMITTED)
    public Report report(long user, Target target, long id, String reason) {
        var prior = jdbc.sql(REPORTS + " WHERE reporter_id=:user AND target_type=:type AND target_id=:id")
                .param("user", user).param("type", target.name()).param("id", id).query(Report.class).optional();
        if (prior.isPresent()) return prior.get();
        jdbc.sql("SELECT id FROM " + target.table + " WHERE id=:id AND status='VISIBLE' FOR UPDATE").param("id", id)
                .query(Long.class).optional().orElseThrow(() -> ApiProblem.missing("CONTENT_NOT_FOUND", "内容不存在或已下架"));
        jdbc.sql("""
                INSERT INTO content_report (reporter_id,target_type,target_id,reason)
                VALUES (:user,:type,:id,:reason) ON DUPLICATE KEY UPDATE id=id
                """).param("user", user).param("type", target.name()).param("id", id).param("reason", reason.strip()).update();
        return jdbc.sql(REPORTS + " WHERE reporter_id=:user AND target_type=:type AND target_id=:id")
                .param("user", user).param("type", target.name()).param("id", id).query(Report.class).single();
    }

    List<Report> reports(Long reporter, String status, Long before) {
        return jdbc.sql(REPORTS + """
                 WHERE (:user IS NULL OR reporter_id=:user) AND (:status IS NULL OR status=:status)
                   AND id<:before ORDER BY id DESC LIMIT :limit
                """).param("user", reporter, java.sql.Types.BIGINT).param("status", status, java.sql.Types.VARCHAR)
                .param("before", pageBefore(before)).param("limit", PAGE_SIZE).query(Report.class).list();
    }

    @Transactional(isolation = Isolation.READ_COMMITTED)
    public Report resolve(long id, long resolver, boolean remove, String decision) {
        Report report = jdbc.sql(REPORTS + " WHERE id=:id FOR UPDATE").param("id", id).query(Report.class).optional()
                .orElseThrow(() -> ApiProblem.missing("REPORT_NOT_FOUND", "举报不存在"));
        if (!report.status().equals("PENDING")) throw ApiProblem.conflict("REPORT_RESOLVED", "举报已经处理");
        if (remove) {
            jdbc.sql("UPDATE " + report.targetType().table + " SET status='HIDDEN' WHERE id=:id")
                    .param("id", report.targetId()).update();
        }
        jdbc.sql("""
                UPDATE content_report SET status=:status,resolver_id=:resolver,decision_note=:note,
                       resolved_at=CURRENT_TIMESTAMP(3) WHERE id=:id
                """).param("status", remove ? "REMOVED" : "DISMISSED").param("resolver", resolver)
                .param("note", decision.strip()).param("id", id).update();
        outbox.append(Outbox.Kind.REPORT_RESOLVED, Long.toString(id), report.reporterId(), null);
        return jdbc.sql(REPORTS + " WHERE id=:id").param("id", id).query(Report.class).single();
    }

    Sign sign(long user, boolean checkIn) {
        LocalDate date = LocalDate.now(Catalog.BUSINESS_ZONE);
        long offset = ChronoUnit.DAYS.between(SIGN_EPOCH, date);
        String key = "xiangli:sign:" + user;
        if (checkIn) redis.opsForValue().setBit(key, offset, true);
        boolean signed = Boolean.TRUE.equals(redis.opsForValue().getBit(key, offset));
        Long streak = redis.execute(STREAK, List.of(key), Long.toString(offset));
        return new Sign(date, signed, streak == null ? 0 : streak);
    }

    private void ensureAuthor(long author) {
        jdbc.sql("SELECT id FROM tb_user WHERE id=:author AND role='CONSUMER'").param("author", author)
                .query(Long.class).optional().orElseThrow(() -> ApiProblem.missing("AUTHOR_NOT_FOUND", "用户不存在"));
    }

    private static long pageBefore(Long before) { return before == null ? FIRST_PAGE : before; }
}
