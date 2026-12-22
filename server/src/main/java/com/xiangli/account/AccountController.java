package com.xiangli.account;

import com.xiangli.shared.PortfolioRead;
import jakarta.servlet.http.HttpServletResponse;
import jakarta.validation.Valid;
import jakarta.validation.constraints.Pattern;
import jakarta.validation.constraints.NotBlank;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpStatus;
import org.springframework.web.bind.annotation.*;

@RestController
@RequestMapping("/api/auth")
class AccountController {
    record DemoLogin(@NotBlank @Pattern(regexp = "[a-z][a-z0-9-]{2,31}") String account,
                     @NotBlank @Pattern(regexp = "[0-9]{6}") String code) {}

    record SmsRequest(@NotBlank @Pattern(regexp = "1[3-9][0-9]{9}") String phone) {}
    record SmsLogin(@NotBlank @Pattern(regexp = "1[3-9][0-9]{9}") String phone,
                    @NotBlank @Pattern(regexp = "[0-9]{6}") String code) {}
    record LoginOptions(boolean demo, boolean sms, boolean portfolio) {}

    private final Accounts accounts;
    private final PhoneLogin phoneLogin;

    private final boolean portfolio;

    AccountController(Accounts accounts, PhoneLogin phoneLogin,
                      @Value("${xiangli.portfolio.enabled}") boolean portfolio) {
        this.accounts = accounts;
        this.phoneLogin = phoneLogin;
        this.portfolio = portfolio;
    }

    @ModelAttribute
    void noStore(HttpServletResponse response) {
        response.setHeader(HttpHeaders.CACHE_CONTROL, "no-store");
    }

    @PortfolioRead
    @GetMapping("/options")
    LoginOptions options() {
        return new LoginOptions(!portfolio && accounts.demoAvailable(), !portfolio && phoneLogin.available(), portfolio);
    }

    @PostMapping("/sms/send")
    PhoneLogin.SendResult send(@RequestBody @Valid SmsRequest request) {
        return phoneLogin.send(request.phone());
    }

    @PostMapping("/sms/login")
    Accounts.Login smsLogin(@RequestBody @Valid SmsLogin request) {
        return phoneLogin.login(request.phone(), request.code());
    }

    @PostMapping("/demo-login")
    Accounts.Login login(@RequestBody @Valid DemoLogin body) {
        return accounts.login(body.account(), body.code());
    }

    @GetMapping("/me")
    Accounts.Viewer me(@RequestHeader(value = HttpHeaders.AUTHORIZATION, required = false) String auth) {
        return accounts.require(auth, null);
    }

    @PostMapping("/logout")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    void logout(@RequestHeader(value = HttpHeaders.AUTHORIZATION, required = false) String auth) {
        accounts.logout(auth);
    }
}
