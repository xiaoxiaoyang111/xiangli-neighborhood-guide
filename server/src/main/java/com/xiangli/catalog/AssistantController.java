package com.xiangli.catalog;

import com.xiangli.shared.PortfolioRead;
import com.xiangli.shared.ApiProblem;
import jakarta.validation.Valid;
import jakarta.validation.constraints.*;
import java.net.http.HttpClient;
import java.time.Duration;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.*;
import org.springframework.http.client.JdkClientHttpRequestFactory;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.client.RestClient;
import org.springframework.web.client.RestClientException;

@RestController
@RequestMapping("/api/assistant")
class AssistantController {
    record Preferences(@Size(max = 240) String question, @Positive Integer district, @Positive Integer category,
                       @Min(0) @Max(100000) Integer budget, @DecimalMin("-180") @DecimalMax("180") Double lng,
                       @DecimalMin("-85.05112878") @DecimalMax("85.05112878") Double lat, Boolean open, Boolean voucher) {}

    private final RestClient client;

    AssistantController(@Value("${XIANGLI_AGENT_URL:http://127.0.0.1:18083}") String address) {
        var requestFactory = new JdkClientHttpRequestFactory(HttpClient.newBuilder().version(HttpClient.Version.HTTP_1_1).connectTimeout(Duration.ofSeconds(1)).build());
        requestFactory.setReadTimeout(Duration.ofSeconds(8));
        client = RestClient.builder().requestFactory(requestFactory).baseUrl(address).build();
    }

    @PortfolioRead
    @PostMapping(value = "/recommend", produces = MediaType.APPLICATION_JSON_VALUE)
    ResponseEntity<String> recommend(@RequestBody @Valid Preferences preferences) {
        if ((preferences.lng() == null) != (preferences.lat() == null)) {
            throw new ApiProblem(HttpStatus.BAD_REQUEST, "INVALID_LOCATION", "请同时提供经度和纬度");
        }
        var normalized = new Preferences(preferences.question() == null ? "" : preferences.question(),
                preferences.district(), preferences.category(), preferences.budget(), preferences.lng(), preferences.lat(),
                !Boolean.FALSE.equals(preferences.open()), Boolean.TRUE.equals(preferences.voucher()));
        try {
            return ResponseEntity.ok().contentType(MediaType.APPLICATION_JSON)
                    .body(client.post().uri("/recommend").body(normalized).retrieve().body(String.class));
        } catch (RestClientException unavailable) {
            throw new ApiProblem(HttpStatus.SERVICE_UNAVAILABLE, "ASSISTANT_UNAVAILABLE", "找店助手暂不可用，可继续用街区筛选找店");
        }
    }
}
