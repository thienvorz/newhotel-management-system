package com.hotelreservation.flashsale;

import com.hotelreservation.AbstractIntegrationTest;
import com.hotelreservation.domain.RoomInventory;
import com.hotelreservation.domain.enums.PaymentGateway;
import com.hotelreservation.dto.flashsale.FlashSalePurchase;
import com.hotelreservation.dto.flashsale.QueueStatus;
import com.hotelreservation.dto.flashsale.QueueStatus.State;
import com.hotelreservation.dto.reservation.ReservationResponse;
import com.hotelreservation.event.EventPublisher;
import com.hotelreservation.exception.BusinessException;
import com.hotelreservation.exception.ResourceNotFoundException;
import com.hotelreservation.payment.PaymentWebhook.Outcome;
import com.hotelreservation.payment.SimulatedWebhookSender;
import com.hotelreservation.repository.RoomInventoryRepository;
import com.hotelreservation.security.JwtService;
import com.hotelreservation.service.PaymentSettlementService;
import com.hotelreservation.service.ReservationService;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.mock.mockito.MockBean;
import org.springframework.data.domain.Limit;
import org.springframework.data.redis.core.StringRedisTemplate;
import org.springframework.http.HttpMethod;
import org.springframework.http.MediaType;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.ResultActions;
import org.springframework.transaction.support.TransactionTemplate;

import java.math.BigDecimal;
import java.time.Instant;
import java.time.LocalDate;
import java.time.temporal.ChronoUnit;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.Callable;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.CyclicBarrier;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
import java.util.concurrent.TimeUnit;
import java.util.stream.Collectors;
import java.util.stream.LongStream;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.springframework.http.HttpMethod.DELETE;
import static org.springframework.http.HttpMethod.GET;
import static org.springframework.http.HttpMethod.POST;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.request;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

/** Payments never settle here: the webhook sender is a mock. */
@AutoConfigureMockMvc
class FlashSaleTest extends AbstractIntegrationTest {

    private static final LocalDate CHECK_IN = LocalDate.now().plusDays(30);
    private static final FlashSalePurchase PURCHASE = new FlashSalePurchase(2, PaymentGateway.STRIPE);

    @Autowired MockMvc mockMvc;
    @Autowired JwtService jwtService;
    @Autowired JdbcTemplate jdbc;
    @Autowired StringRedisTemplate redis;
    @Autowired FlashSaleService service;
    @Autowired FlashSaleQueue queue;
    @Autowired ReservationService reservationService;
    @Autowired PaymentSettlementService settlementService;
    @Autowired RoomInventoryRepository inventory;
    @Autowired TransactionTemplate transactionTemplate;
    @MockBean EventPublisher eventPublisher;
    @MockBean SimulatedWebhookSender webhookSender;

    private String manager;
    private Long hotel;

    @BeforeEach
    void createHotel() {
        manager = jwtService.generateAccessToken("manager@hotel.com", "HOTEL_MANAGER", 0);
        hotel = insert("INSERT INTO hotels (name, city, star_rating, manager_id) VALUES ('Flash', 'Hue', 3, 2) RETURNING id");
    }

    // ---- Managing sales ----

    @Test
    void roomsOnSaleCannotBeBookedAnyOtherWay() throws Exception {
        List<Long> rooms = rooms(2);
        create(rooms, "500", Instant.now().plusSeconds(60), Instant.now().plusSeconds(600)).andExpect(status().isOk())
                .andExpect(jsonPath("$.rooms").value(2)).andExpect(jsonPath("$.roomsLeft").value(2)).andExpect(jsonPath("$.hotelName").value("Flash"));

        bookOrdinarily(rooms.get(0), CHECK_IN.plusDays(1)).andExpect(status().isConflict());
        send(GET, "/api/v1/hotels/" + hotel + "/rooms?checkIn=" + CHECK_IN + "&checkOut=" + CHECK_IN.plusDays(1), null, null)
                .andExpect(jsonPath("$.length()").value(0));
        bookOrdinarily(rooms.get(0), CHECK_IN.plusDays(2)).andExpect(status().isOk()); // another night is not affected
    }

