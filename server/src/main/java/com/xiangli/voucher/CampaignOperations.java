package com.xiangli.voucher;

import com.xiangli.account.Accounts;
import com.xiangli.catalog.Catalog;
import com.xiangli.shared.ApiProblem;
import jakarta.validation.Valid;
import jakarta.validation.constraints.*;
import java.sql.Timestamp;
import java.time.Instant;
import java.util.List;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.jdbc.support.GeneratedKeyHolder;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.*;

@RestController
@RequestMapping("/api")
class CampaignOperations {
    enum Kind { FREE, FLASH }
    record Draft(@Positive long shopId, @NotBlank @Size(max = 100) String title,
                 @NotBlank @Size(max = 500) String rules, @NotNull Kind kind,
                 @Min(0) @Max(500000) int priceCents, @Min(1) @Max(100000) int stock,
                 @NotNull Instant startsAt, @NotNull Instant endsAt, @NotNull Instant usableUntil) {}
    record Reason(@NotBlank @Size(max = 400) String reason) {}
    record Stock(@Positive @Max(100000) int additional) {}

    private final Accounts accounts;
    private final JdbcClient jdbc;
    private final Catalog catalog;
    private final Vouchers vouchers;

    CampaignOperations(Accounts accounts, JdbcClient jdbc, Catalog catalog, Vouchers vouchers) {
        this.accounts=accounts; this.jdbc=jdbc; this.catalog=catalog; this.vouchers=vouchers;
    }

    @GetMapping("/merchant/campaigns")
    List<Vouchers.Campaign> campaigns(@RequestParam long shopId, @RequestHeader(required = false) String authorization) {
        accounts.requireShop(accounts.require(authorization, Accounts.Role.MERCHANT), shopId);
        return vouchers.shopCampaigns(shopId, false);
    }

    @PostMapping("/merchant/campaigns")
    @ResponseStatus(HttpStatus.CREATED)
    @Transactional
    Vouchers.Campaign create(@RequestBody @Valid Draft body, @RequestHeader(required = false) String authorization) {
        var actor = accounts.require(authorization, Accounts.Role.MERCHANT);
        accounts.requireShop(actor, body.shopId());
        catalog.shop(body.shopId());
        if (!body.endsAt().isAfter(Instant.now()) || !body.startsAt().isBefore(body.endsAt())
                || body.usableUntil().isBefore(body.endsAt()) || (body.kind() == Kind.FREE) != (body.priceCents() == 0)) {
            throw new ApiProblem(HttpStatus.BAD_REQUEST, "INVALID_CAMPAIGN", "请检查活动期限、使用期限和券价");
        }
        var key = new GeneratedKeyHolder();
        jdbc.sql("""
                INSERT INTO tb_voucher(shop_id,title,rules,kind,price_cents,stock,starts_at,ends_at,usable_until)
                VALUES (:shop,:title,:rules,:kind,:price,:stock,:starts,:ends,:expires)
                """).param("shop",body.shopId()).param("title",body.title().strip()).param("rules",body.rules().strip())
                .param("kind",body.kind().name()).param("price",body.priceCents()).param("stock",body.stock())
                .param("starts",Timestamp.from(body.startsAt())).param("ends",Timestamp.from(body.endsAt()))
                .param("expires",Timestamp.from(body.usableUntil())).update(key,"id");
        long id = key.getKey().longValue();
        audit(actor.id(), "CAMPAIGN_CREATED", id, body.title().strip());
        return vouchers.campaign(id);
    }

    @PostMapping("/merchant/campaigns/{id}/stop")
    @Transactional
    Vouchers.Campaign stopMerchant(@PathVariable long id, @RequestBody @Valid Reason body,
                                   @RequestHeader(required = false) String authorization) {
        var actor = accounts.require(authorization, Accounts.Role.MERCHANT);
        accounts.requireShop(actor, vouchers.campaign(id).shopId());
        return stop(id, body.reason(), actor.id());
    }

    @PostMapping("/platform/campaigns/{id}/stop")
    @Transactional
    Vouchers.Campaign stopPlatform(@PathVariable long id, @RequestBody @Valid Reason body,
                                   @RequestHeader(required = false) String authorization) {
        var actor = accounts.require(authorization, Accounts.Role.PLATFORM);
        return stop(id, body.reason(), actor.id());
    }

    @PostMapping("/merchant/campaigns/{id}/stock")
    @Transactional
    Vouchers.Campaign restock(@PathVariable long id, @RequestBody @Valid Stock body,
                              @RequestHeader(required = false) String authorization) {
        var actor = accounts.require(authorization, Accounts.Role.MERCHANT);
        accounts.requireShop(actor, vouchers.campaign(id).shopId());
        int changed = jdbc.sql("""
                UPDATE tb_voucher SET stock=stock+:extra
                WHERE id=:id AND kind='FREE' AND status='ACTIVE' AND stock+:extra<=100000
                """).param("extra",body.additional()).param("id",id).update();
        if (changed != 1) throw ApiProblem.conflict("RESTOCK_NOT_AVAILABLE", "仅支持对有效的普通券补充库存");
        audit(actor.id(), "CAMPAIGN_RESTOCKED", id, Integer.toString(body.additional()));
        return vouchers.campaign(id);
    }

    private Vouchers.Campaign stop(long id, String reason, long actor) {
        int changed = jdbc.sql("""
                UPDATE tb_voucher SET status='STOPPED',stopped_at=CURRENT_TIMESTAMP(3) WHERE id=:id AND status='ACTIVE'
                """).param("id",id).update();
        if (changed == 1) audit(actor, "CAMPAIGN_STOPPED", id, reason.strip());
        return vouchers.campaign(id);
    }

    private void audit(long actor, String action, long resource, String detail) {
        jdbc.sql("INSERT INTO operation_audit(operator_id,action,resource_id,detail) VALUES (:actor,:action,:resource,:detail)")
                .param("actor",actor).param("action",action).param("resource",resource).param("detail",detail).update();
    }
}
