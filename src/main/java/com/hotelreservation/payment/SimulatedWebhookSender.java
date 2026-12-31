package com.hotelreservation.payment;

import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.databind.ObjectMapper;
import lombok.extern.slf4j.Slf4j;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Component;

import java.io.IOException;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.time.Duration;
import java.time.Instant;
import java.util.concurrent.ThreadLocalRandom;

/**
 * The provider's side of a simulated payment: posts the signed outcome to our webhook over
 * real HTTP, and redelivers until it gets a 2xx, as real gateways do. A share of webhooks can
 * be lost on purpose to exercise reconciliation.
 */
@Slf4j
@Component
public class SimulatedWebhookSender {

    private static final int MAX_DELIVERIES = 5;

    private final ObjectMapper objectMapper;
    private final WebhookSignature signature;
    private final URI webhookUrl;
    private final int lossPercent;
    private final HttpClient http = HttpClient.newBuilder()
            .version(HttpClient.Version.HTTP_1_1).connectTimeout(Duration.ofSeconds(5)).build();

    public SimulatedWebhookSender(ObjectMapper objectMapper, WebhookSignature signature,
                                  @Value("${app.payment.webhook-url}") URI webhookUrl,
                                  @Value("${app.payment.simulated-webhook-loss-percent}") int lossPercent) {
        this.objectMapper = objectMapper;
        this.signature = signature;
        this.webhookUrl = webhookUrl;
        this.lossPercent = lossPercent;
    }

    public void sendAfter(Duration delay, PaymentWebhook webhook) {
        if (ThreadLocalRandom.current().nextInt(100) < lossPercent) {
            log.warn("Simulating a lost webhook for reservation {}", webhook.reservationId());
            return;
        }
        Thread.startVirtualThread(() -> {
            try {
                Thread.sleep(delay);
                deliver(webhook);
            } catch (InterruptedException e) {
                Thread.currentThread().interrupt();
            } catch (JsonProcessingException e) {
                throw new IllegalStateException(e);
            }
        });
    }

    private void deliver(PaymentWebhook webhook) throws InterruptedException, JsonProcessingException {
        byte[] body = objectMapper.writeValueAsBytes(webhook);
        for (int delivery = 1; delivery <= MAX_DELIVERIES; delivery++) {
            String problem;
            try {
                HttpResponse<Void> response = http.send(HttpRequest.newBuilder(webhookUrl)
                        .timeout(Duration.ofSeconds(30))
                        .header("Content-Type", "application/json")
                        .header(WebhookSignature.HEADER, signature.sign(body, Instant.now()))
                        .POST(HttpRequest.BodyPublishers.ofByteArray(body)).build(),
                        HttpResponse.BodyHandlers.discarding());
                if (response.statusCode() / 100 == 2) return;
                problem = "HTTP " + response.statusCode();
            } catch (IOException e) {
                problem = e.toString();
            }
            log.warn("Webhook {} delivery {}/{} failed: {}", webhook.eventId(), delivery, MAX_DELIVERIES, problem);
            Thread.sleep(Duration.ofSeconds(1L << (delivery - 1)));
        }
    }
}