    @Test
    void aSaleTakesAllItsRoomsOrNone() throws Exception {
        List<Long> rooms = rooms(3);
        bookOrdinarily(rooms.get(2), CHECK_IN.plusDays(1)).andExpect(status().isOk());

        create(rooms, "500", Instant.now().plusSeconds(60), Instant.now().plusSeconds(600)).andExpect(status().isConflict());
        assertThat(count("SELECT count(*) FROM flash_sales WHERE hotel_id = ?", hotel)).isZero();
        bookOrdinarily(rooms.get(0), CHECK_IN).andExpect(status().isOk());
    }

    @Test
    void impossibleSalesAreRefused() throws Exception {
        List<Long> rooms = rooms(1);
        Instant start = Instant.now().plusSeconds(60), end = start.plusSeconds(600);
        create(rooms, "500", end, start).andExpect(status().isBadRequest());
        create(rooms, "500", start, start.plus(31, ChronoUnit.DAYS)).andExpect(status().isBadRequest()); // after guests arrive
        create(rooms, "1000", start, end).andExpect(status().isBadRequest());                            // the usual price
        create(List.of(), "500", start, end).andExpect(status().isBadRequest());
        create(List.of(rooms.get(0), 1L), "500", start, end).andExpect(status().isNotFound());           // another hotel's room
        Long suite = insert("INSERT INTO rooms (hotel_id, room_number, room_type, capacity, price) VALUES (?, 'S', 'SUITE', 2, 1000) RETURNING id", hotel);
        create(List.of(rooms.get(0), suite), "500", start, end).andExpect(status().isBadRequest());
    }

    @Test
    void onlyTheHotelsManagerRunsItsSales() throws Exception {
        Long rivalId = insert("INSERT INTO users (email, password, full_name, role) VALUES (?, 'x', 'Rival', 'HOTEL_MANAGER') RETURNING id", UUID.randomUUID() + "@x.com");
        String rival = jwtService.generateAccessToken(jdbc.queryForObject("SELECT email FROM users WHERE id = ?", String.class, rivalId), "HOTEL_MANAGER", 0);
        Long rivalHotel = insert("INSERT INTO hotels (name, city, star_rating, manager_id) VALUES ('Rival', 'Hue', 3, ?) RETURNING id", rivalId);
        Long sale = openSale(1);

        send(DELETE, sales(hotel) + "/" + sale, rival, null).andExpect(status().isForbidden());
        send(DELETE, sales(rivalHotel) + "/" + sale, rival, null).andExpect(status().isNotFound());
        send(GET, sales(hotel), rival, null).andExpect(status().isForbidden());
        send(GET, sales(hotel), token(customer()), null).andExpect(status().isForbidden());
        send(GET, sales(hotel), manager, null).andExpect(status().isOk()).andExpect(jsonPath("$.content[0].id").value(sale));
        send(GET, "/api/v1/flash-sales/" + sale, null, null).andExpect(status().isOk());
        send(GET, "/api/v1/flash-sales", null, null).andExpect(status().isOk());
    }

    @Test
    void endingASaleReleasesOnlyUnsoldRooms() throws Exception {
        Long sale = openSale(2);
        Long buyer = customer();
        Long waiting = customer();
        join(sale, buyer);
        service.admitNext();
        ReservationResponse bought = service.buy(sale, buyer, PURCHASE);
        String ticket = join(sale, waiting).ticket();

        send(DELETE, sales(hotel) + "/" + sale, manager, null).andExpect(status().isNoContent());
        send(GET, "/api/v1/flash-sales/" + sale + "/queue/" + ticket, null, null).andExpect(status().isNotFound());
        assertRefused(() -> service.join(sale, waiting), "This sale is over");

        service.releaseUnsold(Instant.now().plusSeconds(1));
        assertThat(count("SELECT count(*) FROM room_inventory WHERE flash_sale_id = ? AND booked", sale)).isEqualTo(2); // both nights sold
        Long unsold = insert("SELECT id FROM rooms WHERE hotel_id = ? AND id <> ?", hotel, bought.roomId());
        bookOrdinarily(unsold, CHECK_IN).andExpect(status().isOk());
        bookOrdinarily(bought.roomId(), CHECK_IN).andExpect(status().isConflict());

        // Once the sale is over, a cancelled room goes on ordinary sale too.
        reservationService.cancel(bought.id(), buyer);
        bookOrdinarily(bought.roomId(), CHECK_IN).andExpect(status().isOk());
    }

