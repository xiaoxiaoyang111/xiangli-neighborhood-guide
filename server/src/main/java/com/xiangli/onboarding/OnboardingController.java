package com.xiangli.onboarding;

import com.xiangli.account.Accounts;
import com.xiangli.shared.ApiProblem;
import jakarta.servlet.http.HttpServletResponse;
import jakarta.validation.Valid;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Size;
import java.io.IOException;
import java.util.List;
import org.springframework.http.*;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.multipart.MultipartFile;

@RestController
@RequestMapping("/api")
class OnboardingController {
    record Review(@NotNull MerchantApplications.Decision decision, @NotBlank @Size(max = 400) String reason) {}

    private final Accounts accounts;
    private final MerchantApplications applications;

    OnboardingController(Accounts accounts, MerchantApplications applications) {
        this.accounts = accounts;
        this.applications = applications;
    }

    @ModelAttribute
    void privateResponses(HttpServletResponse response) {
        response.setHeader(HttpHeaders.CACHE_CONTROL, "no-store");
    }

    @PostMapping(value = "/me/merchant-applications", consumes = MediaType.MULTIPART_FORM_DATA_VALUE)
    @ResponseStatus(HttpStatus.CREATED)
    MerchantApplications.Application submit(@RequestPart @Valid MerchantApplications.Submission application,
                                            @RequestPart MultipartFile license,
                                            @RequestHeader(required = false) String authorization) throws IOException {
        return applications.submit(applicant(authorization), application, license.getBytes());
    }

    @GetMapping("/me/merchant-applications")
    List<MerchantApplications.Application> mine(@RequestParam(required = false) Long before,
                                                @RequestHeader(required = false) String authorization) {
        return applications.list(applicant(authorization), null, before);
    }

    @GetMapping("/me/merchant-applications/{id}")
    MerchantApplications.Application mineDetail(@PathVariable long id, @RequestHeader(required = false) String authorization) {
        return applications.find(id, applicant(authorization));
    }

    @PostMapping("/me/merchant-applications/{id}/withdraw")
    MerchantApplications.Application withdraw(@PathVariable long id, @RequestHeader(required = false) String authorization) {
        return applications.withdraw(id, applicant(authorization));
    }

    @GetMapping("/me/merchant-applications/{id}/license")
    ResponseEntity<byte[]> myLicense(@PathVariable long id, @RequestHeader(required = false) String authorization) {
        return evidence(applications.license(id, applicant(authorization)));
    }

    @GetMapping("/platform/merchant-applications")
    List<MerchantApplications.Application> queue(@RequestParam(required = false) MerchantApplications.Status status,
                                                 @RequestParam(required = false) Long before,
                                                 @RequestHeader(required = false) String authorization) {
        accounts.require(authorization, Accounts.Role.PLATFORM);
        return applications.list(null, status, before);
    }

    @GetMapping("/platform/merchant-applications/{id}/license")
    ResponseEntity<byte[]> platformLicense(@PathVariable long id, @RequestHeader(required = false) String authorization) {
        accounts.require(authorization, Accounts.Role.PLATFORM);
        return evidence(applications.license(id, null));
    }

    @PostMapping("/platform/merchant-applications/{id}/decision")
    MerchantApplications.Application decide(@PathVariable long id, @RequestBody @Valid Review review,
                                            @RequestHeader(required = false) String authorization) {
        long reviewer = accounts.require(authorization, Accounts.Role.PLATFORM).id();
        return applications.decide(id, reviewer, review.decision(), review.reason());
    }

    private long applicant(String authorization) {
        var viewer = accounts.require(authorization, null);
        if (viewer.role() == Accounts.Role.PLATFORM) {
            throw new ApiProblem(HttpStatus.FORBIDDEN, "APPLICANT_REQUIRED", "请使用普通账号提交入驻申请");
        }
        return viewer.id();
    }

    private static ResponseEntity<byte[]> evidence(MerchantApplications.Evidence file) {
        return ResponseEntity.ok().cacheControl(CacheControl.noStore())
                .header("X-Content-Type-Options", "nosniff")
                .header("Content-Security-Policy", "default-src 'none'; sandbox")
                .contentType(MediaType.parseMediaType(file.mediaType())).body(file.payload());
    }
}
