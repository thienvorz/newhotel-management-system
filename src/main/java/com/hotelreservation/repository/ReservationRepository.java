package com.hotelreservation.repository;

import com.hotelreservation.domain.Reservation;
import com.hotelreservation.domain.enums.ReservationStatus;
import com.hotelreservation.dto.reservation.HotelReservationResponse;
import jakarta.persistence.LockModeType;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.Pageable;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Lock;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

import java.time.Instant;
import java.time.LocalDate;
import java.util.Collection;
import java.util.List;
import java.util.Optional;

public interface ReservationRepository extends JpaRepository<Reservation, Long> {

    List<Reservation> findByCustomerId(Long customerId);

    Optional<Reservation> findByCustomerIdAndIdempotencyKey(Long customerId, String idempotencyKey);

    /** Every status change starts here, so confirm, cancel and expire of one reservation run one at a time. */
    @Lock(LockModeType.PESSIMISTIC_WRITE)
    @Query("select r from Reservation r where r.id = :id")
    Optional<Reservation> findByIdForUpdate(@Param("id") Long id);

    @Query("select r.id from Reservation r where r.status = 'PAYMENT_PENDING' and r.expiresAt < :cutoff")
    List<Long> findExpiredIds(@Param("cutoff") Instant cutoff);

    long countByStatus(ReservationStatus status);

    /** The one room a customer may have from a sale; a cancelled one doesn't count. */
    @Query("select r from Reservation r where r.flashSaleId = :saleId and r.customerId = :customerId and r.status <> 'CANCELLED'")
    Optional<Reservation> findFlashSalePurchase(@Param("saleId") Long saleId, @Param("customerId") Long customerId);

    /** Stays that touch any day from {@code from} to {@code to}, arrivals and departures included. */
    @Query("""
            select new com.hotelreservation.dto.reservation.HotelReservationResponse(
                r.id, r.roomId, m.roomNumber, u.fullName, u.email, r.checkIn, r.checkOut, r.guests, r.totalAmount, r.pointsUsed, r.status)
            from Reservation r join Room m on m.id = r.roomId join User u on u.id = r.customerId
            where r.hotelId = :hotelId and r.checkIn <= :to and r.checkOut >= :from and r.status in :statuses
            order by r.checkIn, r.id""")
    Page<HotelReservationResponse> findForHotel(@Param("hotelId") Long hotelId, @Param("from") LocalDate from, @Param("to") LocalDate to,
                                                @Param("statuses") Collection<ReservationStatus> statuses, Pageable pageable);
}
