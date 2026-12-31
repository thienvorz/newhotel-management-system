package com.hotelreservation.repository;

import com.hotelreservation.domain.Payment;
import com.hotelreservation.domain.enums.PaymentStatus;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;
import org.springframework.transaction.annotation.Transactional;

import java.time.Instant;
import java.util.List;
import java.util.Optional;

public interface PaymentRepository extends JpaRepository<Payment, Long> {
    Optional<Payment> findByReservationId(Long reservationId);
    List<Payment> findByStatus(PaymentStatus status);
    List<Payment> findByReservationIdInAndStatus(List<Long> reservationIds, PaymentStatus status);

    @Transactional
    @Modifying
    @Query("update Payment p set p.status = 'REFUNDED', p.updatedAt = :now where p.id = :id and p.status = 'REFUND_PENDING'")
    void markRefunded(@Param("id") Long id, @Param("now") Instant now);
}
