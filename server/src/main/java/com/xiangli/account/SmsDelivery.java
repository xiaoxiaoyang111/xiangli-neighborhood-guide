package com.xiangli.account;

import com.aliyun.dysmsapi20170525.Client;
import com.aliyun.dysmsapi20170525.models.SendSmsRequest;
import com.aliyun.teaopenapi.models.Config;
import com.aliyun.teautil.models.RuntimeOptions;
import com.xiangli.shared.ApiProblem;
import java.util.Map;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Component;
import tools.jackson.databind.ObjectMapper;

@Component
@ConditionalOnProperty(name = "xiangli.sms.mode", havingValue = "aliyun")
class SmsDelivery {
    private static final Logger LOG = LoggerFactory.getLogger(SmsDelivery.class);
    private final Client client;
    private final ObjectMapper json;
    private final String sign;
    private final String template;
    private final String codeField;

    SmsDelivery(ObjectMapper json, @Value("${xiangli.sms.access-key-id}") String key,
                @Value("${xiangli.sms.access-key-secret}") String secret, @Value("${xiangli.sms.sign}") String sign,
                @Value("${xiangli.sms.template}") String template, @Value("${xiangli.sms.code-field}") String codeField)
            throws Exception {
        if (key.isBlank() || secret.isBlank() || sign.isBlank() || template.isBlank()
                || !codeField.matches("[A-Za-z][A-Za-z0-9_]{0,39}")) {
            throw new IllegalArgumentException("Aliyun SMS requires access credentials, sign, template and code field");
        }
        this.json = json;
        this.sign = sign;
        this.template = template;
        this.codeField = codeField;
        client = new Client(new Config().setAccessKeyId(key).setAccessKeySecret(secret)
                .setEndpoint("dysmsapi.aliyuncs.com").setConnectTimeout(2000).setReadTimeout(3500));
    }

    void send(String phone, String code) {
        try {
            var response = client.sendSmsWithOptions(new SendSmsRequest().setPhoneNumbers(phone)
                    .setSignName(sign).setTemplateCode(template).setTemplateParam(json.writeValueAsString(Map.of(codeField, code))),
                    new RuntimeOptions().setAutoretry(false));
            var result = response.getBody();
            if (result != null && "OK".equals(result.getCode())) return;
            LOG.warn("SMS delivery provider rejected the request");
        } catch (Exception failure) {
            LOG.warn("SMS delivery failed ({})", failure.getClass().getSimpleName());
        }
        throw new ApiProblem(HttpStatus.SERVICE_UNAVAILABLE, "SMS_DELIVERY_FAILED", "验证码暂时无法发送，请稍后重试");
    }
}
