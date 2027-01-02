package com.hotelreservation.service;

import com.hotelreservation.config.KafkaTopicsConfig;
import com.hotelreservation.domain.Reservation;
import com.hotelreservation.domain.Room;
import com.hotelreservation.domain.RoomInventory;
import com.hotelreservation.domain.enums.PaymentGateway;
import com.hotelreservation.domain.enums.ReservationStatus;
import com.hotelreservation.domain.enums.RoomStatus;
import com.hotelreservation.dto.reservation.ReservationRequest;
import com.hotelreservation.dto.reservation.ReservationResponse;
import com.hotelreservation.event.EventPublisher;
import com.hotelreservation.event.InventoryEvent;
import com.hotelreservation.event.ReservationEvent;
import com.hotelreservation.exception.BusinessException;
import com.hotelreservation.exception.ResourceNotFoundException;
import com.hotelreservation.exception.RoomUnavailableException;
import com.hotelreservation.lock.DistributedLockService;
import com.hotelreservation.loyalty.LoyaltyService;
import com.hotelreservation.loyalty.Points;
import com.hotelreservation.mapper.ReservationMapper;
import com.hotelreservation.payment.PaymentInitiator;
import com.hotelreservation.payment.PaymentRequest;
import com.hotelreservation.repository.FlashSaleRepository;
import com.hotelreservation.repository.ReservationRepository;
import com.hotelreservation.repository.RoomInventoryRepository;
import com.hotelreservation.repository.RoomRepository;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.dao.DataAccessException;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Propagation;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.transaction.support.TransactionTemplate;

import java.math.BigDecimal;
import java.sql.SQLException;
import java.time.Duration;
import java.time.Instant;
import java.time.LocalDate;
import java.time.temporal.ChronoUnit;
import java.util.ArrayList;
import java.util.List;
import java.util.Optional;

/**
 * ==========================================================================
 *  HIGH-CONCURRENCY RESERVATION ENGINE
 * ==========================================================================
 * Defense-in-depth against double booking, using FOUR layered strategies. Each
 * layer catches races the previous one can miss:
 *
 *  1) REDIS DISTRIBUTED LOCK (cluster-wide, coarse):
 *     Serializes booking attempts for a given room ACROSS all app instances,
 *     before we touch the DB. Sheds contention early and keeps DB txns short.
 *
 *  2) PESSIMISTIC DB LOCK (SELECT ... FOR UPDATE, per-date inventory rows):
 *     Even with the Redis lock, a lock could expire mid-flight (TTL) or Redis
 *     could blip. Row locks give hard serialization at the source of truth for
 *     the exact (room, date) rows this booking needs.
 *
 *  3) OPTIMISTIC LOCK (@Version on inventory + reservation) + RETRY:
 *     For lower-contention updates we avoid holding row locks and instead let
 *     Hibernate detect a version clash, then retry a bounded number of times.
 *
 *  4) UNIQUE CONSTRAINT (room_id, stay_date) at the DB:
 *     The final backstop. If everything else somehow interleaves, the DB
 *     refuses the second insert/booked-flip. Correctness never depends on
 *     application timing alone.
 *
 *  If Redis is down, booking continues on layers 2-4.
 *
 *  Transaction runs at READ_COMMITTED (Postgres default). We deliberately do
 *  NOT rely on SERIALIZABLE for the whole flow: it would throttle throughput.
 *  Instead we scope strong locking to just the contended rows.
 */
@Slf4j
@Service
@RequiredArgsConstructor
public class ReservationService {

    private final ReservationRepository reservationRepository;
    private final RoomRepository roomRepository;
    private final RoomInventoryRepository inventoryRepository;
    private final FlashSaleRepository flashSaleRepository;
    private final PaymentService paymentService;
    private final PaymentInitiator paymentInitiator;
    private final LoyaltyService loyaltyService;
    private final DistributedLockService lockService;
    private final EventPublisher eventPublisher;
    private final ReservationMapper reservationMapper;
    /**
     * book() calls its transactional step on `this`, which bypasses the Spring proxy
     * and silently ignores @Transactional, so that step opens its transaction explicitly.
     */
    private final TransactionTemplate transactionTemplate;

    @Value("${app.reservation.lock-ttl-seconds}")
    private long lockTtlSeconds;
    @Value("${app.reservation.payment-window-minutes}")
    private long paymentWindowMinutes;
    @Value("${app.reservation.max-retry}")
    private int maxRetry;

