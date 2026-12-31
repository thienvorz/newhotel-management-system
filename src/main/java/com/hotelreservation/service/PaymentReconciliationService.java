package com.hotelreservation.service;

import com.hotelreservation.domain.Payment;
import com.hotelreservation.domain.enums.PaymentGateway;
import com.hotelreservation.domain.enums.PaymentStatus;
import com.hotelreservation.payment.PaymentGatewayFactory;
import com.hotelreservation.payment.PaymentLookup;
import com.hotelreservation.payment.PaymentWebhook.Outcome;
import com.hotelreservation.repository.PaymentRepository;
import io.micrometer.core.instrument.MeterRegistry;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;

import java.util.EnumMap;
import java.util.List;
import java.util.Map;

/**
 * Asks gateways about payments whose webhook never came (lost, or sent while we were down), so
 * no customer is charged without getting a room or a refund.
 *
 * Nothing here is transactional: gateway calls must not hold DB connections. Settling takes its
 * own short transaction and is safe to repeat, so racing with a webhook or another instance is harmless.
 */
@Slf4j
@Service
@RequiredArgsConstructor
public class PaymentReconciliationService {

    private static final int BATCH = 100;
    /** After this many failed calls in one batch, assume the gateway is down and stop asking it. */
    private static final int MAX_FAILURES = 3;

    /**
     * Claims due payments by pushing their next check into the future: 1, 2, 4... up to 60 minutes.
     * SKIP LOCKED gives each instance different rows, and if one dies mid-batch its rows come due again.
     */
    private static final String CLAIM_DUE = """
            UPDATE payments
            SET attempts = attempts + 1,
                next_check_at = (now() AT TIME ZONE 'utc') + least(power(2, least(attempts, 6)), 60) * interval '1 minute'
            WHERE id IN (SELECT id FROM payments
                         WHERE status = 'INITIATED' AND next_check_at <= (now() AT TIME ZONE 'utc')
                         ORDER BY next_check_at LIMIT ? FOR UPDATE SKIP LOCKED)
            RETURNING reservation_id""";

    private final JdbcTemplate jdbc;
    private final PaymentRepository paymentRepository;
    private final PaymentGatewayFactory gatewayFactory;
    private final PaymentSettlementService settlementService;
    private final MeterRegistry meters;

    public void reconcileDuePayments() {
        List<Long> due;
        do {
            due = jdbc.queryForList(CLAIM_DUE, Long.class, BATCH);
            check(due);
        } while (due.size() == BATCH);
    }

    /** Settles whichever of these the gateway has an outcome for. Never throws for a single bad payment. */
    public void check(List<Long> reservationIds) {
        Map<PaymentGateway, Integer> failures = new EnumMap<>(PaymentGateway.class);
        for (Payment payment : paymentRepository.findByReservationIdInAndStatus(reservationIds, PaymentStatus.INITIATED)) {
            PaymentGateway gateway = payment.getGateway();
            if (failures.getOrDefault(gateway, 0) >= MAX_FAILURES) continue;

            PaymentLookup found;
            try {
                found = gatewayFactory.resolve(gateway).lookUp(payment.getReservationId());
            } catch (RuntimeException e) {
                failures.merge(gateway, 1, Integer::sum);
                log.warn("{} could not report on reservation {}: {}", gateway, payment.getReservationId(), e.toString());
                continue;
            }
            try {
                apply(payment, found);
            } catch (RuntimeException e) {
                log.error("Could not reconcile reservation {}", payment.getReservationId(), e);
            }
        }
    }

    private void apply(Payment payment, PaymentLookup found) {
        Long reservationId = payment.getReservationId();
        switch (found.state()) {
            case PENDING -> { }
            case NOT_FOUND -> settlementService.closeIfNeverRequested(reservationId);
            case SUCCEEDED, FAILED -> {
                Outcome outcome = found.state() == PaymentLookup.State.SUCCEEDED ? Outcome.SUCCEEDED : Outcome.FAILED;
                if (settlementService.settle(reservationId, outcome, found.transactionRef(), found.amount())) {
                    // Should stay near zero: a rise means webhooks are not reaching us.
                    meters.counter("payments.reconciled", "gateway", payment.getGateway().name(), "outcome", outcome.name()).increment();
                    log.warn("Webhook for reservation {} never came; the gateway says {}", reservationId, outcome);
                }
            }
        }
    }
}
