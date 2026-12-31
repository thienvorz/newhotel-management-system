package com.hotelreservation.scheduler;

import com.hotelreservation.domain.enums.ReservationStatus;
import com.hotelreservation.repository.ReservationRepository;
import com.hotelreservation.service.PaymentReconciliationService;
import com.hotelreservation.service.PaymentService;
import com.hotelreservation.service.ReservationService;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;

import java.time.Instant;
import java.util.List;

/**
 * Background jobs. Kept idempotent so overlapping runs (or multiple instances)
 * never double-process a reservation.
 */
@Slf4j
@Component
@RequiredArgsConstructor
public class ReservationScheduler {

    private final ReservationRepository reservationRepository;
    private final ReservationService reservationService;
    private final PaymentService paymentService;
    private final PaymentReconciliationService reconciliationService;

    /** Release PAYMENT_PENDING reservations whose payment window elapsed. */
    @Scheduled(initialDelayString = "${app.reservation.expiry-interval}", fixedDelayString = "${app.reservation.expiry-interval}")
    public void releaseExpiredReservations() {
        List<Long> expired = reservationRepository.findExpiredIds(Instant.now());
        // A customer who paid but whose webhook is missing should keep the room, so ask first.
        // If the gateway can't answer, rooms are released anyway and a late payment is refunded.
        reconciliationService.check(expired);
        for (Long id : expired) {
            try {
                if (reservationService.expire(id)) log.info("Released expired reservation {}", id);
            } catch (RuntimeException e) {
                log.error("Could not release expired reservation {}", id, e); // one failure must not block the rest
            }
        }
    }

    @Scheduled(initialDelayString = "${app.payment.reconcile-interval}", fixedDelayString = "${app.payment.reconcile-interval}")
    public void reconcilePayments() {
        reconciliationService.reconcileDuePayments();
    }

    @Scheduled(initialDelayString = "${app.payment.refund-interval}", fixedDelayString = "${app.payment.refund-interval}")
    public void sendPendingRefunds() {
        paymentService.processPendingRefunds();
    }

    /** Daily occupancy + revenue report (log stand-in for a real reporting sink). */
    @Scheduled(cron = "0 0 1 * * *")
    public void dailyReport() {
        long confirmed = reservationRepository.countByStatus(ReservationStatus.CONFIRMED);
        log.info("[daily-report] confirmed reservations today: {}", confirmed);
    }
}