    /**
     * Holds the room and returns PAYMENT_PENDING; PaymentWebhookService confirms or cancels it
     * when the gateway reports back. Layer 1 (Redis) wraps the transactional core; layers 2-4
     * live inside it. No lock or DB connection is held while the gateway works.
     */
    public ReservationResponse book(ReservationRequest req, Long customerId, String idempotencyKey) {
        SearchService.validateStay(req.checkIn(), req.checkOut());
        validateKey(idempotencyKey);
        Optional<ReservationResponse> earlier = findEarlierAttempt(req, customerId, idempotencyKey);
        if (earlier.isPresent()) return earlier.get();

        Reservation reservation;
        try {
            reservation = holdRoom(req, customerId, idempotencyKey);
        } catch (RoomUnavailableException e) {
            // The room may be taken by this very request, sent twice at the same moment.
            return findEarlierAttempt(req, customerId, idempotencyKey).orElseThrow(() -> e);
        }
        paymentInitiator.start(req.gateway(), new PaymentRequest(reservation.getId(), reservation.getAmountDue()));
        return reservationMapper.toResponse(reservation);
    }

    private Reservation holdRoom(ReservationRequest req, Long customerId, String idempotencyKey) {
        String lockKey = DistributedLockService.roomLockKey(req.roomId());
        String token = null;
        try {
            token = lockService.tryLock(lockKey, Duration.ofSeconds(lockTtlSeconds));
            if (token == null) {
                throw new RoomUnavailableException("Room is being booked by another request, please retry");
            }
        } catch (DataAccessException e) {
            // Layers 2-4 prevent double booking on their own; this lock only spares the database work.
            log.warn("Redis is unavailable, booking room {} without its lock: {}", req.roomId(), e.toString());
        }
        try {
            return executeBookingWithRetry(req, customerId, idempotencyKey);
        } catch (DataIntegrityViolationException e) {
            if (!isUniqueViolation(e)) throw e;
            throw new RoomUnavailableException("Room is being booked by another request, please retry");
        } finally {
            unlock(lockKey, token);
        }
    }

    /** The booking is already committed, so a failure here must not be reported as a failed booking. */
    private void unlock(String lockKey, String token) {
        try {
            lockService.unlock(lockKey, token);
        } catch (DataAccessException e) {
            log.warn("Could not release {}, it will expire: {}", lockKey, e.toString());
        }
    }

    private Optional<ReservationResponse> findEarlierAttempt(ReservationRequest req, Long customerId, String key) {
        if (key == null) return Optional.empty();
        Optional<Reservation> earlier = reservationRepository.findByCustomerIdAndIdempotencyKey(customerId, key);
        earlier.ifPresent(r -> {
            boolean sameBooking = r.getRoomId().equals(req.roomId()) && r.getCheckIn().equals(req.checkIn())
                    && r.getCheckOut().equals(req.checkOut()) && r.getGuests() == req.guests()
                    && r.getPointsUsed() == req.points();
            if (!sameBooking) {
                throw new BusinessException("Idempotency-Key was already used for a different booking", HttpStatus.UNPROCESSABLE_ENTITY);
            }
        });
        return earlier.map(reservationMapper::toResponse);
    }

    private void validateKey(String key) {
        if (key != null && (key.isBlank() || key.length() > 64)) {
            throw new BusinessException("Idempotency-Key must be 1 to 64 characters", HttpStatus.BAD_REQUEST);
        }
    }

    private boolean isUniqueViolation(DataIntegrityViolationException e) {
        return e.getMostSpecificCause() instanceof SQLException sql && "23505".equals(sql.getSQLState());
    }

    /** Optimistic-retry wrapper around the pessimistic-locked transactional core. */
    private Reservation executeBookingWithRetry(ReservationRequest req, Long customerId, String idempotencyKey) {
        int attempt = 0;
        while (true) {
            try {
                return transactionTemplate.execute(tx -> reserveInventory(req, customerId, idempotencyKey));
            } catch (org.springframework.orm.ObjectOptimisticLockingFailureException e) {
                if (++attempt >= maxRetry) {
                    throw new RoomUnavailableException("Could not secure room after " + maxRetry + " attempts");
                }
                log.warn("Optimistic lock clash on room {}, retry {}/{}", req.roomId(), attempt, maxRetry);
            }
        }
    }

