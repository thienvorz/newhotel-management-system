package com.hotelreservation.service;

import com.hotelreservation.domain.RefreshToken;
import com.hotelreservation.domain.User;
import com.hotelreservation.domain.enums.Role;
import com.hotelreservation.dto.auth.AuthResponse;
import com.hotelreservation.dto.auth.LoginRequest;
import com.hotelreservation.dto.auth.RefreshRequest;
import com.hotelreservation.dto.auth.RegisterRequest;
import com.hotelreservation.exception.BusinessException;
import com.hotelreservation.repository.RefreshTokenRepository;
import com.hotelreservation.repository.UserRepository;
import com.hotelreservation.security.JwtService;
import com.hotelreservation.security.LoginRateLimiter;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.HttpStatus;
import org.springframework.security.authentication.AuthenticationManager;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.Instant;
import java.time.temporal.ChronoUnit;
import java.util.UUID;

@Slf4j
@Service
@RequiredArgsConstructor
public class AuthService {

    private final UserRepository userRepository;
    private final RefreshTokenRepository refreshTokenRepository;
    private final PasswordEncoder passwordEncoder;
    private final JwtService jwtService;
    private final AuthenticationManager authenticationManager;
    private final LoginRateLimiter loginRateLimiter;

    @Value("${app.jwt.access-token-expiration-ms}")
    private long accessExpirationMs;
    @Value("${app.jwt.refresh-token-expiration-ms}")
    private long refreshExpirationMs;

    @Transactional
    public AuthResponse register(RegisterRequest req) {
        if (userRepository.existsByEmail(req.email())) {
            throw new BusinessException("Email already registered", HttpStatus.CONFLICT);
        }
        User user = User.builder()
                .email(req.email())
                .password(passwordEncoder.encode(req.password()))
                .fullName(req.fullName())
                .role(Role.CUSTOMER)
                .enabled(true)
                .build();
        userRepository.save(user);
        return issueTokens(user);
    }

    public AuthResponse login(LoginRequest req, String address) {
        loginRateLimiter.limit(req.email(), address, () -> authenticationManager.authenticate(
                new UsernamePasswordAuthenticationToken(req.email(), req.password())));
        User user = userRepository.findByEmail(req.email())
                .orElseThrow(() -> new BusinessException("Invalid credentials", HttpStatus.UNAUTHORIZED));
        return issueTokens(user);
    }

    /**
     * Each refresh token works once. Seeing one again means it was copied, and we can't tell the
     * thief from the owner, so every session of that user ends and the owner signs in again.
     */
    @Transactional(noRollbackFor = BusinessException.class) // the revocation must survive the rejection
    public AuthResponse refresh(RefreshRequest req) {
        // Lock the user before reading the token, so a thief refreshing at this very moment
        // can't be handed a new token that the revocation doesn't see.
        User user = refreshTokenRepository.findUserIdByToken(req.refreshToken())
                .flatMap(userRepository::findByIdForUpdate)
                .orElseThrow(this::invalidRefreshToken);
        RefreshToken stored = refreshTokenRepository.findByToken(req.refreshToken())
                .orElseThrow(this::invalidRefreshToken);
        if (stored.isRevoked()) {
            log.warn("Refresh token of user {} was used twice, ending all their sessions", user.getId());
            refreshTokenRepository.revokeAllForUser(user.getId());
            throw invalidRefreshToken();
        }
        if (stored.getExpiresAt().isBefore(Instant.now()) || !user.isEnabled()) {
            throw invalidRefreshToken();
        }
        stored.setRevoked(true);
        return issueTokens(user);
    }

    /**
     * Access tokens already issued keep working until they expire (15 minutes). The refresh token
     * is deleted, not revoked: sending it again is then merely invalid, not a sign of theft.
     */
    public void logout(RefreshRequest req) {
        refreshTokenRepository.deleteByToken(req.refreshToken());
    }

    /** One message for every reason, so a stolen token reveals nothing about the account. */
    private BusinessException invalidRefreshToken() {
        return new BusinessException("Please sign in again", HttpStatus.UNAUTHORIZED);
    }

    private AuthResponse issueTokens(User user) {
        String accessToken = jwtService.generateAccessToken(user.getEmail(), user.getRole().name());
        String refreshToken = UUID.randomUUID().toString() + UUID.randomUUID();
        refreshTokenRepository.save(RefreshToken.builder()
                .user(user)
                .token(refreshToken)
                .expiresAt(Instant.now().plus(refreshExpirationMs, ChronoUnit.MILLIS))
                .revoked(false)
                .build());
        return new AuthResponse(accessToken, refreshToken, "Bearer", accessExpirationMs);
    }
}
