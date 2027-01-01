package com.hotelreservation.security;

import com.hotelreservation.exception.TooManyRequestsException;
import lombok.extern.slf4j.Slf4j;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.dao.DataAccessException;
import org.springframework.data.redis.core.StringRedisTemplate;
import org.springframework.data.redis.core.script.DefaultRedisScript;
import org.springframework.data.redis.core.script.RedisScript;
import org.springframework.stereotype.Component;

import java.time.Duration;
import java.util.List;
import java.util.Locale;
import java.util.function.Supplier;

/**
 * Slows down password guessing by limiting failed logins per time window, across all instances:
 *
 *  - per account and address: someone guessing one password. Low, and a correct login clears it.
 *  - per address:             one machine trying many accounts
 *  - per account:             many machines trying one account. High, because reaching it also
 *                             locks out the owner.
 *
 * If Redis is down, logins go ahead unlimited rather than not at all.
 */
@Slf4j
@Component
public class LoginRateLimiter {

    /**
     * Returns the seconds to wait, or 0 after counting the attempt everywhere. A blocked attempt
     * counts nowhere, so one address can't use up the whole account's allowance.
     */
    private static final RedisScript<Long> ACQUIRE = new DefaultRedisScript<>("""
            for i, key in ipairs(KEYS) do
                if tonumber(redis.call('get', key) or '0') >= tonumber(ARGV[i + 1]) then
                    return math.max(redis.call('ttl', key), 1)
                end
            end
            for _, key in ipairs(KEYS) do
                if redis.call('incr', key) == 1 then redis.call('expire', key, ARGV[1]) end
            end
            return 0""", Long.class);

    /** Clears the first key and takes this attempt off the others, unless they expired meanwhile. */
    private static final RedisScript<Long> SUCCEEDED = new DefaultRedisScript<>("""
            redis.call('del', KEYS[1])
            for i = 2, #KEYS do
                if redis.call('exists', KEYS[i]) == 1 then redis.call('decr', KEYS[i]) end
            end
            return 0""", Long.class);

    private final StringRedisTemplate redis;
    private final Object[] windowAndLimits;

    public LoginRateLimiter(StringRedisTemplate redis,
                            @Value("${app.login-limit.window}") Duration window,
                            @Value("${app.login-limit.per-account-and-address}") int perAccountAndAddress,
                            @Value("${app.login-limit.per-address}") int perAddress,
                            @Value("${app.login-limit.per-account}") int perAccount) {
        this.redis = redis;
        this.windowAndLimits = new Object[]{String.valueOf(window.toSeconds()),
                String.valueOf(perAccountAndAddress), String.valueOf(perAddress), String.valueOf(perAccount)};
    }

    /** Runs {@code login}, which must throw if the credentials are wrong. */
    public <T> T limit(String email, String address, Supplier<T> login) {
        String account = email.toLowerCase(Locale.ROOT);
        List<String> keys = List.of("login:both:" + address + ":" + account, "login:address:" + address, "login:account:" + account);

        // Counted before checking the password: otherwise a burst of parallel guesses would all get through.
        boolean counted = acquire(keys);
        T result = login.get();
        if (counted) succeeded(keys);
        return result;
    }

    private boolean acquire(List<String> keys) {
        long waitSeconds;
        try {
            waitSeconds = redis.execute(ACQUIRE, keys, windowAndLimits);
        } catch (DataAccessException e) {
            log.warn("Login attempts are not being limited: {}", e.toString());
            return false;
        }
        if (waitSeconds > 0) {
            throw new TooManyRequestsException("Too many failed sign-ins, please try again later", waitSeconds);
        }
        return true;
    }

    private void succeeded(List<String> keys) {
        try {
            redis.execute(SUCCEEDED, keys);
        } catch (DataAccessException e) {
            log.warn("Could not reset the login limit: {}", e.toString());
        }
    }
}
