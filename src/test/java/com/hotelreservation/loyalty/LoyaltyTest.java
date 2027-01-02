package com.hotelreservation.loyalty;

import com.hotelreservation.AbstractIntegrationTest;
import com.hotelreservation.domain.enums.PaymentGateway;
import com.hotelreservation.dto.reservation.ReservationRequest;
import com.hotelreservation.dto.reservation.ReservationResponse;
import com.hotelreservation.event.EventPublisher;
import com.hotelreservation.exception.BusinessException;
import com.hotelreservation.exception.RoomUnavailableException;
import com.hotelreservation.payment.PaymentWebhook.Outcome;
import com.hotelreservation.payment.SimulatedWebhookSender;
import com.hotelreservation.security.JwtService;
import com.hotelreservation.service.PaymentSettlementService;
import com.hotelreservation.service.ReservationService;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.mock.mockito.MockBean;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.http.HttpMethod;
import org.springframework.http.MediaType;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.ResultActions;

import java.math.BigDecimal;
import java.time.LocalDate;
import java.util.ArrayList;
import java.util.List;
import java.util.UUID;
import java.util.concurrent.Callable;
import java.util.concurrent.CyclicBarrier;
import java.util.concurrent.ExecutionException;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
import java.util.concurrent.ThreadLocalRandom;
import java.util.concurrent.TimeUnit;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.doThrow;
import static org.springframework.http.HttpMethod.GET;
import static org.springframework.http.HttpMethod.POST;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.request;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

/** Rooms cost 100 a night and stays last 2 nights. After every test, each balance must be the sum of its ledger. */
@AutoConfigureMockMvc
class LoyaltyTest extends AbstractIntegrationTest {

    private static final LocalDate CHECK_IN = LocalDate.now().plusDays(40);
    private static final Long ADMIN_ID = 1L;

    @Autowired MockMvc mockMvc;
    @Autowired JwtService jwtService;
    @Autowired JdbcTemplate jdbc;
    @Autowired ReservationService reservationService;
    @Autowired PaymentSettlementService settlementService;
    @MockBean EventPublisher eventPublisher;
    @MockBean SimulatedWebhookSender webhookSender; // tests settle the payments themselves

    private String admin;
    private String manager;
    private String email;
    private String customer;
    private Long customerId;
    private Long hotel;
    private Long room;

    @BeforeEach
    void setUp() {
        admin = jwtService.generateAccessToken("admin@hotel.com", "ADMIN", 0);
        manager = jwtService.generateAccessToken("manager@hotel.com", "HOTEL_MANAGER", 0);
        email = UUID.randomUUID() + "@guest.com";
        customerId = insert("INSERT INTO users (email, password, full_name, role) VALUES (?, 'x', 'Jane Guest', 'CUSTOMER') RETURNING id", email);
        customer = jwtService.generateAccessToken(email, "CUSTOMER", 0);
        hotel = insert("INSERT INTO hotels (name, city, star_rating, manager_id) VALUES ('Points', 'Hue', 3, 2) RETURNING id");
        room = room("100");
    }

    @AfterEach
    void everyBalanceIsTheSumOfItsLedger() {
        assertThat(jdbc.queryForList("""
                SELECT customer_id, a.balance, l.total
                FROM points_accounts a FULL JOIN (SELECT customer_id, sum(points) AS total FROM points_ledger GROUP BY customer_id) l USING (customer_id)
                WHERE coalesce(a.balance, -1) <> coalesce(l.total, 0)""")).isEmpty();
    }

    // ---- Spending ----

