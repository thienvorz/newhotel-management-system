package com.hotelreservation.repository;

import com.hotelreservation.domain.Review;
import com.hotelreservation.dto.review.ReviewRow;
import jakarta.persistence.LockModeType;
import org.springframework.data.domain.Limit;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Lock;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

import java.util.List;
import java.util.Optional;

public interface ReviewRepository extends JpaRepository<Review, Long> {

    Optional<Review> findByReservationId(Long reservationId);

    /** Every change starts with one of these two, so what it adds to the hotel's rating can't change halfway. */
    @Lock(LockModeType.PESSIMISTIC_WRITE)
    @Query("select r from Review r where r.reservationId = :reservationId and r.deletedAt is null")
    Optional<Review> findByReservationIdForUpdate(@Param("reservationId") Long reservationId);

    @Lock(LockModeType.PESSIMISTIC_WRITE)
    @Query("select r from Review r where r.id = :id and r.deletedAt is null")
    Optional<Review> findByIdForUpdate(@Param("id") Long id);

    /** Newest first. Ids only ever grow, so later reviews never move those already read. */
    @Query("""
            select new com.hotelreservation.dto.review.ReviewRow(r, u.fullName, s.checkIn, s.checkOut)
            from Review r join User u on u.id = r.customerId join Reservation s on s.id = r.reservationId
            where r.hotelId = :hotelId and r.id < :before and r.deletedAt is null and r.hiddenAt is null
            order by r.id desc""")
    List<ReviewRow> findVisible(@Param("hotelId") Long hotelId, @Param("before") long before, Limit limit);

    /** With the hidden ones, for the hotel and admins. */
    @Query("""
            select new com.hotelreservation.dto.review.ReviewRow(r, u.fullName, s.checkIn, s.checkOut)
            from Review r join User u on u.id = r.customerId join Reservation s on s.id = r.reservationId
            where r.hotelId = :hotelId and r.id < :before and r.deletedAt is null
            order by r.id desc""")
    List<ReviewRow> findForHotel(@Param("hotelId") Long hotelId, @Param("before") long before, Limit limit);
}