    /**
     * Transactional core. Pessimistically locks the target inventory rows,
     * verifies none are booked, flips them, and creates the reservation in
     * PAYMENT_PENDING with an expiry the scheduler will reclaim if unpaid.
     * Must run inside a transaction (see book()).
     */
    private Reservation reserveInventory(ReservationRequest req, Long customerId, String idempotencyKey) {
        Room room = roomRepository.findWithHotelById(req.roomId())
                .orElseThrow(() -> new ResourceNotFoundException("Room not found: " + req.roomId()));
        requireBookable(room, req.guests());

        List<LocalDate> stayDates = datesBetween(req.checkIn(), req.checkOut());

        // Layer 2: pessimistic row locks over exactly the dates we need.
        List<RoomInventory> locked = inventoryRepository.lockForDates(req.roomId(), stayDates);

        // Ensure an inventory row exists for every requested date (lazy creation).
        List<RoomInventory> rows = ensureInventoryRows(req.roomId(), stayDates, locked);

        boolean anyBooked = rows.stream().anyMatch(RoomInventory::isBooked);
        if (anyBooked) {
            throw new RoomUnavailableException("Room already booked for one or more selected dates");
        }

        BigDecimal total = room.getPrice().multiply(BigDecimal.valueOf(stayDates.size()));
        if (req.expectedTotal() != null && req.expectedTotal().compareTo(total) != 0) {
            throw new BusinessException("The price has changed, the stay now costs " + total, HttpStatus.CONFLICT);
        }
        long maxPoints = Points.maxFor(total);
        if (req.points() > maxPoints) {
            throw new BusinessException("At most " + maxPoints + " points can be used for this stay", HttpStatus.UNPROCESSABLE_ENTITY);
        }
        return assign(rows, Reservation.builder()
                .customerId(customerId)
                .hotelId(room.getHotel().getId())
                .roomId(room.getId())
                .checkIn(req.checkIn())
                .checkOut(req.checkOut())
                .guests(req.guests())
                .totalAmount(total)
                .pointsUsed(req.points())
                .status(ReservationStatus.PAYMENT_PENDING)
                .idempotencyKey(idempotencyKey)
                .expiresAt(Instant.now().plus(paymentWindowMinutes, ChronoUnit.MINUTES))
                .build(), req.gateway());
    }

    /**
     * Saves an unpaid reservation, gives it the nights in {@code rows}, which the caller has locked and
     * found free, and takes the points it is partly paid with.
     */
    @Transactional(propagation = Propagation.MANDATORY)
    public Reservation assign(List<RoomInventory> rows, Reservation draft, PaymentGateway gateway) {
        Reservation reservation = reservationRepository.save(draft);

        // Layer 3/4: flipping booked=true bumps @Version; unique (room,date) is the backstop.
        rows.forEach(r -> { r.setBooked(true); r.setReservationId(reservation.getId()); });
        inventoryRepository.saveAll(rows);
        paymentService.createPending(reservation, gateway);
        loyaltyService.spend(reservation);

        eventPublisher.publish(KafkaTopicsConfig.RESERVATION_CREATED, reservation.getId().toString(),
                toEvent(reservation));
        eventPublisher.publish(KafkaTopicsConfig.INVENTORY_UPDATED, reservation.getRoomId().toString(),
                new InventoryEvent(reservation.getRoomId(), reservation.getCheckIn(), reservation.getCheckOut(), true, Instant.now()));
        return reservation;
    }

    /** Caller must hold the reservation's row lock. */
    @Transactional(propagation = Propagation.MANDATORY)
    public void confirm(Reservation reservation) {
        reservation.setStatus(ReservationStatus.CONFIRMED);
        reservation.setExpiresAt(null);
        eventPublisher.publish(KafkaTopicsConfig.RESERVATION_CONFIRMED, reservation.getId().toString(), toEvent(reservation));
    }

    /**
     * The only way a reservation ends up CANCELLED, whether by the customer, a failed payment or its
     * deadline. Caller must hold its row lock and have checked its status, so that this happens once.
     */
    @Transactional(propagation = Propagation.MANDATORY)
    public void cancelAndRelease(Reservation reservation) {
        releaseNightsFrom(reservation, reservation.getCheckIn());
        reservation.setStatus(ReservationStatus.CANCELLED);
        loyaltyService.giveBack(reservation);
        eventPublisher.publish(KafkaTopicsConfig.RESERVATION_CANCELLED, reservation.getId().toString(), toEvent(reservation));
    }