    @Test
    void pointsPayForPartOfAStayAndTheGatewayIsAskedForTheRest() throws Exception {
        give(10_000);
        String body = """
                {"roomId":%d,"checkIn":"%s","checkOut":"%s","guests":2,"gateway":"STRIPE","expectedTotal":200,"points":5050,"amountDue":1}"""
                .formatted(room, CHECK_IN, CHECK_IN.plusDays(2));
        send(POST, "/api/v1/reservations", customer, body).andExpect(status().isOk())
                .andExpect(jsonPath("$.totalAmount").value(200))
                .andExpect(jsonPath("$.pointsUsed").value(5050))
                .andExpect(jsonPath("$.amountDue").value(149.5)); // not what the browser says

        assertThat(jdbc.queryForObject("SELECT p.amount FROM payments p JOIN reservations r ON r.id = p.reservation_id WHERE r.customer_id = ?",
                BigDecimal.class, customerId)).isEqualByComparingTo("149.50");
        assertThat(balance()).isEqualTo(4_950);
        assertThat(entries()).containsExactly("ADJUSTED 10000", "SPENT -5050");

        send(GET, "/api/v1/manager/hotels/" + hotel + "/reservations?from=" + CHECK_IN, manager, null).andExpect(status().isOk())
                .andExpect(jsonPath("$.content[0].totalAmount").value(200)).andExpect(jsonPath("$.content[0].pointsUsed").value(5050));
    }

    @Test
    void tooManyPointsAreRefusedAndTheRoomStaysFree() {
        give(50_000);
        assertRefused(() -> book(room, 10_001, null), "At most 10000 points");
        give(-49_000);
        assertRefused(() -> book(room, 1_001, null), "You don't have that many points");

        assertThat(balance()).isEqualTo(1_000);
        assertThat(count("SELECT count(*) FROM reservations WHERE customer_id = ?", customerId)).isZero();
        assertThat(book(room, 1_000, null).amountDue()).isEqualByComparingTo("190");
        assertThat(balance()).isZero();
    }

    @Test
    void aNegativeNumberOfPointsIsRefused() throws Exception {
        send(POST, "/api/v1/reservations", customer, """
                {"roomId":%d,"checkIn":"%s","checkOut":"%s","guests":2,"gateway":"STRIPE","points":-500}"""
                .formatted(room, CHECK_IN, CHECK_IN.plusDays(2))).andExpect(status().isBadRequest());
    }

    @Test
    void aBookingThatFailsCostsNoPoints() {
        give(10_000);
        ReservationResponse taken = book(room, 0, null);
        assertThatThrownBy(() -> book(room, 5_000, null)).isInstanceOf(RoomUnavailableException.class);
        assertThat(balance()).isEqualTo(10_000);
        reservationService.cancel(taken.id(), customerId);

        // Fails after the points were taken, in the same transaction.
        doThrow(new IllegalStateException("broken")).when(eventPublisher).publish(eq("reservation.created"), any(), any());
        assertThatThrownBy(() -> book(room, 5_000, null)).hasMessage("broken");
        assertThat(balance()).isEqualTo(10_000);
        assertThat(entries()).containsExactly("ADJUSTED 10000");
    }

    /** Ten rooms at once with points for three: the rooms don't compete, only the points do. */
    @Test
    void roomsBookedAtOnceNeverSpendMoreThanThereIs() throws Exception {
        give(3_500);
        List<Callable<Object>> bookings = new ArrayList<>();
        for (int i = 0; i < 10; i++) {
            Long another = room("100");
            bookings.add(() -> book(another, 1_000, null));
        }
        List<Object> results = together(bookings);

        assertThat(results).filteredOn(ReservationResponse.class::isInstance).hasSize(3);
        assertThat(results).filteredOn(Throwable.class::isInstance).hasSize(7)
                .allSatisfy(e -> assertThat((Throwable) e).isInstanceOf(BusinessException.class).hasMessage("You don't have that many points"));
        assertThat(balance()).isEqualTo(500);
        assertThat(count("SELECT count(*) FROM reservations WHERE customer_id = ?", customerId)).isEqualTo(3);
    }

    @Test
    void repeatingABookingWithItsKeySpendsThePointsOnce() throws Exception {
        give(5_000);
        String key = UUID.randomUUID().toString();
        List<Callable<Object>> clicks = new ArrayList<>();
        for (int i = 0; i < 10; i++) clicks.add(() -> book(room, 2_000, key).id());

        List<Object> ids = together(clicks).stream().filter(Long.class::isInstance).distinct().toList();
        assertThat(ids).hasSize(1);
        assertThat(book(room, 2_000, key).id()).isEqualTo(ids.get(0));
        assertThat(balance()).isEqualTo(3_000);

        assertRefused(() -> book(room, 1_999, key), "different booking");
        assertRefused(() -> book(room, 0, key), "different booking");
        assertThat(balance()).isEqualTo(3_000);
    }

