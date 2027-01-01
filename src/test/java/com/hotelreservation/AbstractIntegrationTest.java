package com.hotelreservation;

import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import org.testcontainers.containers.GenericContainer;
import org.testcontainers.containers.PostgreSQLContainer;
import org.testcontainers.lifecycle.Startables;

import java.util.Map;

/**
 * Base class spinning up real Postgres + Redis via Testcontainers so integration
 * tests exercise the actual persistence and locking stack, not H2 stand-ins.
 *
 * The containers start once and are shared by every test class (Testcontainers removes
 * them when the JVM exits). Stopping them per class would break the application
 * contexts Spring caches between classes. Tests therefore share one database.
 */
@SpringBootTest
public abstract class AbstractIntegrationTest {

    static final PostgreSQLContainer<?> postgres = new PostgreSQLContainer<>("postgres:16-alpine")
            .withDatabaseName("hotel_reservation")
            .withUsername("hotel")
            .withPassword("hotel_pass");

    protected static final GenericContainer<?> redis = new GenericContainer<>("redis:7-alpine").withExposedPorts(6379);

    /** Any S3-compatible server would do; this one needs 13 MB of memory. */
    static final GenericContainer<?> imageStorage = new GenericContainer<>("versity/versitygw:v1.12.0")
            .withEnv(Map.of("ROOT_ACCESS_KEY", "hotel", "ROOT_SECRET_KEY", "hotel_pass",
                    "VGW_BACKEND", "posix", "VGW_BACKEND_ARG", "/tmp"))
            .withExposedPorts(7070);

    static {
        Startables.deepStart(postgres, redis, imageStorage).join();
    }

    @DynamicPropertySource
    static void props(DynamicPropertyRegistry registry) {
        registry.add("spring.datasource.url", postgres::getJdbcUrl);
        registry.add("spring.datasource.username", postgres::getUsername);
        registry.add("spring.datasource.password", postgres::getPassword);
        registry.add("spring.data.redis.host", redis::getHost);
        registry.add("spring.data.redis.port", () -> redis.getMappedPort(6379));
        registry.add("app.images.storage.endpoint", () -> "http://" + imageStorage.getHost() + ":" + imageStorage.getMappedPort(7070));
        // No broker here: don't spend minutes of context startup and shutdown waiting for one.
        // Tests that publish events must mock EventPublisher.
        registry.add("spring.kafka.listener.auto-startup", () -> false);
        registry.add("spring.kafka.admin.auto-create", () -> false);
        registry.add("app.demo-accounts", () -> true);
        registry.add("app.jwt.secret", () -> "test-only-jwt-secret-test-only-jwt-secret");
        registry.add("app.payment.webhook-secret", () -> "test-only-webhook-secret-test-only");
        // Background jobs would race with assertions; tests call them directly.
        registry.add("app.reservation.expiry-interval", () -> "PT1H");
        registry.add("app.payment.refund-interval", () -> "PT1H");
        registry.add("app.payment.reconcile-interval", () -> "PT1H");
        registry.add("app.flash-sale.admit-interval", () -> "PT1H");
        registry.add("app.flash-sale.release-interval", () -> "PT1H");
    }
}
