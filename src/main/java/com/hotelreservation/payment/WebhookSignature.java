package com.hotelreservation.payment;

import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Component;

import javax.crypto.Mac;
import javax.crypto.spec.SecretKeySpec;
import java.nio.charset.StandardCharsets;
import java.security.GeneralSecurityException;
import java.security.MessageDigest;
import java.time.Duration;
import java.time.Instant;
import java.util.HexFormat;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * Proves a webhook came from the gateway: "t=&lt;epoch seconds&gt;,v1=&lt;HMAC-SHA256 of 't.body'&gt;",
 * the scheme Stripe uses. Signing the time stops a captured request from being replayed later.
 */
@Component
public class WebhookSignature {

    public static final String HEADER = "X-Webhook-Signature";
    private static final Duration TOLERANCE = Duration.ofMinutes(5);
    private static final Pattern FORMAT = Pattern.compile("t=(\\d{1,12}),v1=([0-9a-f]{64})");

    private final SecretKeySpec key;

    public WebhookSignature(@Value("${app.payment.webhook-secret}") String secret) {
        if (secret.length() < 32) { // JwtService's key has the same minimum, enforced by its library
            throw new IllegalArgumentException("PAYMENT_WEBHOOK_SECRET must be at least 32 characters");
        }
        this.key = new SecretKeySpec(secret.getBytes(StandardCharsets.UTF_8), "HmacSHA256");
    }

    public String sign(byte[] body, Instant at) {
        long seconds = at.getEpochSecond();
        return "t=" + seconds + ",v1=" + HexFormat.of().formatHex(hmac(seconds, body));
    }

    public boolean isValid(String header, byte[] body) {
        Matcher m = FORMAT.matcher(header == null ? "" : header);
        if (!m.matches()) return false;
        long seconds = Long.parseLong(m.group(1));
        boolean fresh = Math.abs(Instant.now().getEpochSecond() - seconds) <= TOLERANCE.toSeconds();
        // MessageDigest.isEqual is constant-time, so timing doesn't reveal a partial match.
        return fresh && MessageDigest.isEqual(HexFormat.of().parseHex(m.group(2)), hmac(seconds, body));
    }

    private byte[] hmac(long seconds, byte[] body) {
        try {
            Mac mac = Mac.getInstance("HmacSHA256");
            mac.init(key);
            mac.update((seconds + ".").getBytes(StandardCharsets.UTF_8));
            return mac.doFinal(body);
        } catch (GeneralSecurityException e) {
            throw new IllegalStateException("HMAC-SHA256 unavailable", e);
        }
    }
}
