package com.hotelreservation.service;

import com.hotelreservation.payment.PaymentWebhook;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/** Gateways deliver webhooks at least once; this lets each one through only once. */
@Slf4j
@Service
@RequiredArgsConstructor
public class PaymentWebhookService {

    private final JdbcTemplate jdbc;
    private final PaymentSettlementService settlementService;

    @Transactional
    public void handle(PaymentWebhook webhook) {
        // Same transaction as the settlement: if it rolls back, the redelivery is processed again.
        // A concurrent duplicate waits here until the first one commits, then inserts nothing.
        int inserted = jdbc.update(
                "INSERT INTO payment_webhook_events (event_id) VALUES (?) ON CONFLICT DO NOTHING", webhook.eventId());
        if (inserted == 0) {
            log.info("Ignoring repeated webhook {}", webhook.eventId());
            return;
        }
        settlementService.settle(webhook.reservationId(), webhook.outcome(), webhook.transactionRef(), webhook.amount());
    }
}
