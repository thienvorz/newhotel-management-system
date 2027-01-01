package com.hotelreservation.flashsale;

import com.hotelreservation.dto.flashsale.QueueStatus;
import com.hotelreservation.dto.flashsale.QueueStatus.State;
import com.hotelreservation.exception.BusinessException;
import com.hotelreservation.exception.ResourceNotFoundException;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.dao.DataAccessException;
import org.springframework.data.redis.core.StringRedisTemplate;
import org.springframework.data.redis.core.script.DefaultRedisScript;
import org.springframework.data.redis.core.script.RedisScript;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Component;

import java.time.Duration;
import java.time.Instant;
import java.util.List;
import java.util.UUID;
import java.util.concurrent.ThreadLocalRandom;
import java.util.function.Supplier;

/**
 * The waiting line of a flash sale, shared by all instances through Redis. Customers join, ask for
 * their place every few seconds, and are let in to buy a few at a time. Asking touches only Redis,
 * so a crowd of waiting customers costs the database nothing.
 *
 * Every step is one Lua script, hence atomic, and uses the clock of Redis, as instances may disagree.
 * Keys of one sale, deleted by Redis when the sale ends:
 *
 *  - info:      startsAt, endsAt, seq (last place given out), epoch (see {@link #admit}), left (rooms)
 *  - customers: customer id -> ticket
 *  - waiting:   ticket -> place in line
 *  - active:    ticket -> when its turn to buy is over
 *  - seen:      waiting ticket -> when it last asked
 *
 * Losing this data loses places in line, never rooms: what is sold is decided by the database.
 */
@Slf4j
@Component
@RequiredArgsConstructor
public class FlashSaleQueue {

    private static final String NOW = """
            local t = redis.call('time')
            local now = t[1] * 1000 + math.floor(t[2] / 1000)
            """;

    /** Joining again keeps the place. Places before the start are random numbers below 1, later ones count up from 1. */
    private static final RedisScript<String> JOIN = new DefaultRedisScript<>(NOW + """
            local info, customers, waiting, active, seen = unpack(KEYS)
            local customer, ticket, startsAt, endsAt, draw = unpack(ARGV)
            local old = redis.call('hget', customers, customer)
            if old then
                local turnEnds = redis.call('zscore', active, old)
                if (turnEnds and tonumber(turnEnds) > now) or redis.call('zscore', waiting, old) then return old end
            end
            local place = draw
            if now >= tonumber(startsAt) then place = redis.call('hincrby', info, 'seq', 1) end
            redis.call('hset', info, 'startsAt', startsAt, 'endsAt', endsAt)
            redis.call('hset', customers, customer, ticket)
            redis.call('zadd', waiting, place, ticket)
            redis.call('zadd', seen, now, ticket)
            for _, key in ipairs({info, customers, waiting, seen}) do redis.call('pexpireat', key, endsAt) end
            return ticket""", String.class);

    /** Returns {state, value, rooms left}; an unknown ticket gives an empty list. */
    @SuppressWarnings("rawtypes")
    private static final RedisScript<List> STATUS = new DefaultRedisScript<>(NOW + """
            local info, _, waiting, active, seen = unpack(KEYS)
            local left = tonumber(redis.call('hget', info, 'left') or -1)
            local turnEnds = tonumber(redis.call('zscore', active, ARGV[1]) or 0)
            if turnEnds > now then return {'ADMITTED', turnEnds - now, left} end
            local ahead = redis.call('zrank', waiting, ARGV[1])
            if not ahead then return {} end
            redis.call('zadd', seen, now, ARGV[1])
            local startsIn = tonumber(redis.call('hget', info, 'startsAt')) - now
            if startsIn > 0 then return {'LOBBY', startsIn, left} end
            return {'WAITING', ahead, left}""", List.class);

    /** Returns {customers whose turn it is, epoch}. A turn counts a little longer than it lasts, as its purchase may still be being saved. */
    @SuppressWarnings("rawtypes")
    private static final RedisScript<List> SNAPSHOT = new DefaultRedisScript<>(NOW + """
            local info, _, _, active = unpack(KEYS)
            redis.call('zremrangebyscore', active, '-inf', now - tonumber(ARGV[1]))
            return {redis.call('zcard', active), tonumber(redis.call('hget', info, 'epoch') or 0)}""", List.class);

    private static final RedisScript<Long> ADMIT = new DefaultRedisScript<>(NOW + """
            local info, _, waiting, active, seen = unpack(KEYS)
            local epoch, count, turn, stale, left = tonumber(ARGV[1]), tonumber(ARGV[2]), tonumber(ARGV[3]), tonumber(ARGV[4]), ARGV[5]
            local endsAt = redis.call('hget', info, 'endsAt')
            if not endsAt or tonumber(redis.call('hget', info, 'epoch') or 0) ~= epoch then return 0 end
            redis.call('hset', info, 'left', left)
            local admitted, looked = 0, 0
            while admitted < count and looked < 1000 do
                local first = redis.call('zpopmin', waiting)
                if #first == 0 then break end
                looked = looked + 1
                local lastSeen = tonumber(redis.call('zscore', seen, first[1]) or 0)
                redis.call('zrem', seen, first[1])
                if now - lastSeen <= stale then
                    redis.call('zadd', active, now + turn, first[1])
                    admitted = admitted + 1
                end
            end
            if admitted > 0 then
                redis.call('hincrby', info, 'epoch', 1)
                redis.call('pexpireat', active, endsAt)
            end
            return admitted""", Long.class);

