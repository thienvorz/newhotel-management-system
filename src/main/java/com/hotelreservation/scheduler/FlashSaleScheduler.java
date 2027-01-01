package com.hotelreservation.scheduler;

import com.hotelreservation.flashsale.FlashSaleService;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.dao.DataAccessException;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;

import java.time.Duration;
import java.time.Instant;

/** Runs on every instance, so a sale goes on when one of them dies. */
@Slf4j
@Component
@RequiredArgsConstructor
public class FlashSaleScheduler {

    /** Lets purchases that began in the last moment finish first. */
    private static final Duration RELEASE_DELAY = Duration.ofSeconds(10);

    private final FlashSaleService flashSaleService;
    private boolean failing;

    @Scheduled(initialDelayString = "${app.flash-sale.admit-interval}", fixedDelayString = "${app.flash-sale.admit-interval}")
    public void admitNext() {
        try {
            flashSaleService.admitNext();
            failing = false;
        } catch (DataAccessException e) {
            if (!failing) log.warn("Nobody is let in to flash sales until this works again: {}", e.toString()); // not twice a second
            failing = true;
        }
    }

    @Scheduled(initialDelayString = "${app.flash-sale.release-interval}", fixedDelayString = "${app.flash-sale.release-interval}")
    public void releaseUnsold() {
        int nights = flashSaleService.releaseUnsold(Instant.now().minus(RELEASE_DELAY));
        if (nights > 0) log.info("Put {} unsold flash sale nights back on ordinary sale", nights);
    }
}
