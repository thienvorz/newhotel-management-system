package com.hotelreservation.scheduler;

import com.hotelreservation.image.ImageService;
import com.hotelreservation.repository.RefreshTokenRepository;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;

import java.time.Instant;

/** Deletes rows nothing will read again. Harmless if several instances run it at once. */
@Slf4j
@Component
@RequiredArgsConstructor
public class CleanupJob {

    private final RefreshTokenRepository refreshTokenRepository;
    private final JdbcTemplate jdbc;
    private final ImageService imageService;

    @Scheduled(cron = "0 0 3 * * *")
    public void deleteOldRecords() {
        int tokens = refreshTokenRepository.deleteExpired(Instant.now());
        // Gateways stop redelivering after a few days, and settling a payment twice changes nothing anyway.
        int webhooks = jdbc.update("DELETE FROM payment_webhook_events WHERE received_at < now() - interval '30 days'");
        log.info("Deleted {} expired refresh tokens and {} old webhook events", tokens, webhooks);
    }

    /** Often, because a photo someone removed should not stay reachable for long. */
    @Scheduled(cron = "0 30 * * * *")
    public void deleteUnusedPhotos() {
        int photos = imageService.deleteUnused();
        if (photos > 0) log.info("Deleted {} unused photos", photos);
    }
}
