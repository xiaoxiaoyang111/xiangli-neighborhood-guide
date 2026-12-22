package com.xiangli.events;

import com.xiangli.account.Accounts;
import jakarta.validation.Valid;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Size;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.springframework.http.HttpStatus;
import org.springframework.web.bind.annotation.*;

@RestController
@RequestMapping("/api")
class EventsController {
    record Replay(@NotBlank @Size(max = 300) String reason) {}
    private final Outbox outbox;
    private final Accounts accounts;

    EventsController(Outbox outbox, Accounts accounts) { this.outbox = outbox; this.accounts = accounts; }

    @GetMapping("/me/notifications")
    List<Outbox.Notification> notifications(@RequestHeader(required = false) String authorization) {
        return outbox.notifications(accounts.require(authorization, Accounts.Role.CONSUMER).id());
    }

    @GetMapping("/merchant/stats")
    Map<String, Long> stats(@RequestParam long shopId, @RequestHeader(required = false) String authorization) {
        accounts.requireShop(accounts.require(authorization, Accounts.Role.MERCHANT), shopId);
        return Map.of("redeemed", outbox.redeemed(shopId));
    }

    @GetMapping("/platform/events/summary")
    Outbox.Summary summary(@RequestHeader(required = false) String authorization) {
        accounts.require(authorization, Accounts.Role.PLATFORM);
        return outbox.summary();
    }

    @GetMapping("/platform/events")
    List<Outbox.AuditRow> events(@RequestHeader(required = false) String authorization) {
        accounts.require(authorization, Accounts.Role.PLATFORM);
        return outbox.attention();
    }

    @PostMapping("/platform/events/{id}/replay")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    void replay(@PathVariable UUID id, @RequestBody @Valid Replay request, @RequestHeader(required = false) String authorization) {
        outbox.replay(id.toString(), accounts.require(authorization, Accounts.Role.PLATFORM).id(), request.reason());
    }
}