    @Transactional
    public ReservationResponse cancel(Long reservationId, Long customerId) {
        Reservation reservation = reservationRepository.findByIdForUpdate(reservationId)
                .orElseThrow(() -> new ResourceNotFoundException("Reservation not found: " + reservationId));
        if (!reservation.getCustomerId().equals(customerId)) {
            throw new RoomUnavailableException("Not your reservation");
        }
        switch (reservation.getStatus()) {
            case PAYMENT_PENDING -> { } // if the payment still succeeds, its webhook triggers the refund
            case CONFIRMED -> {
                // Cancelling refunds in full, so it must end before the guest can have used the room.
                if (!LocalDate.now().isBefore(reservation.getCheckIn())) {
                    throw new BusinessException("A stay can only be cancelled before its check-in day", HttpStatus.CONFLICT);
                }
                paymentService.requestRefund(reservationId);
            }
            default -> throw new BusinessException(
                    "A " + reservation.getStatus() + " reservation can't be cancelled", HttpStatus.CONFLICT);
        }
        cancelAndRelease(reservation);
        return reservationMapper.toResponse(reservation);
    }

    /** Cancels an unpaid reservation past its payment window; false if it was paid or cancelled meanwhile. */
    @Transactional
    public boolean expire(Long reservationId) {
        Reservation reservation = reservationRepository.findByIdForUpdate(reservationId).orElseThrow();
        if (reservation.getStatus() != ReservationStatus.PAYMENT_PENDING
                || reservation.getExpiresAt().isAfter(Instant.now())) {
            return false;
        }
        cancelAndRelease(reservation);
        return true;
    }

    /** Frees the nights a reservation still holds from {@code firstNight} on. Caller must hold the reservation's row lock. */
    @Transactional(propagation = Propagation.MANDATORY)
    public void releaseNightsFrom(Reservation reservation, LocalDate firstNight) {
        List<LocalDate> dates = datesBetween(firstNight, reservation.getCheckOut());
        if (dates.isEmpty()) return;
        List<RoomInventory> rows = inventoryRepository.lockForDates(reservation.getRoomId(), dates);
        // While its flash sale is open, the room goes to the next customer in the queue instead of on ordinary sale.
        boolean backToSale = reservation.getFlashSaleId() != null
                && flashSaleRepository.findById(reservation.getFlashSaleId()).filter(s -> s.isOpen(Instant.now())).isPresent();
        rows.stream()
                .filter(r -> reservation.getId().equals(r.getReservationId()))
                .forEach(r -> {
                    r.setReservationId(null);
                    r.setBooked(backToSale);
                    if (!backToSale) r.setFlashSaleId(null);
                });
        inventoryRepository.saveAll(rows);
        eventPublisher.publish(KafkaTopicsConfig.INVENTORY_UPDATED, reservation.getRoomId().toString(),
                new InventoryEvent(reservation.getRoomId(), firstNight, reservation.getCheckOut(), false, Instant.now()));
    }

    private List<RoomInventory> ensureInventoryRows(Long roomId, List<LocalDate> dates, List<RoomInventory> existing) {
        List<RoomInventory> rows = new ArrayList<>(existing);
        List<LocalDate> present = existing.stream().map(RoomInventory::getStayDate).toList();
        for (LocalDate date : dates) {
            if (!present.contains(date)) {
                rows.add(inventoryRepository.save(RoomInventory.builder()
                        .roomId(roomId).stayDate(date).booked(false).build()));
            }
        }
        return rows;
    }

    /** The same rules search applies; clients may book without searching. */
    private void requireBookable(Room room, int guests) {
        if (room.getStatus() != RoomStatus.AVAILABLE || !room.getHotel().isActive()) {
            throw new RoomUnavailableException("This room can't be booked at the moment");
        }
        if (guests > room.getCapacity()) {
            throw new BusinessException("This room sleeps at most " + room.getCapacity(), HttpStatus.BAD_REQUEST);
        }
    }

    /** Nightly stay dates are [checkIn, checkOut) — you don't occupy checkout night. */
    private List<LocalDate> datesBetween(LocalDate checkIn, LocalDate checkOut) {
        List<LocalDate> dates = new ArrayList<>();
        for (LocalDate d = checkIn; d.isBefore(checkOut); d = d.plusDays(1)) dates.add(d);
        return dates;
    }

    private ReservationEvent toEvent(Reservation r) {
        return new ReservationEvent(r.getId(), r.getCustomerId(), r.getHotelId(), r.getRoomId(), r.getStatus(), Instant.now());
    }

    @Transactional(readOnly = true)
    public ReservationResponse get(Long reservationId, Long customerId) {
        return reservationRepository.findById(reservationId)
                .filter(r -> r.getCustomerId().equals(customerId))
                .map(reservationMapper::toResponse)
                .orElseThrow(() -> new ResourceNotFoundException("Reservation not found: " + reservationId));
    }

    @Transactional(readOnly = true)
    public List<ReservationResponse> myReservations(Long customerId) {
        return reservationRepository.findByCustomerId(customerId).stream()
                .map(reservationMapper::toResponse).toList();
    }
}
