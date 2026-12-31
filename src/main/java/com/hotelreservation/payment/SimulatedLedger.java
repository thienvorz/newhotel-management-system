package com.hotelreservation.payment;

import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.databind.ObjectMapper;
import lombok.RequiredArgsConstructor;
import org.springframework.data.redis.core.StringRedisTemplate;
import org.springframework.stereotype.Component;

import java.time.Duration;
import java.time.Instant;
import java.util.Optional;

/**
 * The simulated providers' own database. It lives in Redis rather than in memory because a
 * real provider remembers payments when our app crashes, and answers every instance alike.
 */
@Component
@RequiredArgsConstructor
public class SimulatedLedger {

    private static final Duration KEEP = Duration.ofDays(7);

    private final StringRedisTemplate redis;
    private final ObjectMapper objectMapper;

    public record Entry(PaymentWebhook result, Instant settlesAt) {}

    /** Records the payment unless this reservation already has one; returns the one that counts. */
    public Entry recordOnce(Entry entry) {
        Long reservationId = entry.result().reservationId();
        boolean added = Boolean.TRUE.equals(redis.opsForValue().setIfAbsent(key(reservationId), write(entry), KEEP));
        return added ? entry : find(reservationId).orElse(entry);
    }

    public Optional<Entry> find(Long reservationId) {
        return Optional.ofNullable(redis.opsForValue().get(key(reservationId))).map(this::read);
    }

    public static String key(Long reservationId) {
        return "simulated-gateway:payment:" + reservationId;
    }

    private String write(Entry entry) {
        try {
            return objectMapper.writeValueAsString(entry);
        } catch (JsonProcessingException e) {
            throw new IllegalStateException(e);
        }
    }

    private Entry read(String json) {
        try {
            return objectMapper.readValue(json, Entry.class);
        } catch (JsonProcessingException e) {
            throw new IllegalStateException(e);
        }
    }
}
