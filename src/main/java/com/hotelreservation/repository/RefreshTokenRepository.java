package com.hotelreservation.repository;

import com.hotelreservation.domain.RefreshToken;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;
import org.springframework.transaction.annotation.Transactional;

import java.time.Instant;
import java.util.Optional;

public interface RefreshTokenRepository extends JpaRepository<RefreshToken, Long> {
    Optional<RefreshToken> findByToken(String token);

    @Query("select r.user.id from RefreshToken r where r.token = :token")
    Optional<Long> findUserIdByToken(String token);

    @Modifying
    @Transactional
    @Query("delete from RefreshToken r where r.token = :token")
    void deleteByToken(String token);

    /** Used tokens are kept until they expire, because seeing one again is how theft is noticed. */
    @Modifying
    @Transactional
    @Query("delete from RefreshToken r where r.expiresAt < :cutoff")
    int deleteExpired(Instant cutoff);

    @Modifying
    @Transactional
    @Query("update RefreshToken r set r.revoked = true where r.user.id = :userId")
    void revokeAllForUser(Long userId);

    @Modifying
    @Transactional
    @Query("delete from RefreshToken r where r.user.id = :userId")
    void deleteAllForUser(Long userId);
}
