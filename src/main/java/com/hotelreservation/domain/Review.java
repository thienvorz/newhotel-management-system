package com.hotelreservation.domain;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.Table;
import jakarta.persistence.Version;
import lombok.AllArgsConstructor;
import lombok.Builder;
import lombok.Getter;
import lombok.NoArgsConstructor;
import lombok.Setter;

import java.time.Instant;

/** What a guest wrote about one stay, and the hotel's answer. Whoever changes one also updates hotel_ratings, see ReviewService. */
@Entity
@Table(name = "reviews")
@Getter
@Setter
@NoArgsConstructor
@AllArgsConstructor
@Builder
public class Review extends BaseEntity {

    @Column(name = "reservation_id", nullable = false, updatable = false)
    private Long reservationId;

    @Column(name = "hotel_id", nullable = false, updatable = false)
    private Long hotelId;

    @Column(name = "customer_id", nullable = false, updatable = false)
    private Long customerId;

    /** 1 to 5. */
    @Column(nullable = false)
    private int rating;

    /** Null once deleted. */
    @Column(columnDefinition = "text")
    private String comment;

    @Column(name = "edited_at")
    private Instant editedAt;

    @Column(columnDefinition = "text")
    private String reply;

    @Column(name = "replied_at")
    private Instant repliedAt;

    @Column(name = "hidden_at")
    private Instant hiddenAt;

    /** The admin who hid it. */
    @Column(name = "hidden_by")
    private Long hiddenBy;

    @Column(name = "hidden_reason", columnDefinition = "text")
    private String hiddenReason;

    @Column(name = "deleted_at")
    private Instant deletedAt;

    @Version
    private Long version;

    public boolean isDeleted() { return deletedAt != null; }

    public boolean isHidden() { return hiddenAt != null; }

    /** What it adds to the hotel's rating: null if guests can't see it. */
    public Integer countedRating() { return isDeleted() || isHidden() ? null : rating; }
}