    // ---- Giving back ----

    @Test
    void pointsComeBackOnceWhenPaymentFailureExpiryAndCancellationCoincide() throws Exception {
        give(2_000);
        for (int i = 0; i < 20; i++) {
            ReservationResponse held = book(room, 2_000, null);
            letPaymentWindowPass(held);
            List<Object> results = together(List.of(
                    () -> settlementService.settle(held.id(), Outcome.FAILED, null, held.amountDue()),
                    () -> reservationService.expire(held.id()),
                    () -> reservationService.cancel(held.id(), customerId)));

            assertThat(results).filteredOn(Throwable.class::isInstance) // only cancel() says that it came too late
                    .allSatisfy(e -> assertThat((Throwable) e).hasMessage("A CANCELLED reservation can't be cancelled"));
            assertThat(entriesOf(held)).containsExactly("SPENT -2000", "RETURNED 2000");
            assertThat(balance()).isEqualTo(2_000);
        }
    }

    @Test
    void moneyArrivingAfterCancellationIsRefundedWithoutReturningPointsAgain() {
        give(2_000);
        ReservationResponse held = book(room, 2_000, null);
        reservationService.cancel(held.id(), customerId);
        pay(held);

        assertThat(jdbc.queryForMap("SELECT status, amount FROM payments WHERE reservation_id = ?", held.id()))
                .containsEntry("status", "REFUND_PENDING").containsEntry("amount", new BigDecimal("180.00"));
        assertThat(entriesOf(held)).containsExactly("SPENT -2000", "RETURNED 2000");
    }

    @Test
    void cancellingAPaidStayReturnsMoneyAndPoints() {
        give(2_000);
        ReservationResponse held = book(room, 2_000, null);
        pay(held);
        reservationService.cancel(held.id(), customerId);

        assertThat(jdbc.queryForObject("SELECT status FROM payments WHERE reservation_id = ?", String.class, held.id())).isEqualTo("REFUND_PENDING");
        assertThat(balance()).isEqualTo(2_000);
    }

    // ---- Earning ----

    @Test
    void checkingOutEarnsOnceOnTheMoneyPaid() throws Exception {
        give(2_000);
        ReservationResponse stay = checkedIn(room, 2_000); // 180 paid
        List<Object> answers = together(List.of(() -> checkOut(stay), () -> checkOut(stay), () -> checkOut(stay)));
        assertThat(answers).containsExactlyInAnyOrder(200, 409, 409);
        assertThat(entriesOf(stay)).containsExactly("SPENT -2000", "EARNED 900");

        // Even if the status were wrong, the database takes no second entry.
        jdbc.update("UPDATE reservations SET status = 'CHECKED_IN' WHERE id = ?", stay.id());
        assertThat(checkOut(stay)).isEqualTo(409);
        assertThat(balance()).isEqualTo(900);
    }

    @Test
    void theTierFollowsTheMoneyPaidInTheLastYear() throws Exception {
        earnedLongAgo(900, 11);
        earnedLongAgo(5_000, 13); // no longer counts
        tier().andExpect(jsonPath("$.tier").value("MEMBER")).andExpect(jsonPath("$.paidLately").value(900))
                .andExpect(jsonPath("$.nextTier").value("SILVER")).andExpect(jsonPath("$.toNextTier").value(100));

        ReservationResponse first = checkedIn(room, 0);
        checkOut(first);
        assertThat(entriesOf(first)).containsExactly("EARNED 1000"); // the tier before the stay: 5 a dollar
        tier().andExpect(jsonPath("$.tier").value("SILVER")).andExpect(jsonPath("$.toNextTier").value(1900));

        ReservationResponse second = checkedIn(room("1000.25"), 0);
        checkOut(second);
        assertThat(entriesOf(second)).containsExactly("EARNED 12003"); // 2000.50 at 6 a dollar

        give(100_000); // doesn't count towards a tier
        tier().andExpect(jsonPath("$.tier").value("GOLD")).andExpect(jsonPath("$.paidLately").value(3100.5))
                .andExpect(jsonPath("$.nextTier").isEmpty()).andExpect(jsonPath("$.toNextTier").isEmpty());
    }

