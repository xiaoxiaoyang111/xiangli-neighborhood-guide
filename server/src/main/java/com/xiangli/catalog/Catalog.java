package com.xiangli.catalog;

import com.xiangli.shared.ApiProblem;
import java.time.*;
import java.util.*;
import java.util.stream.Collectors;
import org.springframework.boot.ApplicationArguments;
import org.springframework.boot.ApplicationRunner;
import org.springframework.data.geo.*;
import org.springframework.data.redis.core.StringRedisTemplate;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Service;

@Service
public class Catalog implements ApplicationRunner {
    public static final ZoneId BUSINESS_ZONE = ZoneId.of("Asia/Shanghai");
    private static final String GEO_KEY = "xiangli:geo:shops";
    private static final int PAGE_SIZE = 12;
    private static final String SHOPS = """
            SELECT s.id,s.name,s.address,s.description,s.average_cents,s.longitude,s.latitude,
                   s.opens_at,s.closes_at,s.photo_index,s.status,s.revision,d.id district_id,d.name district,
                   t.id type_id,t.name category,
                   (SELECT AVG(r.rating) FROM shop_review r WHERE r.shop_id=s.id AND r.status='VISIBLE') rating,
                   (SELECT COUNT(*) FROM shop_review r WHERE r.shop_id=s.id AND r.status='VISIBLE') review_count,
                   EXISTS (SELECT 1 FROM tb_voucher v WHERE v.shop_id=s.id AND v.status='ACTIVE'
                       AND v.stock>0 AND CURRENT_TIMESTAMP>=v.starts_at AND CURRENT_TIMESTAMP<v.ends_at) has_voucher
              FROM tb_shop s JOIN district d ON s.district_id=d.id JOIN tb_shop_type t ON s.type_id=t.id
            """;

    public record Option(int id, String name) {}
    public record Filters(List<Option> districts, List<Option> categories) {}
    private record ShopRow(long id, String name, String address, String description, int averageCents,
                           double longitude, double latitude, LocalTime opensAt, LocalTime closesAt, int photoIndex,
                           String status, long revision, int districtId, String district, int typeId, String category,
                           Double rating, int reviewCount, boolean hasVoucher) {}
    public record Shop(long id, String name, String address, String description, int averageCents,
                       double longitude, double latitude, LocalTime opensAt, LocalTime closesAt, int photoIndex,
                       int districtId, String district, int typeId, String category,
                       Double rating, int reviewCount, boolean hasVoucher, boolean open, String status, long revision, Long meters) {}
    public record Page(List<Shop> items, boolean hasMore) {}
    public record Search(String q, Integer district, Integer category, boolean open, boolean voucher,
                         Integer budget, Double lng, Double lat, String sort, int page) {}

    private final JdbcClient jdbc;
    private final StringRedisTemplate redis;
    private final CatalogMapper mapper;

    Catalog(JdbcClient jdbc, StringRedisTemplate redis, CatalogMapper mapper) {
        this.jdbc = jdbc;
        this.redis = redis;
        this.mapper = mapper;
    }

    @Override
    public void run(ApplicationArguments args) {
        for (var shop : locations("SELECT id,longitude,latitude FROM tb_shop")) {
            redis.opsForGeo().add(GEO_KEY, shop.getValue(), shop.getKey());
        }
    }

    @Scheduled(fixedDelay = 2000)
    void publishNewShopLocations() {
        var pending = locations("""
                SELECT s.id,s.longitude,s.latitude FROM shop_geo_pending p
                 JOIN tb_shop s ON s.id=p.shop_id ORDER BY p.shop_id LIMIT 50
                """);
        for (var shop : pending) {
            redis.opsForGeo().add(GEO_KEY, shop.getValue(), shop.getKey());
            jdbc.sql("DELETE FROM shop_geo_pending WHERE shop_id=:id")
                    .param("id", Long.parseLong(shop.getKey())).update();
        }
    }

    private List<Map.Entry<String, Point>> locations(String query) {
        return jdbc.sql(query).query((rs, row) -> Map.entry(rs.getString("id"),
                new Point(rs.getDouble("longitude"), rs.getDouble("latitude")))).list();
    }

    Filters filters() {
        return new Filters(mapper.districts(), mapper.categories());
    }

    public Shop shop(long id) {
        return jdbc.sql(SHOPS + " WHERE s.id=:id AND s.status<>'HIDDEN'").param("id", id)
                .query(ShopRow.class).optional().map(row -> view(row, LocalTime.now(BUSINESS_ZONE), null))
                .orElseThrow(() -> ApiProblem.missing("SHOP_NOT_FOUND", "门店不存在或已下架"));
    }

    List<Shop> merchantShops(long merchant) {
        return jdbc.sql(SHOPS + """
                 JOIN merchant_shop m ON m.shop_id=s.id
                 WHERE m.merchant_id=:merchant ORDER BY s.id
                """).param("merchant", merchant).query(ShopRow.class).list().stream()
                .map(row -> view(row, LocalTime.now(BUSINESS_ZONE), null)).toList();
    }

