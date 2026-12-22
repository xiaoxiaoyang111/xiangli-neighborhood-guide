package com.xiangli.voucher;

import com.xiangli.shared.PortfolioRead;
import com.xiangli.account.Accounts;
import com.xiangli.catalog.Catalog;
import jakarta.validation.Valid;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Pattern;
import java.util.List;
import java.util.UUID;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpStatus;
import org.springframework.web.bind.annotation.*;

@RestController
@RequestMapping("/api")
class VoucherController {
    record RedemptionInput(long shopId, @NotBlank @Pattern(regexp = "[0-9]{12}") String code) {}

    private final Accounts accounts;
    private final Catalog catalog;
    private final Vouchers vouchers;
    private final FlashOrders flash;

    VoucherController(Accounts accounts, Catalog catalog, Vouchers vouchers, FlashOrders flash) {
        this.accounts = accounts;
        this.catalog = catalog;
        this.vouchers = vouchers;
        this.flash = flash;
    }

    @PortfolioRead
    @GetMapping("/shops/{id}/vouchers")
    List<Vouchers.Offer> offers(@PathVariable long id) {
        catalog.shop(id);
        return vouchers.offers(id);
    }

    @PostMapping("/vouchers/{id}/claim")
    Vouchers.Held claim(@PathVariable long id, @RequestHeader(value = HttpHeaders.AUTHORIZATION, required = false) String auth) {
        long user = consumer(auth);
        catalog.shop(vouchers.campaign(id).shopId());
        return vouchers.claim(id, user);
    }

    @PostMapping("/voucher-order/seckill/{id}")
    @ResponseStatus(HttpStatus.ACCEPTED)
    FlashOrders.State seckill(@PathVariable long id, @RequestHeader(value = HttpHeaders.AUTHORIZATION, required = false) String auth) {
        long user = consumer(auth);
        catalog.shop(vouchers.campaign(id).shopId());
        return flash.accept(id, user);
    }

    @GetMapping("/voucher-orders/{id}")
    FlashOrders.State status(@PathVariable UUID id, @RequestHeader(value = HttpHeaders.AUTHORIZATION, required = false) String auth) {
        return flash.status(id.toString(), consumer(auth));
    }

    @GetMapping("/voucher-orders")
    List<Vouchers.Order> orders(@RequestHeader(value = HttpHeaders.AUTHORIZATION, required = false) String auth) {
        return vouchers.orders(consumer(auth));
    }

    @PostMapping("/voucher-orders/{id}/demo-payment")
    Vouchers.Order pay(@PathVariable UUID id, @RequestHeader(value = HttpHeaders.AUTHORIZATION, required = false) String auth) {
        return vouchers.pay(id.toString(), consumer(auth));
    }

    @PostMapping("/voucher-orders/{id}/cancel")
    Vouchers.Order cancel(@PathVariable UUID id, @RequestHeader(value = HttpHeaders.AUTHORIZATION, required = false) String auth) {
        return vouchers.cancel(id.toString(), consumer(auth));
    }

    @PostMapping("/voucher-orders/{id}/demo-refund")
    Vouchers.Order refund(@PathVariable UUID id, @RequestHeader(value = HttpHeaders.AUTHORIZATION, required = false) String auth) {
        return vouchers.refund(id.toString(), consumer(auth));
    }

    @GetMapping("/me/vouchers")
    List<Vouchers.Held> wallet(@RequestHeader(value = HttpHeaders.AUTHORIZATION, required = false) String auth) {
        return vouchers.wallet(consumer(auth));
    }

    @GetMapping("/me/vouchers/{id}")
    Vouchers.Held held(@PathVariable UUID id, @RequestHeader(value = HttpHeaders.AUTHORIZATION, required = false) String auth) {
        return vouchers.held(id.toString(), consumer(auth));
    }

    @PostMapping("/me/vouchers/{id}/pin")
    Vouchers.Pin pin(@PathVariable UUID id, @RequestHeader(value = HttpHeaders.AUTHORIZATION, required = false) String auth) {
        return vouchers.pin(id.toString(), consumer(auth));
    }

    @PostMapping("/merchant/redemptions/check")
    Vouchers.Held check(@RequestBody @Valid RedemptionInput body,
                        @RequestHeader(value = HttpHeaders.AUTHORIZATION, required = false) String auth) {
        return vouchers.redeem(merchant(auth), body.shopId(), body.code(), false);
    }

    @PostMapping("/merchant/redemptions")
    Vouchers.Held redeem(@RequestBody @Valid RedemptionInput body,
                         @RequestHeader(value = HttpHeaders.AUTHORIZATION, required = false) String auth) {
        return vouchers.redeem(merchant(auth), body.shopId(), body.code(), true);
    }

    @GetMapping("/merchant/redemptions")
    List<Vouchers.Held> history(@RequestParam long shopId,
                                @RequestHeader(value = HttpHeaders.AUTHORIZATION, required = false) String auth) {
        return vouchers.redemptionHistory(merchant(auth), shopId);
    }

    @GetMapping("/merchant/orders")
    List<Vouchers.Order> merchantOrders(@RequestParam long shopId,
                                        @RequestHeader(value = HttpHeaders.AUTHORIZATION, required = false) String auth) {
        return vouchers.merchantOrders(merchant(auth), shopId);
    }

    private long consumer(String auth) { return accounts.require(auth, Accounts.Role.CONSUMER).id(); }
    private Accounts.Viewer merchant(String auth) { return accounts.require(auth, Accounts.Role.MERCHANT); }
}
