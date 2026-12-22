package com.xiangli.catalog;

import com.xiangli.account.Accounts;
import com.xiangli.shared.ApiProblem;
import jakarta.validation.Valid;
import jakarta.validation.constraints.*;
import java.time.LocalDateTime;
import java.time.LocalTime;
import java.util.List;
import org.springframework.dao.DuplicateKeyException;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.*;

@RestController
@RequestMapping("/api")
class ShopOperations {
    enum Visibility { PUBLISHED, PAUSED, HIDDEN }
    record EditShop(@PositiveOrZero long revision, @NotBlank @Size(max = 160) String address,
                    @NotBlank @Size(max = 500) String description, @NotNull LocalTime opensAt,
                    @NotNull LocalTime closesAt, boolean paused) {}
    record ModerateShop(@PositiveOrZero long revision, @NotNull Visibility status, @NotBlank @Size(max = 400) String reason) {}
    record Audit(long id, long operatorId, String action, long resourceId, String detail, LocalDateTime operatedAt) {}

    private final JdbcClient jdbc;
    private final Accounts accounts;
    private final Catalog catalog;

    ShopOperations(JdbcClient jdbc, Accounts accounts, Catalog catalog) {
        this.jdbc = jdbc; this.accounts = accounts; this.catalog = catalog;
    }

    @PatchMapping("/merchant/shops/{id}")
    @Transactional
    Catalog.Shop edit(@PathVariable long id, @RequestBody @Valid EditShop body,
                      @RequestHeader(required = false) String authorization) {
        var merchant = accounts.require(authorization, Accounts.Role.MERCHANT);
        accounts.requireShop(merchant, id);
        String status = body.paused() ? "PAUSED" : "PUBLISHED";
        int changed;
        try {
            changed = jdbc.sql("""
                UPDATE tb_shop SET address=:address,description=:description,opens_at=:opens,closes_at=:closes,
                       status=:status,revision=revision+1 WHERE id=:id AND revision=:revision AND status<>'HIDDEN'
                """).param("address", body.address().strip()).param("description", body.description().strip())
                .param("opens", body.opensAt()).param("closes", body.closesAt()).param("status", status)
                .param("id", id).param("revision", body.revision()).update();
        } catch (DuplicateKeyException duplicate) {
            throw ApiProblem.conflict("SHOP_ALREADY_REGISTERED", "相同名称及地址的门店已存在");
        }
        if (changed != 1) throw ApiProblem.conflict("SHOP_CHANGED", "门店已变更，请刷新后重试");
        audit(merchant.id(), "MERCHANT_SHOP_EDITED", id, status);
        return catalog.shop(id);
    }

    @GetMapping("/platform/shops")
    List<Catalog.Shop> shops(@RequestHeader(required = false) String authorization) {
        accounts.require(authorization, Accounts.Role.PLATFORM);
        return catalog.platformShops();
    }

    @PatchMapping("/platform/shops/{id}")
    @ResponseStatus(org.springframework.http.HttpStatus.NO_CONTENT)
    @Transactional
    void moderate(@PathVariable long id, @RequestBody @Valid ModerateShop body,
                  @RequestHeader(required = false) String authorization) {
        var platform = accounts.require(authorization, Accounts.Role.PLATFORM);
        int changed = jdbc.sql("UPDATE tb_shop SET status=:status,revision=revision+1 WHERE id=:id AND revision=:revision")
                .param("id", id).param("revision", body.revision()).param("status", body.status().name()).update();
        if (changed != 1) throw ApiProblem.conflict("SHOP_CHANGED", "门店已变更，请刷新后重试");
        audit(platform.id(), "PLATFORM_SHOP_MODERATED", id, body.reason().strip());
    }

    @GetMapping("/platform/audit")
    List<Audit> auditLog(@RequestParam(required = false) Long operator, @RequestParam(required = false) Long before,
                         @RequestHeader(required = false) String authorization) {
        accounts.require(authorization, Accounts.Role.PLATFORM);
        return jdbc.sql("""
                SELECT id,operator_id,action,resource_id,detail,operated_at FROM operation_audit
                WHERE (:operator IS NULL OR operator_id=:operator) AND id<:before ORDER BY id DESC LIMIT 50
                """).param("operator", operator, java.sql.Types.BIGINT).param("before", before == null ? Long.MAX_VALUE : before)
                .query(Audit.class).list();
    }

    private void audit(long operator, String action, long shop, String detail) {
        jdbc.sql("INSERT INTO operation_audit(operator_id,action,resource_id,detail) VALUES (:user,:action,:shop,:detail)")
                .param("user", operator).param("action", action).param("shop", shop).param("detail", detail).update();
    }
}