    @Test
    void staysWithoutAPaymentEarnNothing() throws Exception {
        Long old = insert("""
                INSERT INTO reservations (customer_id, hotel_id, room_id, check_in, check_out, guests, total_amount, status)
                VALUES (?, ?, ?, current_date, current_date + 1, 1, 100, 'CHECKED_IN') RETURNING id""", customerId, hotel, room);
        send(POST, "/api/v1/manager/hotels/" + hotel + "/reservations/" + old + "/check-out", manager, null).andExpect(status().isOk());
        assertThat(entries()).isEmpty();
    }

    // ---- All at once ----

    /** Everything that touches points, in random order, for one customer. A deadlock would surface as an unexpected exception. */
    @Test
    void mixedChangesAtOnceNeitherDeadlockNorLosePoints() throws Exception {
        give(20_000);
        List<Callable<Object>> workers = new ArrayList<>();
        for (int w = 0; w < 8; w++) {
            List<Long> rooms = List.of(room("100"), room("100"));
            workers.add(() -> {
                for (int i = 0; i < 12; i++) {
                    ThreadLocalRandom random = ThreadLocalRandom.current();
                    ReservationResponse held;
                    try {
                        held = book(rooms.get(i % 2), random.nextLong(0, 5_000), null);
                    } catch (BusinessException e) {
                        assertThat(e).hasMessage("You don't have that many points");
                        continue;
                    }
                    List<Callable<Object>> endings = List.of(
                            () -> { reservationService.cancel(held.id(), customerId); return null; },
                            () -> settlementService.settle(held.id(), Outcome.FAILED, null, held.amountDue()),
                            () -> {
                                pay(held);
                                jdbc.update("UPDATE reservations SET status = 'CHECKED_IN', check_in = current_date WHERE id = ?", held.id());
                                assertThat(checkOut(held)).isEqualTo(200);
                                return null;
                            },
                            () -> { give(random.nextInt(1, 100)); return null; });
                    endings.get(random.nextInt(3)).call();
                    endings.get(3).call();
                }
                return "done";
            });
        }
        assertThat(together(workers)).containsOnly("done");
        assertThat(balance()).isNotNegative();
    }

    // ---- The database itself ----

    @Test
    void theDatabaseGuardsLedgerAndBalance() {
        give(100);
        for (String statement : List.of(
                "UPDATE points_ledger SET points = 1000 WHERE customer_id = " + customerId,
                "DELETE FROM points_ledger WHERE customer_id = " + customerId,
                "TRUNCATE points_ledger",
                "UPDATE points_accounts SET balance = 1000 WHERE customer_id = " + customerId)) {
            assertThatThrownBy(() -> jdbc.execute(statement)).as(statement).hasMessageContaining("is not allowed");
        }
        assertThatThrownBy(() -> give(-101)).isInstanceOf(DataIntegrityViolationException.class).hasMessageContaining("points_accounts_balance_check");
        assertThat(balance()).isEqualTo(100);

        ReservationResponse held = book(room, 0, null);
        assertThatThrownBy(() -> jdbc.update("UPDATE reservations SET points_used = 20001 WHERE id = ?", held.id()))
                .hasMessageContaining("reservations_points_used_check");
    }

    // ---- Who sees and does what ----

    @Test
    void customersSeeTheirOwnHistoryPageByPage() throws Exception {
        for (int i = 1; i <= 5; i++) give(i);
        send(GET, "/api/v1/me/points/history?size=2", customer, null).andExpect(status().isOk())
                .andExpect(jsonPath("$.content[0].points").value(5)).andExpect(jsonPath("$.content[1].points").value(4))
                .andExpect(jsonPath("$.content[0].reason").value("Test")).andExpect(jsonPath("$.content[0].adjustedBy").doesNotExist());
        Long fourth = jdbc.queryForObject("SELECT id FROM points_ledger WHERE customer_id = ? AND points = 2", Long.class, customerId);
        send(GET, "/api/v1/me/points/history?size=2&before=" + fourth, customer, null)
                .andExpect(jsonPath("$.content.length()").value(1)).andExpect(jsonPath("$.content[0].points").value(1))
                .andExpect(jsonPath("$.next").isEmpty());

        String other = jwtService.generateAccessToken("customer@hotel.com", "CUSTOMER", 0);
        send(GET, "/api/v1/me/points/history?size=50", other, null).andExpect(jsonPath("$.content[?(@.reason == 'Test')]").isEmpty());
    }