    // ---- The queue ----

    @Test
    void customersGoThroughTheQueueToARoom() throws Exception {
        Long sale = openSale(1);
        String first = token(customer());
        String second = token(customer());
        String url = "/api/v1/flash-sales/" + sale;

        String ticket = join(sale, first);
        assertThat(join(sale, first)).isEqualTo(ticket); // joining again keeps the place
        String secondTicket = join(sale, second);
        send(GET, url + "/queue/" + secondTicket, null, null).andExpect(status().isOk())
                .andExpect(jsonPath("$.state").value("WAITING")).andExpect(jsonPath("$.ahead").value(1));
        send(POST, url + "/reservations", first, "{\"guests\":2,\"gateway\":\"STRIPE\"}").andExpect(status().isConflict())
                .andExpect(jsonPath("$.message").value("It is not your turn in the queue"));

        service.admitNext();
        // An expired token must not stop anyone from asking for their place.
        send(GET, url + "/queue/" + ticket, "expired", null).andExpect(status().isOk())
                .andExpect(jsonPath("$.state").value("ADMITTED")).andExpect(jsonPath("$.roomsLeft").value(1));
        send(POST, url + "/reservations", first, "{\"guests\":3,\"gateway\":\"STRIPE\"}").andExpect(status().isBadRequest());
        send(POST, url + "/reservations", first, "{\"guests\":2,\"gateway\":\"STRIPE\"}").andExpect(status().isOk())
                .andExpect(jsonPath("$.status").value("PAYMENT_PENDING")).andExpect(jsonPath("$.totalAmount").value(1000)); // 2 nights at 500

        service.admitNext();
        send(GET, url + "/queue/" + secondTicket, null, null)
                .andExpect(jsonPath("$.state").value("WAITING")).andExpect(jsonPath("$.ahead").value(0)).andExpect(jsonPath("$.roomsLeft").value(0));
        send(POST, url + "/queue", first, null).andExpect(status().isConflict()); // has a room
        send(POST, url + "/queue", null, null).andExpect(status().isUnauthorized());
        send(GET, url + "/queue/unknown", null, null).andExpect(status().isNotFound());
    }

    /** The price is low already: points can't lower it further, but the stay earns some. */
    @Test
    void aRoomFromASaleTakesNoPointsButEarnsThem() throws Exception {
        Long sale = openSale(1);
        Long customer = customer();
        jdbc.update("""
                INSERT INTO points_ledger (customer_id, type, points, reason, adjusted_by, idempotency_key)
                VALUES (?, 'ADJUSTED', 700, 'Test', 1, ?)""", customer, UUID.randomUUID().toString());
        join(sale, customer);
        service.admitNext();
        send(POST, "/api/v1/flash-sales/" + sale + "/reservations", token(customer), "{\"guests\":2,\"gateway\":\"STRIPE\",\"points\":500}")
                .andExpect(status().isOk()).andExpect(jsonPath("$.pointsUsed").value(0)).andExpect(jsonPath("$.amountDue").value(1000));

        Long booking = jdbc.queryForObject("SELECT id FROM reservations WHERE flash_sale_id = ?", Long.class, sale);
        settlementService.settle(booking, Outcome.SUCCEEDED, "tx", new BigDecimal("1000"));
        jdbc.update("UPDATE reservations SET status = 'CHECKED_IN' WHERE id = ?", booking);
        send(POST, "/api/v1/manager/hotels/" + hotel + "/reservations/" + booking + "/check-out", manager, null).andExpect(status().isOk());
        assertThat(count("SELECT balance FROM points_accounts WHERE customer_id = ?", customer)).isEqualTo(5_700);
    }

