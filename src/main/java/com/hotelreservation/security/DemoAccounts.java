package com.hotelreservation.security;

import jakarta.annotation.PostConstruct;
import lombok.extern.slf4j.Slf4j;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.sql.init.dependency.DependsOnDatabaseInitialization;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Component;

/**
 * The migrations create an admin, a manager and a customer whose password is in the README. They
 * only work where app.demo-accounts is on. Accounts whose password was changed are left alone.
 */
@Slf4j
@Component
@DependsOnDatabaseInitialization
public class DemoAccounts {

    /** From V3__fix_seed_passwords.sql. The salt is random, so no other account has this hash. */
    private static final String PUBLIC_PASSWORD_HASH = "$2a$10$xqNWb/UTFzoIsxtsMyoj5OjRXjsnr/zvcruOw3w1IBaSio03NGOy2";

    private final JdbcTemplate jdbc;
    private final boolean enabled;

    public DemoAccounts(JdbcTemplate jdbc, @Value("${app.demo-accounts}") boolean enabled) {
        this.jdbc = jdbc;
        this.enabled = enabled;
    }

    /** Runs before the web server starts, so there is no moment when a disabled account works. */
    @PostConstruct
    public void apply() {
        int changed = jdbc.update("UPDATE users SET enabled = ?, updated_at = now() WHERE password = ? AND enabled <> ?",
                enabled, PUBLIC_PASSWORD_HASH, enabled);
        if (changed > 0) log.info("{} {} demo accounts", enabled ? "Enabled" : "Disabled", changed);
        if (enabled) log.warn("Demo accounts with a public password can sign in, including an admin");
    }
}
