package com.hotelreservation.controller;

import com.hotelreservation.dto.CursorPage;
import com.hotelreservation.dto.review.HideRequest;
import com.hotelreservation.dto.review.HotelRatingResponse;
import com.hotelreservation.dto.review.HotelReviewResponse;
import com.hotelreservation.dto.review.MyReviewResponse;
import com.hotelreservation.dto.review.ReplyRequest;
import com.hotelreservation.dto.review.ReviewRequest;
import com.hotelreservation.dto.review.ReviewResponse;
import com.hotelreservation.security.SecurityUtils;
import com.hotelreservation.service.ReviewService;
import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.tags.Tag;
import jakarta.validation.Valid;
import jakarta.validation.constraints.Max;
import jakarta.validation.constraints.Min;
import lombok.RequiredArgsConstructor;
import org.springframework.http.HttpStatus;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;

@Tag(name = "Reviews")
@RestController
@RequestMapping("/api/v1")
@RequiredArgsConstructor
public class ReviewController {

    private static final String MANAGERS = "hasAnyRole('HOTEL_MANAGER','ADMIN')";

    private final ReviewService reviewService;
    private final SecurityUtils securityUtils;

    @Operation(summary = "Reviews of a hotel, newest first", description = "For more, send \"next\" as \"before\".")
    @GetMapping("/hotels/{hotelId}/reviews")
    public CursorPage<ReviewResponse> list(@PathVariable Long hotelId, @RequestParam(required = false) Long before,
                                           @RequestParam(defaultValue = "10") @Min(1) @Max(50) int size) {
        return reviewService.list(hotelId, before, size);
    }

    @Operation(summary = "What guests think of a hotel: average, number of reviews and how many gave each rating")
    @GetMapping("/hotels/{hotelId}/rating")
    public HotelRatingResponse rating(@PathVariable Long hotelId) {
        return reviewService.rating(hotelId);
    }

    @Operation(summary = "Your review of a stay, and whether you can write or change it now")
    @GetMapping("/reservations/{id}/review")
    @PreAuthorize("hasRole('CUSTOMER')")
    public MyReviewResponse mine(@PathVariable Long id) {
        return reviewService.mine(id, securityUtils.currentUserId());
    }

    @Operation(summary = "Review a stay after checking out", description = "409 if there is a review already, or it is too early or too late.")
    @PostMapping("/reservations/{id}/review")
    @PreAuthorize("hasRole('CUSTOMER')")
    public MyReviewResponse write(@PathVariable Long id, @Valid @RequestBody ReviewRequest req) {
        return reviewService.write(id, securityUtils.currentUserId(), req);
    }

    @Operation(summary = "Change your review", description = "409 once the hotel has replied, or if it has changed since the given version.")
    @PutMapping("/reservations/{id}/review")
    @PreAuthorize("hasRole('CUSTOMER')")
    public MyReviewResponse edit(@PathVariable Long id, @Valid @RequestBody ReviewRequest req) {
        return reviewService.edit(id, securityUtils.currentUserId(), req);
    }

    @Operation(summary = "Delete your review for good; the stay can't be reviewed again")
    @DeleteMapping("/reservations/{id}/review")
    @PreAuthorize("hasRole('CUSTOMER')")
    public MyReviewResponse delete(@PathVariable Long id) {
        return reviewService.delete(id, securityUtils.currentUserId());
    }

    @Operation(summary = "Reviews of a hotel you manage, newest first, with those hidden by an admin")
    @GetMapping("/manager/hotels/{hotelId}/reviews")
    @PreAuthorize(MANAGERS)
    public CursorPage<HotelReviewResponse> listForHotel(@PathVariable Long hotelId, @RequestParam(required = false) Long before,
                                                        @RequestParam(defaultValue = "20") @Min(1) @Max(50) int size) {
        return reviewService.listForHotel(hotelId, before, size);
    }

    @Operation(summary = "The rating of a hotel you manage, open or closed")
    @GetMapping("/manager/hotels/{hotelId}/rating")
    @PreAuthorize(MANAGERS)
    public HotelRatingResponse ratingForHotel(@PathVariable Long hotelId) {
        return reviewService.ratingForHotel(hotelId);
    }

    @Operation(summary = "Reply to a review, or change the reply", description = "409 if the review has changed since the given version.")
    @PutMapping("/manager/hotels/{hotelId}/reviews/{id}/reply")
    @PreAuthorize(MANAGERS)
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void reply(@PathVariable Long hotelId, @PathVariable Long id, @Valid @RequestBody ReplyRequest req) {
        reviewService.reply(hotelId, id, req);
    }

    @Operation(summary = "Hide a review and its reply from guests", description = "It no longer counts. The author and the hotel see the reason.")
    @PutMapping("/admin/reviews/{id}/hidden")
    @PreAuthorize("hasRole('ADMIN')")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void hide(@PathVariable Long id, @Valid @RequestBody HideRequest req) {
        reviewService.hide(id, securityUtils.currentUserId(), req);
    }

    @Operation(summary = "Show a hidden review again")
    @DeleteMapping("/admin/reviews/{id}/hidden")
    @PreAuthorize("hasRole('ADMIN')")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void show(@PathVariable Long id) {
        reviewService.show(id);
    }
}
