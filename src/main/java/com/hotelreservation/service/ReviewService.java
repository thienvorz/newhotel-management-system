package com.hotelreservation.service;

import com.hotelreservation.domain.Hotel;
import com.hotelreservation.domain.Reservation;
import com.hotelreservation.domain.Review;
import com.hotelreservation.domain.enums.ReservationStatus;
import com.hotelreservation.dto.CursorPage;
import com.hotelreservation.dto.review.HideRequest;
import com.hotelreservation.dto.review.HotelRatingResponse;
import com.hotelreservation.dto.review.HotelReviewResponse;
import com.hotelreservation.dto.review.MyReviewResponse;
import com.hotelreservation.dto.review.ReplyRequest;
import com.hotelreservation.dto.review.ReviewRequest;
import com.hotelreservation.dto.review.ReviewResponse;
import com.hotelreservation.dto.review.ReviewRow;
import com.hotelreservation.exception.BusinessException;
import com.hotelreservation.exception.ResourceNotFoundException;
import com.hotelreservation.repository.HotelRatingRepository;
import com.hotelreservation.repository.HotelRepository;
import com.hotelreservation.repository.ReservationRepository;
import com.hotelreservation.repository.ReviewRepository;
import com.hotelreservation.security.SecurityUtils;
import lombok.RequiredArgsConstructor;
import org.springframework.data.domain.Limit;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.Instant;
import java.time.LocalDate;
import java.util.EnumSet;
import java.util.Set;
import java.util.function.Consumer;

/**
 * Reviews of stays, and the hotel's rating that follows from them. Every change updates both in one
 * transaction: first it locks the review, then the hotel's rating, always in this order, so that
 * changes wait for each other but never in a circle.
 *
 * Nothing here is cached: a guest finds their review on the hotel's page as soon as it is sent. Only
 * the search may show a rating that is up to a minute old, as it does with prices.
 */
@Service
@RequiredArgsConstructor
public class ReviewService {

    /** Counted from the check-out date of the booking. */
    static final int WRITE_DAYS = 90;
    private static final Set<ReservationStatus> STAYED = EnumSet.of(ReservationStatus.CHECKED_OUT, ReservationStatus.COMPLETED);

    private final ReviewRepository reviewRepository;
    private final HotelRatingRepository ratingRepository;
    private final ReservationRepository reservationRepository;
    private final HotelRepository hotelRepository;
    private final SecurityUtils securityUtils;

    // ---- For everyone ----

    /** @param before the last id of the part before, null for the newest */
    @Transactional(readOnly = true)
    public CursorPage<ReviewResponse> list(Long hotelId, Long before, int size) {
        requireOpen(hotelId);
        return CursorPage.of(reviewRepository.findVisible(hotelId, startOf(before), Limit.of(size + 1)), size,
                ReviewService::idOf, ReviewResponse::of);
    }

    @Transactional(readOnly = true)
    public HotelRatingResponse rating(Long hotelId) {
        requireOpen(hotelId);
        return ratingRepository.find(hotelId);
    }

    // ---- For the guest ----

    @Transactional(readOnly = true)
    public MyReviewResponse mine(Long reservationId, Long customerId) {
        return state(stay(reservationId, customerId), reviewRepository.findByReservationId(reservationId).orElse(null));
    }

    /** If two are sent at once, the unique constraint refuses one; GlobalExceptionHandler makes that a 409. */
    @Transactional
    public MyReviewResponse write(Long reservationId, Long customerId, ReviewRequest req) {
        Reservation stay = stay(reservationId, customerId);
        requireWritable(stay);
        Review review = reviewRepository.saveAndFlush(Review.builder()
                .reservationId(reservationId).hotelId(stay.getHotelId()).customerId(customerId)
                .rating(req.rating()).comment(req.comment()).build());
        ratingRepository.replace(stay.getHotelId(), null, review.countedRating());
        return state(stay, review);
    }

    /** Not once the hotel has replied: its answer would stand below a text it was not meant for. */
    @Transactional
    public MyReviewResponse edit(Long reservationId, Long customerId, ReviewRequest req) {
        Reservation stay = stay(reservationId, customerId);
        requireWritable(stay);
        Review review = lockMine(reservationId);
        if (review.isHidden()) throw new BusinessException("This review has been hidden and can't be changed", HttpStatus.CONFLICT);
        if (review.getReply() != null) throw new BusinessException("The hotel has replied, so this review can't be changed", HttpStatus.CONFLICT);
        HotelService.requireVersion(req.version(), review.getVersion());
        change(review, r -> {
            r.setRating(req.rating());
            r.setComment(req.comment());
            r.setEditedAt(Instant.now());
        });
        return state(stay, review);
    }

    /** At any time, also hidden ones. The texts are erased, but the booking can't be reviewed again. */
    @Transactional
    public MyReviewResponse delete(Long reservationId, Long customerId) {
        Reservation stay = stay(reservationId, customerId);
        Review review = lockMine(reservationId);
        change(review, r -> {
            r.setDeletedAt(Instant.now());
            r.setComment(null);
            r.setReply(null);
            r.setHiddenReason(null);
        });
        return state(stay, review);
    }

