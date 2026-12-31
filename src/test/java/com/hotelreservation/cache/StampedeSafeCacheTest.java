package com.hotelreservation.cache;

import com.fasterxml.jackson.core.type.TypeReference;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.hotelreservation.AbstractIntegrationTest;
import com.hotelreservation.lock.DistributedLockService;
import io.micrometer.core.instrument.simple.SimpleMeterRegistry;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.data.redis.RedisConnectionFailureException;
import org.springframework.data.redis.core.StringRedisTemplate;

import java.time.Duration;
import java.util.ArrayList;
import java.util.List;
import java.util.UUID;
import java.util.concurrent.CyclicBarrier;
import java.util.concurrent.ExecutionException;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicInteger;
import java.util.function.Supplier;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

@AutoConfigureMockMvc // unused here; same configuration as other tests, so the context is shared
class StampedeSafeCacheTest extends AbstractIntegrationTest {

    private static final TypeReference<String> STRING = new TypeReference<>() {};
    private static final Duration LONG = Duration.ofMinutes(1);

    @Autowired StampedeSafeCache cache;
    @Autowired StringRedisTemplate redis;

    private final String key = "test:" + UUID.randomUUID();
    private final AtomicInteger loads = new AtomicInteger();

    @Test
    void simultaneousMissesLoadOnce() throws Exception {
        List<Object> results = together(50, () -> cache.get(key, STRING, LONG, LONG, slowly("value")));

        assertThat(results).hasSize(50).containsOnly("value");
        assertThat(loads).hasValue(1);
        assertThat(cache.get(key, STRING, LONG, LONG, slowly("other"))).isEqualTo("value");
    }

    @Test
    void staleValueIsServedAtOnceWhileOneRequestReloads() throws Exception {
        cache.get(key, STRING, Duration.ZERO, LONG, () -> "old");

        long start = System.nanoTime();
        List<Object> results = together(50, () -> cache.get(key, STRING, LONG, LONG, () -> {
            loads.incrementAndGet();
            sleep(3000);
            return "new";
        }));
        assertThat(Duration.ofNanos(System.nanoTime() - start)).isLessThan(Duration.ofSeconds(3)); // nobody waited
        assertThat(results).containsOnly("old");

        for (int i = 0; i < 100 && !"new".equals(cache.get(key, STRING, LONG, LONG, () -> "unexpected")); i++) sleep(100);
        assertThat(cache.get(key, STRING, LONG, LONG, () -> "unexpected")).isEqualTo("new");
        assertThat(loads).hasValue(1);
    }

    @Test
    void failedLoadReachesTheCallerAndDoesNotBlockTheNext() {
        Supplier<String> broken = () -> { throw new IllegalStateException("query failed"); };
        assertThat(together(5, () -> cache.get(key, STRING, LONG, LONG, broken)))
                .allSatisfy(r -> assertThat(r).isInstanceOf(IllegalStateException.class));

        assertThat(cache.get(key, STRING, LONG, LONG, () -> "recovered")).isEqualTo("recovered");
    }

    @Test
    void unreadableEntryIsReplaced() {
        redis.opsForValue().set(key, "not the expected format");

        assertThat(cache.get(key, STRING, LONG, LONG, () -> "value")).isEqualTo("value");
        assertThat(cache.get(key, STRING, LONG, LONG, () -> "unexpected")).isEqualTo("value");
    }

    @Test
    void worksWithoutRedis() {
        StringRedisTemplate down = mock(StringRedisTemplate.class);
        when(down.opsForValue()).thenThrow(new RedisConnectionFailureException("refused"));
        when(down.hasKey(anyString())).thenThrow(new RedisConnectionFailureException("refused"));
        StampedeSafeCache withoutRedis = new StampedeSafeCache(down, new DistributedLockService(down), new ObjectMapper(), new SimpleMeterRegistry());

        assertThat(withoutRedis.get(key, STRING, LONG, LONG, () -> "value")).isEqualTo("value");
    }

    private Supplier<String> slowly(String value) {
        return () -> {
            loads.incrementAndGet();
            sleep(300);
            return value;
        };
    }

    private static void sleep(long ms) {
        try {
            Thread.sleep(ms);
        } catch (InterruptedException e) {
            throw new IllegalStateException(e);
        }
    }

    private static List<Object> together(int n, Supplier<Object> task) {
        CyclicBarrier start = new CyclicBarrier(n);
        List<Object> results = new ArrayList<>();
        try (ExecutorService pool = Executors.newFixedThreadPool(n)) {
            List<Future<Object>> futures = new ArrayList<>();
            for (int i = 0; i < n; i++) {
                futures.add(pool.submit(() -> {
                    start.await(10, TimeUnit.SECONDS);
                    return task.get();
                }));
            }
            for (Future<Object> f : futures) {
                try {
                    results.add(f.get());
                } catch (ExecutionException e) {
                    results.add(e.getCause());
                } catch (InterruptedException e) {
                    throw new IllegalStateException(e);
                }
            }
        }
        return results;
    }
}