    List<Shop> platformShops() {
        LocalTime now = LocalTime.now(BUSINESS_ZONE);
        return jdbc.sql(SHOPS + " ORDER BY s.id LIMIT 100").query(ShopRow.class).list().stream()
                .map(row -> view(row, now, null)).toList();
    }

    Page search(Search query) {
        validate(query);
        Map<Long, Long> distances = query.lng() == null ? Map.of() : nearby(query.lng(), query.lat());
        if (query.lng() != null && distances.isEmpty()) return new Page(List.of(), false);
        var sql = new StringBuilder(SHOPS).append(" WHERE s.status<>'HIDDEN'");
        var values = new HashMap<String, Object>();
        if (query.district() != null) {
            sql.append(" AND s.district_id=:district");
            values.put("district", query.district());
        }
        if (query.category() != null) {
            sql.append(" AND s.type_id=:category");
            values.put("category", query.category());
        }
        if (query.budget() != null) {
            sql.append(" AND s.average_cents<=:budget");
            values.put("budget", query.budget());
        }
        if (query.q() != null && !query.q().isBlank()) {
            String term = query.q().strip();
            sql.append(" AND (INSTR(s.name,:term)>0 OR INSTR(d.name,:term)>0 OR INSTR(t.name,:term)>0)");
            values.put("term", term);
        }
        if (query.lng() != null) {
            sql.append(" AND s.id IN (:ids)");
            values.put("ids", distances.keySet());
        }
        LocalTime now = LocalTime.now(BUSINESS_ZONE);
        Comparator<Shop> order = switch (query.sort()) {
            case "price" -> Comparator.comparingInt(Shop::averageCents);
            case "rating" -> Comparator.comparing(Shop::rating, Comparator.nullsLast(Comparator.reverseOrder()));
            default -> Comparator.comparing(Shop::meters, Comparator.nullsLast(Comparator.naturalOrder()));
        };
        List<Shop> page = jdbc.sql(sql.toString()).params(values).query(ShopRow.class).list().stream()
                .map(row -> view(row, now, distances.get(row.id())))
                .filter(shop -> !query.open() || shop.open())
                .filter(shop -> !query.voucher() || shop.hasVoucher())
                .sorted(order.thenComparingLong(Shop::id))
                .skip((long) (query.page() - 1) * PAGE_SIZE).limit(PAGE_SIZE + 1).toList();
        return new Page(page.subList(0, Math.min(page.size(), PAGE_SIZE)), page.size() > PAGE_SIZE);
    }

    private Map<Long, Long> nearby(double lng, double lat) {
        var args = org.springframework.data.redis.connection.RedisGeoCommands.GeoRadiusCommandArgs
                .newGeoRadiusArgs().includeDistance().sortAscending();
        var hits = redis.opsForGeo().radius(GEO_KEY, new Circle(new Point(lng, lat), new Distance(5, Metrics.KILOMETERS)), args);
        if (hits == null) return Map.of();
        return hits.getContent().stream().collect(Collectors.toMap(
                hit -> Long.valueOf(hit.getContent().getName()),
                hit -> Math.round(hit.getDistance().getValue() * 1000)));
    }

    private static void validate(Search query) {
        if (query.page() < 1 || query.page() > 1000 || query.q() != null && query.q().length() > 80
                || query.budget() != null && query.budget() < 0 || !Set.of("price","rating","distance").contains(query.sort())) {
            throw new ApiProblem(HttpStatus.BAD_REQUEST, "INVALID_FILTER", "请检查筛选条件");
        }
        if ((query.lng() == null) != (query.lat() == null) || query.lng() != null
                && (!Double.isFinite(query.lng()) || !Double.isFinite(query.lat())
                || Math.abs(query.lng()) > 180 || Math.abs(query.lat()) > 85.05112878)) {
            throw new ApiProblem(HttpStatus.BAD_REQUEST, "INVALID_LOCATION", "请提供有效经纬度");
        }
    }

    private static Shop view(ShopRow row, LocalTime now, Long meters) {
        boolean open = row.status().equals("PUBLISHED") && inHours(now, row.opensAt(), row.closesAt());
        return new Shop(row.id(), row.name(), row.address(), row.description(), row.averageCents(),
                row.longitude(), row.latitude(), row.opensAt(), row.closesAt(), row.photoIndex(), row.districtId(),
                row.district(), row.typeId(), row.category(), row.rating(), row.reviewCount(), row.hasVoucher(),
                open, row.status(), row.revision(), meters);
    }

    static boolean inHours(LocalTime now, LocalTime from, LocalTime to) {
        if (from.equals(to)) return true;
        if (from.isBefore(to)) return !now.isBefore(from) && now.isBefore(to);
        return !now.isBefore(from) || now.isBefore(to);
    }
}