    // ---- For the hotel ----

    /** Works for closed hotels too, as does the rest of the front desk. */
    @Transactional(readOnly = true)
    public CursorPage<HotelReviewResponse> listForHotel(Long hotelId, Long before, int size) {
        requireCanManage(hotelId);
        return CursorPage.of(reviewRepository.findForHotel(hotelId, startOf(before), Limit.of(size + 1)), size,
                ReviewService::idOf, HotelReviewResponse::of);
    }

    @Transactional(readOnly = true)
    public HotelRatingResponse ratingForHotel(Long hotelId) {
        requireCanManage(hotelId);
        return ratingRepository.find(hotelId);
    }

    /** One reply per review; sending another replaces it. */
    @Transactional
    public void reply(Long hotelId, Long reviewId, ReplyRequest req) {
        requireCanManage(hotelId);
        Review review = reviewRepository.findByIdForUpdate(reviewId)
                .filter(r -> r.getHotelId().equals(hotelId)) // or a manager could reach other hotels' reviews through their own
                .orElseThrow(() -> notFound(reviewId));
        if (review.isHidden()) throw new BusinessException("This review has been hidden and can't be answered", HttpStatus.CONFLICT);
        HotelService.requireVersion(req.version(), review.getVersion());
        change(review, r -> {
            r.setReply(req.text());
            r.setRepliedAt(Instant.now());
        });
    }

    // ---- For admins ----

    /** Guests no longer see it or its reply, and it doesn't count. Hiding it again changes the reason. */
    @Transactional
    public void hide(Long reviewId, Long adminId, HideRequest req) {
        change(reviewRepository.findByIdForUpdate(reviewId).orElseThrow(() -> notFound(reviewId)), r -> {
            r.setHiddenAt(Instant.now());
            r.setHiddenBy(adminId);
            r.setHiddenReason(req.reason());
        });
    }

    @Transactional
    public void show(Long reviewId) {
        change(reviewRepository.findByIdForUpdate(reviewId).orElseThrow(() -> notFound(reviewId)), r -> {
            r.setHiddenAt(null);
            r.setHiddenBy(null);
            r.setHiddenReason(null);
        });
    }

    // ----

    /** Every change goes through here, so that none forgets the hotel's rating. The review must be locked. */
    private void change(Review locked, Consumer<Review> change) {
        Integer before = locked.countedRating();
        change.accept(locked);
        reviewRepository.saveAndFlush(locked); // raises the version
        ratingRepository.replace(locked.getHotelId(), before, locked.countedRating());
    }

    private static MyReviewResponse state(Reservation stay, Review review) {
        boolean deleted = review != null && review.isDeleted();
        boolean settled = review != null && (deleted || review.isHidden() || review.getReply() != null);
        return new MyReviewResponse(isWritable(stay) && !settled, lastDay(stay), deleted,
                review == null || deleted ? null : MyReviewResponse.MyReview.of(review));
    }

    private static LocalDate lastDay(Reservation stay) { return stay.getCheckOut().plusDays(WRITE_DAYS); }

    private static boolean isWritable(Reservation stay) {
        return STAYED.contains(stay.getStatus()) && !LocalDate.now().isAfter(lastDay(stay));
    }

    private static void requireWritable(Reservation stay) {
        if (!STAYED.contains(stay.getStatus())) {
            throw new BusinessException("You can review this stay once you have checked out", HttpStatus.CONFLICT);
        }
        if (!isWritable(stay)) {
            throw new BusinessException("A stay can be reviewed for " + WRITE_DAYS + " days", HttpStatus.CONFLICT);
        }
    }

    /** Other customers' reservations look as if they didn't exist. */
    private Reservation stay(Long reservationId, Long customerId) {
        return reservationRepository.findById(reservationId)
                .filter(r -> r.getCustomerId().equals(customerId))
                .orElseThrow(() -> new ResourceNotFoundException("Reservation not found: " + reservationId));
    }

    private Review lockMine(Long reservationId) {
        return reviewRepository.findByReservationIdForUpdate(reservationId)
                .orElseThrow(() -> new ResourceNotFoundException("This stay has no review"));
    }

    private void requireOpen(Long hotelId) {
        if (!hotelRepository.existsByIdAndActiveTrue(hotelId)) throw new ResourceNotFoundException("Hotel not found: " + hotelId);
    }

    private void requireCanManage(Long hotelId) {
        Hotel hotel = hotelRepository.findById(hotelId)
                .orElseThrow(() -> new ResourceNotFoundException("Hotel not found: " + hotelId));
        securityUtils.requireCanManage(hotel);
    }

    private static long startOf(Long before) { return before == null ? Long.MAX_VALUE : before; }

    private static Long idOf(ReviewRow row) { return row.review().getId(); }

    private static ResourceNotFoundException notFound(Long reviewId) {
        return new ResourceNotFoundException("Review not found: " + reviewId);
    }
}
