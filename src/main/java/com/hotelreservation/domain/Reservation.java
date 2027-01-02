package com.hotelreservation.domain;

import com.hotelreservation.domain.enums.ReservationStatus;
import com.hotelreservation.loyalty.Points;
import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.EnumType;
import jakarta.persistence.Enumerated;
import jakarta.persistence.Table;
import jakarta.persistence.Version;
import lombok.AllArgsConstructor;
import lombok.Builder;
import lombok.Getter;
import lombok.NoArgsConstructor;
import lombok.Setter;

import java.math.BigDecimal;
import java.time.Instant;
import java.time.LocalDate;

@Entity
@Table(name = "reservations")
@Getter
@Setter
@NoArgsConstructor
@AllArgsConstructor
@Builder
public class Reservation extends BaseEntity {

    @Column(name = "customer_id", nullable = false)
    private Long customerId;

    @Column(name = "hotel_id", nullable = false)
    private Long hotelId;

    @Column(name = "room_id", nullable = false)
    private Long roomId;

    @Column(name = "check_in", nullable = false)
    private LocalDate checkIn;

    @Column(name = "check_out", nullable = false)
    private LocalDate checkOut;

    @Column(nullable = false)
    private int guests;

    /** The price of the stay, whatever it is paid with. */
    @Column(name = "total_amount", nullable = false)
    private BigDecimal totalAmount;

    /** Loyalty points that pay for part of it. */
    @Column(name = "points_used", nullable = false, updatable = false)
    private long pointsUsed;

    @Enumerated(EnumType.STRING)
    @Column(nullable = false, length = 32)
    private ReservationStatus status;

    @Column(name = "expires_at")
    private Instant expiresAt;

    /** Client-chosen key, unique per customer, that makes retrying a booking safe. */
    @Column(name = "idempotency_key", length = 64, updatable = false)
    private String idempotencyKey;

    /** The sale this room was bought in, null for an ordinary booking. */
    @Column(name = "flash_sale_id", updatable = false)
    private Long flashSaleId;

    @Version
    private Long version;

    /** What the customer is charged, and gets back if a refund is due. */
    public BigDecimal getAmountDue() {
        return totalAmount.subtract(Points.toMoney(pointsUsed));
    }
}
