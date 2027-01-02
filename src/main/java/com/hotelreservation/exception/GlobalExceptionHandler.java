package com.hotelreservation.exception;

import jakarta.servlet.http.HttpServletRequest;
import lombok.extern.slf4j.Slf4j;
import org.hibernate.exception.ConstraintViolationException;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.dao.OptimisticLockingFailureException;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.http.converter.HttpMessageNotReadableException;
import org.springframework.security.access.AccessDeniedException;
import org.springframework.security.authentication.AccountStatusException;
import org.springframework.security.authentication.BadCredentialsException;
import org.springframework.security.authentication.InsufficientAuthenticationException;
import org.springframework.validation.FieldError;
import org.springframework.web.ErrorResponse;
import org.springframework.web.bind.MethodArgumentNotValidException;
import org.springframework.web.bind.annotation.ExceptionHandler;
import org.springframework.web.bind.annotation.RestControllerAdvice;
import org.springframework.web.method.annotation.MethodArgumentTypeMismatchException;
import org.springframework.web.multipart.MaxUploadSizeExceededException;
import org.springframework.web.multipart.MultipartException;

import java.time.Instant;
import java.util.HashMap;
import java.util.Map;

@Slf4j
@RestControllerAdvice
public class GlobalExceptionHandler {

    /**
     * Mistakes only the database can catch without a race. Any other violation is a bug of ours.
     * PostgreSQL named these constraints; see the migrations.
     */
    private static final Map<String, BusinessException> CONSTRAINTS = Map.of(
            "rooms_hotel_id_room_number_key", new BusinessException("This hotel already has a room with that number", HttpStatus.CONFLICT),
            "users_email_key", new BusinessException("Email already registered", HttpStatus.CONFLICT),
            "uq_reservations_checked_in_room", new BusinessException("The previous guest has not checked out of this room", HttpStatus.CONFLICT),
            "uq_reviews_reservation", new BusinessException("This stay has been reviewed already", HttpStatus.CONFLICT),
            "hotel_amenities_amenity_id_fkey", new BusinessException("Unknown amenity", HttpStatus.BAD_REQUEST));

    @ExceptionHandler(BusinessException.class)
    public ResponseEntity<ApiError> handleBusiness(BusinessException ex, HttpServletRequest req) {
        return build(ex.getStatus(), ex.getMessage(), req, null);
    }

    @ExceptionHandler(MethodArgumentNotValidException.class)
    public ResponseEntity<ApiError> handleValidation(MethodArgumentNotValidException ex, HttpServletRequest req) {
        Map<String, String> fieldErrors = new HashMap<>();
        for (FieldError fe : ex.getBindingResult().getFieldErrors()) {
            fieldErrors.put(fe.getField(), fe.getDefaultMessage());
        }
        return build(HttpStatus.BAD_REQUEST, "Validation failed", req, fieldErrors);
    }

    /** One message for every rejected login, so callers can't tell which accounts exist or are disabled. */
    @ExceptionHandler({BadCredentialsException.class, AccountStatusException.class})
    public ResponseEntity<ApiError> handleRejectedLogin(HttpServletRequest req) {
        return build(HttpStatus.UNAUTHORIZED, "Invalid email or password", req, null);
    }

    /** Missing, invalid or expired token. The frontend refreshes its token on a 401. */
    @ExceptionHandler(InsufficientAuthenticationException.class)
    public ResponseEntity<ApiError> handleUnauthenticated(HttpServletRequest req) {
        return build(HttpStatus.UNAUTHORIZED, "Please sign in", req, null);
    }

    @ExceptionHandler(AccessDeniedException.class)
    public ResponseEntity<ApiError> handleForbidden(HttpServletRequest req) {
        return build(HttpStatus.FORBIDDEN, "You don't have permission to do this", req, null);
    }

    @ExceptionHandler(TooManyRequestsException.class)
    public ResponseEntity<ApiError> handleTooMany(TooManyRequestsException ex, HttpServletRequest req) {
        return ResponseEntity.status(ex.getStatus())
                .header(HttpHeaders.RETRY_AFTER, String.valueOf(ex.getRetryAfterSeconds()))
                .body(build(ex.getStatus(), ex.getMessage(), req, null).getBody());
    }

    /** Broken JSON or upload, or text where a number or date belongs. The details name our internal classes. */
    @ExceptionHandler({HttpMessageNotReadableException.class, MethodArgumentTypeMismatchException.class, MultipartException.class})
    public ResponseEntity<ApiError> handleUnreadable(HttpServletRequest req) {
        return build(HttpStatus.BAD_REQUEST, "The request is not valid", req, null);
    }

    @ExceptionHandler(MaxUploadSizeExceededException.class)
    public ResponseEntity<ApiError> handleTooLarge(HttpServletRequest req) {
        return build(HttpStatus.PAYLOAD_TOO_LARGE, "The file may be at most 10 MB", req, null);
    }

    @ExceptionHandler(OptimisticLockingFailureException.class)
    public ResponseEntity<ApiError> handleSimultaneousEdit(HttpServletRequest req) {
        return build(HttpStatus.CONFLICT, "Someone else changed this at the same time, please try again", req, null);
    }

    @ExceptionHandler(DataIntegrityViolationException.class)
    public ResponseEntity<ApiError> handleConstraint(DataIntegrityViolationException ex, HttpServletRequest req) {
        if (ex.getCause() instanceof ConstraintViolationException violation && violation.getConstraintName() != null) {
            BusinessException known = CONSTRAINTS.get(violation.getConstraintName());
            if (known != null) return handleBusiness(known, req);
        }
        return handleGeneric(ex, req);
    }

    /** Exception messages can contain SQL and data, so they go to the log and never to the client. */
    @ExceptionHandler(Exception.class)
    public ResponseEntity<ApiError> handleGeneric(Exception ex, HttpServletRequest req) {
        if (ex instanceof ErrorResponse known && known.getStatusCode().is4xxClientError()) { // e.g. unknown URL, wrong method
            return build(HttpStatus.valueOf(known.getStatusCode().value()), known.getBody().getDetail(), req, null);
        }
        log.error("{} {} failed", req.getMethod(), req.getRequestURI(), ex);
        return build(HttpStatus.INTERNAL_SERVER_ERROR, "Something went wrong on our side", req, null);
    }

    private ResponseEntity<ApiError> build(HttpStatus status, String message,
                                           HttpServletRequest req, Map<String, String> fieldErrors) {
        ApiError body = new ApiError(Instant.now(), status.value(), status.getReasonPhrase(),
                message, req.getRequestURI(), fieldErrors);
        return ResponseEntity.status(status).body(body);
    }
}