    @Test
    void arrivingEarlyGivesNoAdvantage() {
        Long sale = sale(3, Instant.now().plusSeconds(300), Instant.now().plusSeconds(600));
        List<Long> arrivals = customers(200);
        for (Long customer : arrivals) {
            QueueStatus status = join(sale, customer);
            assertThat(status.state()).isEqualTo(State.LOBBY);
            assertThat(status.ahead()).isNull();
        }
        service.admitNext();
        assertThat(admitted(sale, arrivals)).isEmpty();

        // The draw: the average place of the first hundred arrivals should be near the middle, 99.5 (deviation 4).
        List<String> line = new ArrayList<>(redis.opsForZSet().range("flash:{" + sale + "}:waiting", 0, -1));
        Map<Object, Object> tickets = redis.opsForHash().entries("flash:{" + sale + "}:customers");
        double average = arrivals.subList(0, 100).stream().mapToInt(c -> line.indexOf(tickets.get(c.toString()))).average().orElseThrow();
        assertThat(average).isBetween(70.0, 130.0);
    }

    @Test
    void theQueueOpensShortlyBeforeTheSale() {
        Long sale = sale(1, Instant.now().plusSeconds(3600), Instant.now().plusSeconds(7200));
        assertRefused(() -> service.join(sale, customer()), "The queue opens 10 minutes before the sale");
    }

    @Test
    void aFreedRoomGoesToTheNextInLine() {
        Long sale = openSale(1);
        List<Long> line = customers(3);
        line.forEach(c -> join(sale, c));
        service.admitNext();
        ReservationResponse first = service.buy(sale, line.get(0), PURCHASE);
        service.admitNext();
        assertThat(admitted(sale, line)).isEmpty();

        jdbc.update("UPDATE reservations SET expires_at = now() at time zone 'utc' - interval '1 second' WHERE id = ?", first.id());
        assertThat(reservationService.expire(first.id())).isTrue(); // never paid
        service.admitNext();
        assertThat(admitted(sale, line)).containsExactly(line.get(1));
        assertThat(service.buy(sale, line.get(1), PURCHASE).roomId()).isEqualTo(first.roomId());
        join(sale, line.get(0)); // may try again, at the back
    }

    @Test
    void unusedTurnsAndAbsentCustomersDoNotHoldUpTheLine() {
        Long sale = openSale(1);
        List<Long> line = customers(3);
        List<String> tickets = line.stream().map(c -> join(sale, c).ticket()).toList();
        String keys = "flash:{" + sale + "}:";
        service.admitNext();
        redis.opsForZSet().add(keys + "active", tickets.get(0), System.currentTimeMillis() - 30_000);  // did not buy in time
        redis.opsForZSet().add(keys + "seen", tickets.get(1), System.currentTimeMillis() - 60_000);    // closed the page

        assertRefused(() -> service.buy(sale, line.get(0), PURCHASE), "It is not your turn in the queue");
        service.admitNext();
        assertThat(admitted(sale, line)).containsExactly(line.get(2));
        assertThatThrownBy(() -> queue.status(sale, tickets.get(1))).isInstanceOf(ResourceNotFoundException.class);
    }

    // ---- Races ----