    @Test
    void onlyAdminsAdjustPointsAndReadOthersHistory() throws Exception {
        List<String> urls = List.of("/api/v1/admin/points?email=" + email, "/api/v1/admin/points/" + customerId + "/history");
        for (String token : List.of(customer, manager)) {
            for (String url : urls) send(GET, url, token, null).andExpect(status().isForbidden());
            adjust(token, 100, "Gift", "k").andExpect(status().isForbidden());
        }
        adjust(null, 100, "Gift", "k").andExpect(status().isUnauthorized());
        for (String token : List.of(admin, manager)) send(GET, "/api/v1/me/points", token, null).andExpect(status().isForbidden());
        for (String url : urls) send(GET, url, admin, null).andExpect(status().isOk());
        send(GET, "/api/v1/admin/points?email=manager@hotel.com", admin, null).andExpect(status().isNotFound());
        assertThat(entries()).isEmpty();
    }

    @Test
    void adjustmentsNeedAReasonAndRecordWhoMadeThem() throws Exception {
        adjust(admin, 100, "  ", "a").andExpect(status().isBadRequest());
        adjust(admin, 0, "Nothing", "a").andExpect(status().isBadRequest());
        adjust(admin, 100_001, "Typo", "a").andExpect(status().isBadRequest());
        adjust(admin, 100, "No key", null).andExpect(status().isBadRequest());
        adjust(admin, 300, "Broken shower", "a").andExpect(status().isOk()).andExpect(jsonPath("$.balance").value(300));
        adjust(admin, -500, "Too much", "b").andExpect(status().isConflict())
                .andExpect(jsonPath("$.message").value("This customer has only 300 points"));
        adjust(admin, -300, "Given by mistake", "c").andExpect(status().isOk()).andExpect(jsonPath("$.balance").value(0));

        send(GET, "/api/v1/admin/points/" + customerId + "/history", admin, null).andExpect(jsonPath("$.content.length()").value(2))
                .andExpect(jsonPath("$.content[1].reason").value("Broken shower"))
                .andExpect(jsonPath("$.content[1].adjustedByEmail").value("admin@hotel.com"));
    }

    @Test
    void aDoubleClickAdjustsOnce() throws Exception {
        String key = UUID.randomUUID().toString();
        List<Callable<Object>> clicks = new ArrayList<>();
        for (int i = 0; i < 6; i++) clicks.add(() -> adjust(admin, 500, "Gift", key).andReturn().getResponse().getStatus());
        assertThat(together(clicks)).containsOnly(200);
        assertThat(balance()).isEqualTo(500);
        adjust(admin, 400, "Gift", key).andExpect(status().isUnprocessableEntity());
    }

    // ----

    private ReservationResponse book(Long roomId, long points, String key) {
        return reservationService.book(new ReservationRequest(roomId, CHECK_IN, CHECK_IN.plusDays(2), 2, PaymentGateway.STRIPE, null, points), customerId, key);
    }

    private void pay(ReservationResponse r) {
        settlementService.settle(r.id(), Outcome.SUCCEEDED, "tx-" + r.id(), r.amountDue());
    }

    private ReservationResponse checkedIn(Long roomId, long points) {
        ReservationResponse stay = book(roomId, points, null);
        pay(stay);
        jdbc.update("UPDATE reservations SET status = 'CHECKED_IN' WHERE id = ?", stay.id());
        return stay;
    }

    private int checkOut(ReservationResponse r) throws Exception {
        return send(POST, "/api/v1/manager/hotels/" + hotel + "/reservations/" + r.id() + "/check-out", manager, null).andReturn().getResponse().getStatus();
    }

