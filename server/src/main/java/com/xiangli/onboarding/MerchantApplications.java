package com.xiangli.onboarding;

import com.xiangli.shared.ApiProblem;
import com.xiangli.shared.ImageFiles;
import jakarta.validation.constraints.*;
import java.math.BigDecimal;
import java.sql.Types;
import java.time.LocalDateTime;
import java.time.LocalTime;
import java.util.List;
import org.springframework.dao.DuplicateKeyException;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.jdbc.support.GeneratedKeyHolder;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Isolation;
import org.springframework.transaction.annotation.Transactional;

@Service
class MerchantApplications {
    enum Status { PENDING, APPROVED, REJECTED, WITHDRAWN }
    enum Decision { APPROVE, REJECT }

    record Submission(
            @NotBlank @Size(max = 80) String shopName,
            @Positive int districtId,
            @Positive int categoryId,
            @NotBlank @Size(max = 160) String address,
            @NotBlank @Size(max = 500) String description,
            @Min(0) @Max(100_000) int averageCents,
            @NotNull @Digits(integer = 3, fraction = 6) @DecimalMin("-180") @DecimalMax("180") BigDecimal longitude,
            @NotNull @Digits(integer = 2, fraction = 6) @DecimalMin("-85.051128") @DecimalMax("85.051128") BigDecimal latitude,
            @NotNull LocalTime opensAt,
            @NotNull LocalTime closesAt,
            @NotBlank @Size(max = 100) String businessName,
            @NotBlank @Pattern(regexp = "[A-Za-z0-9-]{5,40}") String registrationNumber,
            @NotBlank @Size(max = 40) String contactName,
            @NotBlank @Pattern(regexp = "\\+?[0-9][0-9 -]{5,22}[0-9]") String contactPhone) {}

    record Application(long id, long applicantId, String applicantName, String shopName, int districtId, String district,
                       int categoryId, String category, String address, String description, int averageCents,
                       BigDecimal longitude, BigDecimal latitude, LocalTime opensAt, LocalTime closesAt,
                       String businessName, String registrationNumber, String contactName, String contactPhone,
                       Status status, Long reviewerId, String decisionReason, Long shopId,
                       LocalDateTime submittedAt, LocalDateTime reviewedAt) {}

    record Evidence(String mediaType, byte[] payload) {}

    private static final String APPLICATIONS = """
            SELECT a.id,a.applicant_id,u.nickname applicant_name,a.shop_name,a.district_id,d.name district,
                   a.type_id category_id,t.name category,a.address,a.description,a.average_cents,
                   a.longitude,a.latitude,a.opens_at,a.closes_at,a.business_name,a.registration_number,
                   a.contact_name,a.contact_phone,a.status,a.reviewer_id,a.decision_reason,a.shop_id,
                   a.submitted_at,a.reviewed_at
              FROM merchant_application a JOIN tb_user u ON u.id=a.applicant_id
              JOIN district d ON d.id=a.district_id JOIN tb_shop_type t ON t.id=a.type_id
            """;

    private final JdbcClient jdbc;

    MerchantApplications(JdbcClient jdbc) {
        this.jdbc = jdbc;
    }

    @Transactional(isolation = Isolation.READ_COMMITTED)
    public Application submit(long applicant, Submission input, byte[] license) {
        String type = ImageFiles.validate(license);
        validOption("SELECT id FROM district WHERE id=:id", input.districtId(), "所选街区不存在");
        validOption("SELECT id FROM tb_shop_type WHERE id=:id", input.categoryId(), "所选分类不存在");
        var id = new GeneratedKeyHolder();
        try {
            jdbc.sql("""
                    INSERT INTO merchant_application (applicant_id,district_id,type_id,shop_name,address,description,
                        average_cents,longitude,latitude,opens_at,closes_at,business_name,registration_number,
                        contact_name,contact_phone,license_type,license_data)
                    VALUES (:applicant,:district,:category,:shop,:address,:description,:average,:lng,:lat,:opens,:closes,
                        :business,:number,:contact,:phone,:licenseType,:license)
                    """)
                    .param("applicant", applicant).param("district", input.districtId()).param("category", input.categoryId())
                    .param("shop", input.shopName().strip()).param("address", input.address().strip())
                    .param("description", input.description().strip()).param("average", input.averageCents())
                    .param("lng", input.longitude()).param("lat", input.latitude())
                    .param("opens", input.opensAt()).param("closes", input.closesAt())
                    .param("business", input.businessName().strip()).param("number", input.registrationNumber())
                    .param("contact", input.contactName().strip()).param("phone", input.contactPhone())
                    .param("licenseType", type).param("license", license).update(id, "id");
        } catch (DuplicateKeyException duplicate) {
            throw ApiProblem.conflict("APPLICATION_PENDING", "已有一份待审核申请，可查看进度或撤回后重新提交");
        }
        return find(id.getKey().longValue(), applicant);
    }