    /** Three instances admit at once while customers buy. Everyone who is let in must get a room. */
    @Test
    void everyAdmittedCustomerGetsExactlyOneRoom() throws Exception {
        int rooms = 20;
        Long sale = openSale(rooms);
        List<Long> crowd = customers(120);
        crowd.forEach(c -> join(sale, c));

        List<Long> sold = new ArrayList<>();
        Map<Long, Long> owners = new HashMap<>();
        for (int round = 0; round < 10 && sold.size() < rooms; round++) {
            List<Callable<ReservationResponse>> work = new ArrayList<>();
            for (int i = 0; i < 3; i++) work.add(() -> { service.admitNext(); return null; });
            for (Long customer : admitted(sale, crowd)) {
                for (int click = 0; click < 2; click++) work.add(() -> service.buy(sale, customer, PURCHASE));
            }
            for (ReservationResponse r : together(work)) { // throws if anyone was turned away
                if (r == null) continue;
                Long known = owners.put(r.customerId(), r.id());
                if (known == null) sold.add(r.roomId());
                else assertThat(r.id()).as("double click").isEqualTo(known);
            }
            assertThat(queue.snapshot(sale).active()).isLessThanOrEqualTo(rooms - sold.size());
        }

        assertThat(sold).hasSize(rooms).doesNotHaveDuplicates();
        assertThat(count("SELECT count(*) FROM reservations WHERE flash_sale_id = ?", sale)).isEqualTo(rooms);
        assertThat(count("SELECT count(*) FROM room_inventory WHERE flash_sale_id = ? AND reservation_id IS NOT NULL", sale)).isEqualTo(rooms * 2);
        assertThat(owners.keySet()).isEqualTo(new HashSet<>(crowd.subList(0, rooms))); // first come, first served
    }

    /** A slow purchase must not make the others wait for its room. */
    @Test
    void buyersDoNotWaitForEachOther() {
        Long sale = openSale(2);
        List<Long> buyers = customers(2);
        buyers.forEach(c -> join(sale, c));
        service.admitNext();
        transactionTemplate.executeWithoutResult(slow -> {
            List<Long> locked = inventory.lockUnsold(sale, CHECK_IN, Limit.of(1)).stream().map(RoomInventory::getRoomId).toList();
            ReservationResponse other = CompletableFuture.supplyAsync(() -> service.buy(sale, buyers.get(0), PURCHASE)).orTimeout(10, TimeUnit.SECONDS).join();
            assertThat(locked).hasSize(1).doesNotContain(other.roomId());
        });
    }

    /** What the database guarantees when the queue fails at its job and lets everyone in. */
    @Test
    void theDatabaseNeverOversells() throws Exception {
        Long sale = openSale(5);
        List<Long> crowd = customers(40);
        crowd.forEach(c -> join(sale, c));
        queue.admit(sale, queue.snapshot(sale), 40, 5);

        List<Callable<ReservationResponse>> work = crowd.stream().<Callable<ReservationResponse>>map(c -> () -> {
            try {
                return service.buy(sale, c, PURCHASE);
            } catch (BusinessException e) {
                assertThat(e.getMessage()).startsWith("No room is left right now");
                return null;
            }
        }).toList();
        assertThat(together(work).stream().filter(r -> r != null).map(ReservationResponse::roomId)).hasSize(5).doesNotHaveDuplicates();
    }

    /** Only one of several instances that counted at the same time may act on it. */
    @Test
    void anOutdatedCountAdmitsNobody() {
        Long sale = openSale(1);
        customers(5).forEach(c -> join(sale, c));
        FlashSaleQueue.Snapshot seenByBoth = queue.snapshot(sale);
        assertThat(queue.admit(sale, seenByBoth, 1, 1)).isEqualTo(1);
        assertThat(queue.admit(sale, seenByBoth, 1, 1)).isZero();
    }

    // ---- Helpers ----

    private static <T> List<T> together(List<Callable<T>> work) throws Exception {
        CyclicBarrier start = new CyclicBarrier(work.size());
        try (ExecutorService pool = Executors.newFixedThreadPool(work.size())) {
            List<Future<T>> futures = work.stream().map(w -> pool.submit(() -> { start.await(); return w.call(); })).toList();
            List<T> results = new ArrayList<>();
            for (Future<T> f : futures) results.add(f.get());
            return results;
        }
    }

    private void assertRefused(org.assertj.core.api.ThrowableAssert.ThrowingCallable call, String message) {
        assertThatThrownBy(call).isInstanceOf(BusinessException.class).hasMessage(message);
    }