    private void letPaymentWindowPass(ReservationResponse r) {
        jdbc.update("UPDATE reservations SET expires_at = expires_at - interval '1 day' WHERE id = ?", r.id());
    }

    private void give(long points) {
        jdbc.update("""
                INSERT INTO points_ledger (customer_id, type, points, reason, adjusted_by, idempotency_key)
                VALUES (?, 'ADJUSTED', ?, 'Test', ?, ?)""", customerId, points, ADMIN_ID, UUID.randomUUID().toString());
    }

    private void earnedLongAgo(int paid, int months) {
        Long stay = insert("""
                INSERT INTO reservations (customer_id, hotel_id, room_id, check_in, check_out, guests, total_amount, status)
                VALUES (?, ?, ?, current_date, current_date + 1, 1, ?, 'CHECKED_OUT') RETURNING id""", customerId, hotel, room, paid);
        jdbc.update("""
                INSERT INTO points_ledger (customer_id, type, points, reservation_id, amount_paid, created_at)
                VALUES (?, 'EARNED', ?, ?, ?, now() - make_interval(months => ?))""", customerId, paid * 5, stay, paid, months);
    }

    private long balance() {
        return count("SELECT coalesce(sum(balance), 0) FROM points_accounts WHERE customer_id = ?", customerId);
    }

    private List<String> entries() {
        return jdbc.queryForList("SELECT type || ' ' || points FROM points_ledger WHERE customer_id = ? ORDER BY id", String.class, customerId);
    }

    private List<String> entriesOf(ReservationResponse r) {
        return jdbc.queryForList("SELECT type || ' ' || points FROM points_ledger WHERE reservation_id = ? ORDER BY id", String.class, r.id());
    }

    private static void assertRefused(Callable<?> call, String message) {
        assertThatThrownBy(call::call).isInstanceOf(BusinessException.class).hasMessageContaining(message);
    }

    private ResultActions tier() throws Exception {
        return send(GET, "/api/v1/me/points", customer, null).andExpect(status().isOk());
    }

    private ResultActions adjust(String token, long points, String reason, String key) throws Exception {
        var request = request(POST, "/api/v1/admin/points/" + customerId + "/adjustments").contentType(MediaType.APPLICATION_JSON)
                .content("{\"points\":%d,\"reason\":\"%s\"}".formatted(points, reason));
        if (token != null) request.header("Authorization", "Bearer " + token);
        if (key != null) request.header("Idempotency-Key", key.length() == 1 ? key + customerId : key);
        return mockMvc.perform(request);
    }

    private ResultActions send(HttpMethod method, String url, String token, String body) throws Exception {
        var request = request(method, url).header("Authorization", "Bearer " + token);
        if (body != null) request.contentType(MediaType.APPLICATION_JSON).content(body);
        return mockMvc.perform(request);
    }

    private Long room(String price) {
        return insert("INSERT INTO rooms (hotel_id, room_number, room_type, capacity, price) VALUES (?, ?, 'DELUXE', 2, ?) RETURNING id",
                hotel, UUID.randomUUID().toString().substring(0, 8), new BigDecimal(price));
    }

    private Long insert(String sql, Object... args) { return jdbc.queryForObject(sql, Long.class, args); }

    private long count(String sql, Object... args) { return jdbc.queryForObject(sql, Long.class, args); }

    /** Runs the tasks at the same moment; a task's result is its return value or the exception it threw. */
    private static List<Object> together(List<Callable<Object>> tasks) throws Exception {
        CyclicBarrier start = new CyclicBarrier(tasks.size());
        ExecutorService pool = Executors.newFixedThreadPool(tasks.size());
        try {
            List<Future<Object>> futures = new ArrayList<>();
            for (Callable<Object> task : tasks) {
                futures.add(pool.submit(() -> {
                    start.await(10, TimeUnit.SECONDS);
                    return task.call();
                }));
            }
            List<Object> results = new ArrayList<>();
            for (Future<Object> future : futures) {
                try {
                    results.add(future.get(60, TimeUnit.SECONDS));
                } catch (ExecutionException e) {
                    results.add(e.getCause());
                }
            }
            return results;
        } finally {
            pool.shutdownNow();
        }
    }
}
