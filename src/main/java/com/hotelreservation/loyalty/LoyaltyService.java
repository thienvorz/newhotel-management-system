package com.hotelreservation.loyalty;

import com.hotelreservation.domain.Payment;
import com.hotelreservation.domain.Reservation;
import com.hotelreservation.domain.User;
import com.hotelreservation.domain.enums.LoyaltyTier;
import com.hotelreservation.domain.enums.PaymentStatus;
import com.hotelreservation.domain.enums.PointsEntryType;
import com.hotelreservation.domain.enums.Role;
import com.hotelreservation.dto.CursorPage;
import com.hotelreservation.dto.loyalty.CustomerPointsResponse;
import com.hotelreservation.dto.loyalty.PointsAdjustmentRequest;
import com.hotelreservation.dto.loyalty.PointsEntryForAdmin;
import com.hotelreservation.dto.loyalty.PointsEntryResponse;
import com.hotelreservation.dto.loyalty.PointsResponse;
import com.hotelreservation.exception.BusinessException;
import com.hotelreservation.exception.ResourceNotFoundException;
import com.hotelreservation.repository.PaymentRepository;
import com.hotelreservation.repository.UserRepository;
import lombok.RequiredArgsConstructor;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Propagation;
import org.springframework.transaction.annotation.Transactional;

import java.math.BigDecimal;
import java.util.Locale;
import java.util.Optional;
import java.util.function.Function;

/**
 * Points for stays. What happens to a booking and to its points is one transaction, which locks in this
 * order: reservation, room_inventory, points_accounts.
 */
@Service
@RequiredArgsConstructor
public class LoyaltyService {

    private final PointsLedger ledger;
    private final PaymentRepository paymentRepository;
    private final UserRepository userRepository;

    // ---- As part of a booking ----

    /** Pays for part of a new reservation with its {@code pointsUsed}. If anything fails later, they were never spent. */
    @Transactional(propagation = Propagation.MANDATORY)
    public void spend(Reservation reservation) {
        long points = reservation.getPointsUsed();
        if (points == 0) return;
        if (ledger.lock(reservation.getCustomerId()) < points) {
            throw new BusinessException("You don't have that many points", HttpStatus.UNPROCESSABLE_ENTITY);
        }
        ledger.add(reservation.getCustomerId(), PointsEntryType.SPENT, -points, reservation.getId(), null);
    }

    /** For a reservation that is being cancelled. Caller must hold its row lock and have checked that it wasn't yet. */
    @Transactional(propagation = Propagation.MANDATORY)
    public void giveBack(Reservation reservation) {
        if (reservation.getPointsUsed() == 0) return;
        ledger.add(reservation.getCustomerId(), PointsEntryType.RETURNED, reservation.getPointsUsed(), reservation.getId(), null);
    }

    /**
     * For a guest who is checking out, on the money received and not on the part paid with points. The
     * tier is the one before this stay. Caller must hold the reservation's row lock.
     */
    @Transactional(propagation = Propagation.MANDATORY)
    public void earn(Reservation reservation) {
        Optional<BigDecimal> paid = paymentRepository.findByReservationId(reservation.getId())
                .filter(p -> p.getStatus() == PaymentStatus.SUCCESS).map(Payment::getAmount);
        if (paid.isEmpty()) return;
        Long customerId = reservation.getCustomerId();
        ledger.lock(customerId); // of two stays ending at once, the second sees what the first does to the tier
        long points = Points.earnedWith(paid.get(), LoyaltyTier.of(ledger.paidLately(customerId)).getPointsPerDollar());
        if (points > 0) ledger.add(customerId, PointsEntryType.EARNED, points, reservation.getId(), paid.get());
    }

    // ---- For the customer ----

    @Transactional(readOnly = true)
    public PointsResponse summary(Long customerId) {
        return PointsResponse.of(ledger.balance(customerId), ledger.paidLately(customerId));
    }

    /** @param before the last id of the part before, null for the newest */
    @Transactional(readOnly = true)
    public CursorPage<PointsEntryResponse> history(Long customerId, Long before, int size) {
        return page(customerId, before, size, PointsEntryResponse::of);
    }

    // ---- For admins ----

    @Transactional(readOnly = true)
    public CustomerPointsResponse findCustomer(String email) {
        User customer = userRepository.findByEmail(email.strip().toLowerCase(Locale.ROOT)).filter(LoyaltyService::isCustomer)
                .orElseThrow(() -> new ResourceNotFoundException("No customer has this email address"));
        return new CustomerPointsResponse(customer.getId(), customer.getFullName(), customer.getEmail(), summary(customer.getId()));
    }

    @Transactional(readOnly = true)
    public CursorPage<PointsEntryForAdmin> historyForAdmin(Long customerId, Long before, int size) {
        requireCustomer(customerId);
        return page(customerId, before, size, e -> e);
    }

    /** Safe to repeat with the same key. Doesn't count towards the tier. */
    @Transactional
    public PointsResponse adjust(Long customerId, Long adminId, String idempotencyKey, PointsAdjustmentRequest req) {
        requireCustomer(customerId);
        if (req.points() == 0) throw new BusinessException("Give a number of points other than 0", HttpStatus.BAD_REQUEST);
        long balance = ledger.lock(customerId); // first, so that a double click finds the adjustment of the first
        Optional<PointsLedger.Adjustment> earlier = ledger.findAdjustment(adminId, idempotencyKey);
        if (earlier.isPresent()) {
            if (!earlier.get().equals(new PointsLedger.Adjustment(customerId, req.points(), req.reason()))) {
                throw new BusinessException("Idempotency-Key was already used for a different adjustment", HttpStatus.UNPROCESSABLE_ENTITY);
            }
            return summary(customerId);
        }
        if (balance + req.points() < 0) {
            throw new BusinessException("This customer has only " + balance + " points", HttpStatus.CONFLICT);
        }
        ledger.addAdjustment(customerId, req.points(), req.reason(), adminId, idempotencyKey);
        return summary(customerId);
    }

    // ----

    private <T> CursorPage<T> page(Long customerId, Long before, int size, Function<PointsEntryForAdmin, T> toContent) {
        return CursorPage.of(ledger.find(customerId, before == null ? Long.MAX_VALUE : before, size + 1), size,
                PointsEntryForAdmin::id, toContent);
    }

    private void requireCustomer(Long id) {
        userRepository.findById(id).filter(LoyaltyService::isCustomer)
                .orElseThrow(() -> new ResourceNotFoundException("Customer not found: " + id));
    }

    private static boolean isCustomer(User user) { return user.getRole() == Role.CUSTOMER; }
}
