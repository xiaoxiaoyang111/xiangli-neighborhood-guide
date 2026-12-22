package com.xiangli.community;

import com.xiangli.shared.PortfolioRead;
import com.xiangli.account.Accounts;
import jakarta.validation.Valid;
import jakarta.validation.constraints.*;
import java.util.List;
import java.util.UUID;
import org.springframework.http.HttpStatus;
import org.springframework.web.bind.annotation.*;

@RestController
@RequestMapping("/api")
class CommunityController {
    record NoteInput(@Positive long shopId, @NotBlank @Size(max = 100) String title,
                     @NotBlank @Size(max = 2000) String content, @Size(max = 3) List<@NotNull UUID> imageIds) {}
    record CommentInput(@NotBlank @Size(max = 500) String content) {}
    record ReviewInput(@Min(1) @Max(5) int rating, @NotBlank @Size(max = 1000) String content) {}
    record ReportInput(@NotNull Community.Target targetType, @Positive long targetId,
                       @NotBlank @Size(max = 500) String reason) {}
    record DecisionInput(@NotNull Boolean remove, @NotBlank @Size(max = 500) String reason) {}

    private final Community community;
    private final Accounts accounts;

    CommunityController(Community community, Accounts accounts) {
        this.community = community;
        this.accounts = accounts;
    }

    @PortfolioRead
    @GetMapping("/blogs")
    List<Community.Blog> feed(@RequestParam(defaultValue = "all") String mode, @RequestParam(required = false) Long shop,
                              @RequestParam(required = false) Long before, @RequestHeader(required = false) String authorization) {
        long user = mode.equals("all") ? optional(authorization) : consumer(authorization);
        return community.feed(user, mode, shop, before);
    }

    @PostMapping("/blogs")
    @ResponseStatus(HttpStatus.CREATED)
    Community.Blog publish(@RequestBody @Valid NoteInput body, @RequestHeader(required = false) String authorization) {
        return community.publish(consumer(authorization), body.shopId(), body.title(), body.content(), body.imageIds());
    }

    @PortfolioRead
    @GetMapping("/blogs/{id}")
    Community.Blog blog(@PathVariable long id, @RequestHeader(required = false) String authorization) {
        return community.blog(id, optional(authorization));
    }

    @PutMapping("/blogs/{id}/like")
    Community.Blog like(@PathVariable long id, @RequestParam boolean enabled, @RequestHeader(required = false) String authorization) {
        return community.like(consumer(authorization), id, enabled);
    }

    @PortfolioRead
    @GetMapping("/blogs/{id}/comments")
    List<Community.Comment> comments(@PathVariable long id, @RequestParam(required = false) Long before) {
        return community.comments(id, before);
    }

    @PostMapping("/blogs/{id}/comments")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    void comment(@PathVariable long id, @RequestBody @Valid CommentInput body, @RequestHeader(required = false) String authorization) {
        community.comment(consumer(authorization), id, body.content());
    }

    @PutMapping("/follows/{author}")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    void follow(@PathVariable long author, @RequestParam boolean enabled, @RequestHeader(required = false) String authorization) {
        community.follow(consumer(authorization), author, enabled);
    }

    @GetMapping("/me/following")
    List<Community.Author> following(@RequestHeader(required = false) String authorization) {
        return community.following(consumer(authorization));
    }

    @GetMapping("/follows/{author}/common")
    List<Community.Author> common(@PathVariable long author, @RequestHeader(required = false) String authorization) {
        return community.commonFollows(consumer(authorization), author);
    }

    @PortfolioRead
    @GetMapping("/shops/{id}/reviews")
    List<Community.Review> reviews(@PathVariable long id, @RequestParam(required = false) @Min(1) @Max(5) Integer rating,
                                   @RequestParam(required = false) Long before) {
        return community.reviews(id, rating, before);
    }

    @PortfolioRead
    @GetMapping("/shops/{id}/ratings")
    List<Community.Rating> ratings(@PathVariable long id) {
        return community.ratings(id);
    }

    @PostMapping("/shops/{id}/reviews")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    void review(@PathVariable long id, @RequestBody @Valid ReviewInput body, @RequestHeader(required = false) String authorization) {
        community.review(consumer(authorization), id, body.rating(), body.content());
    }

    @DeleteMapping("/me/content/{type}/{id}")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    void removeOwn(@PathVariable Community.Target type, @PathVariable long id, @RequestHeader(required = false) String authorization) {
        community.hideOwn(consumer(authorization), type, id);
    }

    @PostMapping("/reports")
    @ResponseStatus(HttpStatus.CREATED)
    Community.Report report(@RequestBody @Valid ReportInput body, @RequestHeader(required = false) String authorization) {
        return community.report(consumer(authorization), body.targetType(), body.targetId(), body.reason());
    }

    @GetMapping("/me/reports")
    List<Community.Report> myReports(@RequestParam(required = false) Long before, @RequestHeader(required = false) String authorization) {
        return community.reports(consumer(authorization), null, before);
    }

    @GetMapping("/platform/reports")
    List<Community.Report> reports(@RequestParam(required = false) String status, @RequestParam(required = false) Long before,
                                   @RequestHeader(required = false) String authorization) {
        accounts.require(authorization, Accounts.Role.PLATFORM);
        return community.reports(null, status, before);
    }

    @PostMapping("/platform/reports/{id}/resolve")
    Community.Report resolve(@PathVariable long id, @RequestBody @Valid DecisionInput body,
                             @RequestHeader(required = false) String authorization) {
        return community.resolve(id, accounts.require(authorization, Accounts.Role.PLATFORM).id(), body.remove(), body.reason());
    }

    @GetMapping("/me/sign")
    Community.Sign signStatus(@RequestHeader(required = false) String authorization) {
        return community.sign(consumer(authorization), false);
    }

    @PostMapping("/me/sign")
    Community.Sign sign(@RequestHeader(required = false) String authorization) {
        return community.sign(consumer(authorization), true);
    }

    private long consumer(String authorization) {
        return accounts.require(authorization, Accounts.Role.CONSUMER).id();
    }

    private long optional(String authorization) {
        return authorization == null ? 0 : accounts.require(authorization, null).id();
    }
}