    private static final RedisScript<Long> IS_TURN = new DefaultRedisScript<>(NOW + """
            local _, customers, _, active = unpack(KEYS)
            local ticket = redis.call('hget', customers, ARGV[1])
            local turnEnds = tonumber(ticket and redis.call('zscore', active, ticket) or 0)
            return turnEnds > now and 1 or 0""", Long.class);

    private static final RedisScript<Long> LEAVE = new DefaultRedisScript<>("""
            local _, customers, _, active = unpack(KEYS)
            local ticket = redis.call('hget', customers, ARGV[1])
            if ticket then
                redis.call('zrem', active, ticket)
                redis.call('hdel', customers, ARGV[1])
            end
            return 0""", Long.class);

    private static final Duration PURCHASE_GRACE = Duration.ofSeconds(20);
    /** Must be well above MAX_POLL_SECONDS, or a slow connection costs customers their place. */
    private static final Duration GONE_AFTER = Duration.ofSeconds(45);
    private static final long MAX_POLL_SECONDS = 15;

    private final StringRedisTemplate redis;

    @Value("${app.flash-sale.turn}")
    private Duration turn;

    public record Snapshot(long active, long epoch) {}

    public QueueStatus join(Long saleId, Long customerId, Instant startsAt, Instant endsAt) {
        String ticket = whileUp(() -> redis.execute(JOIN, keys(saleId), customerId.toString(), UUID.randomUUID().toString(),
                millis(startsAt), millis(endsAt), String.valueOf(ThreadLocalRandom.current().nextDouble())));
        return status(saleId, ticket);
    }

    /** Also tells the queue that this customer is still there. */
    public QueueStatus status(Long saleId, String ticket) {
        List<?> reply = whileUp(() -> redis.execute(STATUS, keys(saleId), ticket));
        if (reply.isEmpty()) {
            throw new ResourceNotFoundException("You are not in this queue: the sale is over, your turn has passed, or you were away too long");
        }
        State state = State.valueOf((String) reply.get(0));
        long value = (Long) reply.get(1);
        Long roomsLeft = (Long) reply.get(2) < 0 ? null : (Long) reply.get(2);
        return switch (state) {
            // Spread over two seconds, or everyone would ask in the instant the sale opens.
            case LOBBY -> new QueueStatus(ticket, state, null, seconds(value), null,
                    Math.min(seconds(value) + ThreadLocalRandom.current().nextLong(2), MAX_POLL_SECONDS));
            case WAITING -> new QueueStatus(ticket, state, value, null, roomsLeft, Math.min(2 + value / 100, MAX_POLL_SECONDS));
            case ADMITTED -> new QueueStatus(ticket, state, null, seconds(value), roomsLeft, MAX_POLL_SECONDS);
        };
    }

    public Snapshot snapshot(Long saleId) {
        List<?> reply = redis.execute(SNAPSHOT, keys(saleId), String.valueOf(PURCHASE_GRACE.toMillis()));
        return new Snapshot((Long) reply.get(0), (Long) reply.get(1));
    }

    /**
     * Lets in the next {@code count} customers, skipping those who stopped asking. Does nothing if
     * anyone was let in since the snapshot: then another instance was faster and {@code count} is
     * out of date. This replaces a lock, which could expire while its holder is paused.
     */
    public long admit(Long saleId, Snapshot snapshot, long count, long roomsLeft) {
        return redis.execute(ADMIT, keys(saleId), String.valueOf(snapshot.epoch()), String.valueOf(count),
                String.valueOf(turn.toMillis()), String.valueOf(GONE_AFTER.toMillis()), String.valueOf(roomsLeft));
    }

    public boolean isTurnOf(Long saleId, Long customerId) {
        return whileUp(() -> redis.execute(IS_TURN, keys(saleId), customerId.toString())) == 1;
    }

    /** Ends the turn of a customer who has bought. The room is theirs already, so a failure only keeps the turn busy until it runs out. */
    public void leave(Long saleId, Long customerId) {
        try {
            redis.execute(LEAVE, keys(saleId), customerId.toString());
        } catch (DataAccessException e) {
            log.warn("Could not end the turn of customer {} in sale {}: {}", customerId, saleId, e.toString());
        }
    }

    /** For a sale ended early. If this fails, customers wait until the original end, but nobody can buy. */
    public void close(Long saleId) {
        try {
            redis.delete(keys(saleId));
        } catch (DataAccessException e) {
            log.warn("Could not close the queue of sale {}: {}", saleId, e.toString());
        }
    }

    /** Without the queue nobody is let in: letting everyone in at once is what it exists to prevent. */
    private <T> T whileUp(Supplier<T> command) {
        try {
            return command.get();
        } catch (DataAccessException e) {
            log.warn("The flash sale queue is unavailable: {}", e.toString());
            throw new BusinessException("The queue is not available at the moment, please try again", HttpStatus.SERVICE_UNAVAILABLE);
        }
    }

    /** The braces keep a sale's keys on one node of a Redis cluster, which scripts need. */
    private static List<String> keys(Long saleId) {
        String prefix = "flash:{" + saleId + "}:";
        return List.of(prefix + "info", prefix + "customers", prefix + "waiting", prefix + "active", prefix + "seen");
    }

    private static String millis(Instant instant) {
        return String.valueOf(instant.toEpochMilli());
    }

    private static long seconds(long millis) {
        return Math.ceilDiv(millis, 1000);
    }
}