    List<Application> list(Long applicant, Status status, Long before) {
        return jdbc.sql(APPLICATIONS + """
                 WHERE (:applicant IS NULL OR a.applicant_id=:applicant) AND (:status IS NULL OR a.status=:status)
                   AND a.id<:before ORDER BY a.id DESC LIMIT 20
                """).param("applicant", applicant, Types.BIGINT)
                .param("status", status == null ? null : status.name(), Types.VARCHAR)
                .param("before", before == null ? Long.MAX_VALUE : before)
                .query(Application.class).list();
    }

    Application find(long id, Long applicant) {
        return jdbc.sql(APPLICATIONS + " WHERE a.id=:id AND (:applicant IS NULL OR a.applicant_id=:applicant)")
                .param("id", id).param("applicant", applicant, Types.BIGINT)
                .query(Application.class).optional().orElseThrow(MerchantApplications::missing);
    }

    Evidence license(long id, Long applicant) {
        return jdbc.sql("""
                SELECT license_type,license_data FROM merchant_application
                WHERE id=:id AND (:applicant IS NULL OR applicant_id=:applicant)
                """).param("id", id).param("applicant", applicant, Types.BIGINT)
                .query((rs, row) -> new Evidence(rs.getString("license_type"), rs.getBytes("license_data")))
                .optional().orElseThrow(MerchantApplications::missing);
    }

    @Transactional(isolation = Isolation.READ_COMMITTED)
    public Application withdraw(long id, long applicant) {
        lock(id, applicant);
        var application = find(id, applicant);
        if (application.status() == Status.WITHDRAWN) return application;
        ensurePending(application);
        jdbc.sql("UPDATE merchant_application SET status='WITHDRAWN',reviewed_at=CURRENT_TIMESTAMP(3) WHERE id=:id")
                .param("id", id).update();
        audit(applicant, id, "MERCHANT_APPLICATION_WITHDRAWN", "申请人撤回");
        return find(id, applicant);
    }

    @Transactional(isolation = Isolation.READ_COMMITTED)
    public Application decide(long id, long reviewer, Decision decision, String reason) {
        lock(id, null);
        var application = find(id, null);
        ensurePending(application);
        Long shop = decision == Decision.APPROVE ? createShop(application) : null;
        Status status = shop != null ? Status.APPROVED : Status.REJECTED;
        jdbc.sql("""
                UPDATE merchant_application SET status=:status,reviewer_id=:reviewer,decision_reason=:reason,
                    shop_id=:shop,reviewed_at=CURRENT_TIMESTAMP(3) WHERE id=:id
                """).param("status", status.name()).param("reviewer", reviewer)
                .param("reason", reason.strip()).param("shop", shop, Types.BIGINT).param("id", id).update();
        audit(reviewer, id, "MERCHANT_APPLICATION_" + status.name(), reason.strip());
        return find(id, null);
    }

    private long createShop(Application application) {
        var key = new GeneratedKeyHolder();
        try {
            jdbc.sql("""
                    INSERT INTO tb_shop (type_id,district_id,name,address,description,average_cents,longitude,latitude,
                        opens_at,closes_at,photo_index,status)
                    SELECT type_id,district_id,shop_name,address,description,average_cents,longitude,latitude,
                        opens_at,closes_at,-1,'PUBLISHED' FROM merchant_application WHERE id=:id
                    """).param("id", application.id()).update(key, "id");
        } catch (DuplicateKeyException duplicate) {
            throw ApiProblem.conflict("SHOP_ALREADY_REGISTERED", "相同名称及地址的门店已存在，请核实后驳回申请");
        }
        long shop = key.getKey().longValue();
        jdbc.sql("INSERT INTO merchant_shop (merchant_id,shop_id) VALUES (:owner,:shop)")
                .param("owner", application.applicantId()).param("shop", shop).update();
        jdbc.sql("INSERT INTO shop_geo_pending (shop_id) VALUES (:shop)").param("shop", shop).update();
        return shop;
    }

    private void lock(long id, Long applicant) {
        jdbc.sql("""
                SELECT id FROM merchant_application WHERE id=:id AND (:applicant IS NULL OR applicant_id=:applicant)
                FOR UPDATE
                """).param("id", id).param("applicant", applicant, Types.BIGINT).query(Long.class).optional()
                .orElseThrow(MerchantApplications::missing);
    }

    private void audit(long operator, long id, String action, String detail) {
        jdbc.sql("""
                INSERT INTO operation_audit (operator_id,action,resource_id,detail) VALUES (:operator,:action,:id,:detail)
                """).param("operator", operator).param("action", action).param("id", id).param("detail", detail).update();
    }

    private void validOption(String query, int id, String error) {
        jdbc.sql(query).param("id", id).query(Integer.class).optional()
                .orElseThrow(() -> new ApiProblem(HttpStatus.BAD_REQUEST, "INVALID_SHOP_OPTION", error));
    }

    private static void ensurePending(Application application) {
        if (application.status() != Status.PENDING) {
            throw ApiProblem.conflict("APPLICATION_RESOLVED", "申请状态已变化，请刷新");
        }
    }

    private static ApiProblem missing() {
        return ApiProblem.missing("APPLICATION_NOT_FOUND", "入驻申请不存在");
    }
}
