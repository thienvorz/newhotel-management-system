package com.hotelreservation.loyalty;

import com.hotelreservation.domain.enums.PointsEntryType;
import com.hotelreservation.dto.loyalty.PointsEntryForAdmin;
import com.hotelreservation.exception.BusinessException;
import lombok.RequiredArgsConstructor;
import org.springframework.dao.DuplicateKeyException;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Repository;
import org.springframework.transaction.annotation.Propagation;
import org.springframework.transaction.annotation.Transactional;

import java.math.BigDecimal;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.time.OffsetDateTime;
import java.util.List;
import java.util.Optional;

/**
 * Entries are only ever added. A trigger adds each to the customer's balance, and the database refuses
 * to change or delete one, to let the balance fall below zero, and to change it in any other way (V13).
 */
@Repository
@RequiredArgsConstructor
public class PointsLedger {

    private final JdbcTemplate jdbc;

    /**
     * Makes other changes to this customer's points wait until the transaction ends, and returns the
     * balance. Take this lock last, after reservation and room_inventory: if everyone does, no two
     * transactions can wait for each other.
     */
    @Transactional(propagation = Propagation.MANDATORY)
    public long lock(Long customerId) {
        jdbc.update("INSERT INTO points_accounts (customer_id) VALUES (?) ON CONFLICT DO NOTHING", customerId);
        return jdbc.queryForObject("SELECT balance FROM points_accounts WHERE customer_id = ? FOR UPDATE", Long.class, customerId);
    }

    /** @param paid the money the points were earned with, null for anything else */
    @Transactional(propagation = Propagation.MANDATORY)
    public void add(Long customerId, PointsEntryType type, long points, Long reservationId, BigDecimal paid) {
        try {
            jdbc.update("INSERT INTO points_ledger (customer_id, type, points, reservation_id, amount_paid) VALUES (?, ?, ?, ?, ?)",
                    customerId, type.name(), points, reservationId, paid);
        } catch (DuplicateKeyException e) { // can't happen while every status change locks its reservation first
            throw new BusinessException("The points of this booking have been settled already", HttpStatus.CONFLICT);
        }
    }

    @Transactional(propagation = Propagation.MANDATORY)
    public void addAdjustment(Long customerId, long points, String reason, Long adminId, String idempotencyKey) {
        try {
            jdbc.update("""
                    INSERT INTO points_ledger (customer_id, type, points, reason, adjusted_by, idempotency_key)
                    VALUES (?, 'ADJUSTED', ?, ?, ?, ?)""", customerId, points, reason, adminId, idempotencyKey);
        } catch (DuplicateKeyException e) { // the same key for two customers at the same moment
            throw new BusinessException("Idempotency-Key was already used for a different adjustment", HttpStatus.UNPROCESSABLE_ENTITY);
        }
    }

    public record Adjustment(Long customerId, long points, String reason) {}

    public Optional<Adjustment> findAdjustment(Long adminId, String idempotencyKey) {
        return jdbc.query("SELECT customer_id, points, reason FROM points_ledger WHERE adjusted_by = ? AND idempotency_key = ?",
                (rs, n) -> new Adjustment(rs.getLong("customer_id"), rs.getLong("points"), rs.getString("reason")),
                adminId, idempotencyKey).stream().findFirst();
    }

    public long balance(Long customerId) {
        return jdbc.queryForList("SELECT balance FROM points_accounts WHERE customer_id = ?", Long.class, customerId)
                .stream().findFirst().orElse(0L);
    }

    /** What the customer paid for the stays that earned points in the last 12 months. */
    public BigDecimal paidLately(Long customerId) {
        return jdbc.queryForObject("""
                SELECT coalesce(sum(amount_paid), 0) FROM points_ledger
                WHERE customer_id = ? AND type = 'EARNED' AND created_at > now() - interval '12 months'""", BigDecimal.class, customerId);
    }

    /** Newest first, those older than {@code before}. */
    public List<PointsEntryForAdmin> find(Long customerId, long before, int limit) {
        return jdbc.query("""
                SELECT l.id, l.type, l.points, l.reservation_id, l.reason, l.created_at, a.full_name, a.email
                FROM points_ledger l LEFT JOIN users a ON a.id = l.adjusted_by
                WHERE l.customer_id = ? AND l.id < ? ORDER BY l.id DESC LIMIT ?""", PointsLedger::read, customerId, before, limit);
    }

    private static PointsEntryForAdmin read(ResultSet rs, int n) throws SQLException {
        return new PointsEntryForAdmin(rs.getLong("id"), PointsEntryType.valueOf(rs.getString("type")), rs.getLong("points"),
                rs.getObject("reservation_id", Long.class), rs.getString("reason"),
                rs.getObject("created_at", OffsetDateTime.class).toInstant(), rs.getString("full_name"), rs.getString("email"));
    }
}