    private List<Long> admitted(Long sale, List<Long> customers) {
        Map<Object, Object> tickets = redis.opsForHash().entries("flash:{" + sale + "}:customers");
        return customers.stream().filter(c -> tickets.containsKey(c.toString()))
                .filter(c -> queue.isTurnOf(sale, c)).collect(Collectors.toList());
    }

    private QueueStatus join(Long sale, Long customer) {
        return service.join(sale, customer);
    }

    private String join(Long sale, String token) throws Exception {
        String body = send(POST, "/api/v1/flash-sales/" + sale + "/queue", token, null).andExpect(status().isOk())
                .andReturn().getResponse().getContentAsString();
        return com.jayway.jsonpath.JsonPath.read(body, "$.ticket");
    }

    private Long openSale(int rooms) {
        return sale(rooms, Instant.now().minusSeconds(1), Instant.now().plusSeconds(600));
    }

    /** Two nights at 500. Written directly, as the API refuses sales that have already begun. */
    private Long sale(int rooms, Instant start, Instant end) {
        Long sale = insert("INSERT INTO flash_sales (hotel_id, name, room_type, capacity, rooms, check_in, check_out, price, starts_at, ends_at) "
                        + "VALUES (?, 'Sale', 'STANDARD', 2, ?, ?, ?, 500, ?::timestamptz at time zone 'utc', ?::timestamptz at time zone 'utc') RETURNING id",
                hotel, rooms, CHECK_IN, CHECK_IN.plusDays(2), start.toString(), end.toString());
        for (Long room : rooms(rooms)) {
            for (int night = 0; night < 2; night++) {
                jdbc.update("INSERT INTO room_inventory (room_id, stay_date, booked, flash_sale_id) VALUES (?, ?, true, ?)", room, CHECK_IN.plusDays(night), sale);
            }
        }
        return sale;
    }

    private ResultActions create(List<Long> rooms, String price, Instant start, Instant end) throws Exception {
        return send(POST, sales(hotel), manager, """
                {"name":"Summer","roomIds":%s,"checkIn":"%s","checkOut":"%s","price":%s,"startsAt":"%s","endsAt":"%s"}"""
                .formatted(rooms, CHECK_IN, CHECK_IN.plusDays(2), price, start, end));
    }

    private static String sales(Long hotelId) {
        return "/api/v1/manager/hotels/" + hotelId + "/flash-sales";
    }

    private ResultActions bookOrdinarily(Long room, LocalDate night) throws Exception {
        return send(POST, "/api/v1/reservations", token(3L), """
                {"roomId":%d,"checkIn":"%s","checkOut":"%s","guests":2,"gateway":"STRIPE"}""".formatted(room, night, night.plusDays(1)));
    }

    private ResultActions send(HttpMethod method, String url, String token, String body) throws Exception {
        var req = request(method, url);
        if (token != null) req.header("Authorization", "Bearer " + token);
        if (body != null) req.contentType(MediaType.APPLICATION_JSON).content(body);
        return mockMvc.perform(req);
    }

    private List<Long> rooms(int count) {
        return LongStream.range(0, count).mapToObj(i -> insert("INSERT INTO rooms (hotel_id, room_number, room_type, capacity, price) "
                + "VALUES (?, ?, 'STANDARD', 2, 1000) RETURNING id", hotel, UUID.randomUUID().toString().substring(0, 20))).toList();
    }

    private Long customer() {
        return insert("INSERT INTO users (email, password, full_name, role) VALUES (?, 'not-a-login', 'Buyer', 'CUSTOMER') RETURNING id", UUID.randomUUID() + "@buyer.com");
    }

    private List<Long> customers(int count) {
        return LongStream.range(0, count).mapToObj(i -> customer()).toList();
    }

    private String token(Long customer) {
        return jwtService.generateAccessToken(jdbc.queryForObject("SELECT email FROM users WHERE id = ?", String.class, customer), "CUSTOMER", 0);
    }

    private long count(String sql, Object... args) {
        return jdbc.queryForObject(sql, Long.class, args);
    }

    private Long insert(String sql, Object... args) {
        return jdbc.queryForObject(sql, Long.class, args);
    }
}
