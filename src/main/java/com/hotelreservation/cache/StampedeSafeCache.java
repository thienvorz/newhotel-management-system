package com.hotelreservation.cache;

import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.core.type.TypeReference;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.hotelreservation.lock.DistributedLockService;
import io.micrometer.core.instrument.MeterRegistry;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.dao.DataAccessException;
import org.springframework.data.redis.core.StringRedisTemplate;
import org.springframework.stereotype.Component;

import java.time.Duration;
import java.util.function.Supplier;

/**
 * Redis cache for expensive reads that may be slightly out of date. When a popular key expires,
 * hundreds of requests would otherwise run the same query at once; here, across all instances:
 *
 *  - fresh:   served from Redis
 *  - stale:   everyone gets the old value at once, and one request reloads it in the background
 *  - missing: one request loads it while the others wait for the result
 *
 * Spring's @Cacheable(sync = true) only coordinates within one JVM. If Redis is down, requests go
 * straight to the loader.
 */
@Slf4j
@Component
@RequiredArgsConstructor
public class StampedeSafeCache {

    /** Longer than any load should take; frees the key if the loading instance dies. */
    private static final Duration LOCK_TTL = Duration.ofSeconds(10);
    private static final Duration MAX_WAIT = Duration.ofSeconds(3);
    private static final long POLL_MS = 25;

    private final StringRedisTemplate redis;
    private final DistributedLockService lockService;
    private final ObjectMapper objectMapper;
    private final MeterRegistry meters;

    private record Hit<T>(T value, boolean fresh) {}

    /** Values older than {@code freshFor} are reloaded; older than {@code keepFor} they are not served at all. */
    public <T> T get(String key, TypeReference<T> type, Duration freshFor, Duration keepFor, Supplier<T> loader) {
        String lockKey = key + ":lock";
        String token;
        try {
            Hit<T> hit = read(key, type);
            if (hit != null && hit.fresh()) return counted("hit", hit.value());

            token = lockService.tryLock(lockKey, LOCK_TTL);
            if (hit != null) {
                if (token != null) {
                    Thread.startVirtualThread(() -> refresh(key, lockKey, token, freshFor, keepFor, loader));
                }
                return counted("stale", hit.value());
            }
            if (token == null) {
                hit = waitForOtherLoader(key, lockKey, type);
                if (hit != null) return counted("waited", hit.value());
            }
        } catch (DataAccessException e) {
            log.warn("Cache unavailable, loading {} directly: {}", key, e.toString());
            return counted("bypass", loader.get());
        }

        try {
            T value = loader.get();
            write(key, value, freshFor, keepFor);
            return counted("miss", value);
        } finally {
            unlock(lockKey, token);
        }
    }

    private <T> void refresh(String key, String lockKey, String token, Duration freshFor, Duration keepFor, Supplier<T> loader) {
        try {
            write(key, loader.get(), freshFor, keepFor);
        } catch (RuntimeException e) {
            log.warn("Could not refresh {}, still serving the old value", key, e);
        } finally {
            unlock(lockKey, token);
        }
    }

    /** Null if the other request failed or is too slow; the caller then loads the value itself. */
    private <T> Hit<T> waitForOtherLoader(String key, String lockKey, TypeReference<T> type) {
        long deadline = System.nanoTime() + MAX_WAIT.toNanos();
        while (System.nanoTime() < deadline) {
            // Checked before reading: once the lock is gone, the value is there or never will be.
            boolean stillLoading = Boolean.TRUE.equals(redis.hasKey(lockKey));
            Hit<T> hit = read(key, type);
            if (hit != null || !stillLoading) return hit;
            try {
                Thread.sleep(POLL_MS);
            } catch (InterruptedException e) {
                Thread.currentThread().interrupt();
                return null;
            }
        }
        return null;
    }

    /** Stored as "<fresh until, epoch ms>|<json>". */
    private <T> Hit<T> read(String key, TypeReference<T> type) {
        String stored = redis.opsForValue().get(key);
        if (stored == null) return null;
        int separator = stored.indexOf('|');
        try {
            long freshUntil = Long.parseLong(stored.substring(0, separator));
            return new Hit<>(objectMapper.readValue(stored.substring(separator + 1), type), System.currentTimeMillis() < freshUntil);
        } catch (JsonProcessingException | RuntimeException e) {
            log.warn("Ignoring unreadable cache entry {}: {}", key, e.toString()); // e.g. written by an older version
            return null;
        }
    }

    private void write(String key, Object value, Duration freshFor, Duration keepFor) {
        try {
            String json = objectMapper.writeValueAsString(value);
            redis.opsForValue().set(key, System.currentTimeMillis() + freshFor.toMillis() + "|" + json, keepFor);
        } catch (JsonProcessingException e) {
            throw new IllegalStateException("Not serializable: " + key, e);
        } catch (DataAccessException e) {
            log.warn("Could not cache {}: {}", key, e.toString());
        }
    }

    private void unlock(String lockKey, String token) {
        try {
            lockService.unlock(lockKey, token);
        } catch (DataAccessException e) {
            log.warn("Could not release {}, it will expire: {}", lockKey, e.toString());
        }
    }

    private <T> T counted(String result, T value) {
        meters.counter("search.cache", "result", result).increment();
        return value;
    }
}
