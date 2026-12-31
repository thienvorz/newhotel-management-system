package com.hotelreservation.service;

import com.hotelreservation.AbstractIntegrationTest;
import com.hotelreservation.domain.enums.RoomType;
import com.hotelreservation.dto.PageResponse;
import com.hotelreservation.dto.search.HotelSearchRequest;
import com.hotelreservation.dto.search.HotelSearchResult;
import com.hotelreservation.exception.BusinessException;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.data.domain.PageRequest;
import org.springframework.data.domain.Sort;
import org.springframework.http.MediaType;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.web.servlet.MockMvc;

import java.math.BigDecimal;
import java.time.LocalDate;
import java.util.List;
import java.util.Set;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

@AutoConfigureMockMvc
class HotelSearchTest extends AbstractIntegrationTest {

    private static final LocalDate FRIDAY = LocalDate.of(2030, 3, 1);
    private static final PageRequest FIRST_PAGE = PageRequest.of(0, 20);

    @Autowired MockMvc mockMvc;
    @Autowired SearchService searchService;
    @Autowired JdbcTemplate jdbc;

    /** A new city per test keeps results separate from other tests and from cached searches. */
    private String city;
    private Long grand; // 5 stars: standard for 2 at 1000, suite for 4 at 5000
    private Long budget; // 3 stars: standard for 2 at 500

    @BeforeEach
    void createHotels() {
        city = "Town " + UUID.randomUUID();
        grand = hotel("Grand", 5, 1, 2);
        budget = hotel("Budget", 3, 1);
    }

    @Test
    void roomsBookedOnAnyNightOfTheStayAreLeftOut() {
        Long standard = room(grand, "1", RoomType.STANDARD, 2, 1000);
        room(grand, "2", RoomType.SUITE, 4, 5000);
        Long only = room(budget, "1", RoomType.STANDARD, 2, 500);
        bookNight(standard, FRIDAY.plusDays(1));
        bookNight(only, FRIDAY);

        // Fri-Sun: Grand has only its suite left, Budget has nothing.
        assertThat(search(stay(FRIDAY, FRIDAY.plusDays(2))).content()).singleElement().satisfies(h -> {
            assertThat(h.id()).isEqualTo(grand);
            assertThat(h.availableRooms()).isEqualTo(1);
            assertThat(h.fromPrice()).isEqualByComparingTo("5000");
            assertThat(h.amenityIds()).containsExactlyInAnyOrder(1L, 2L);
        });
    }

    @Test
    void checkoutDayMayBeBookedByTheNextGuest() {
        Long only = room(budget, "1", RoomType.STANDARD, 2, 500);
        bookNight(only, FRIDAY);

        assertThat(search(stay(FRIDAY.minusDays(1), FRIDAY)).content()).hasSize(1);
        assertThat(search(stay(FRIDAY.plusDays(1), FRIDAY.plusDays(2))).content()).hasSize(1);
        assertThat(search(stay(FRIDAY, FRIDAY.plusDays(1))).content()).isEmpty();
    }

    @Test
    void releasedNightsAreFreeAgain() {
        Long only = room(budget, "1", RoomType.STANDARD, 2, 500);
        jdbc.update("INSERT INTO room_inventory (room_id, stay_date, booked) VALUES (?, ?, false)", only, FRIDAY);

        assertThat(search(stay(FRIDAY, FRIDAY.plusDays(1))).content()).hasSize(1);
    }

    @Test
    void filtersApplyToTheSameRoom() {
        room(grand, "1", RoomType.STANDARD, 2, 1000);
        room(grand, "2", RoomType.SUITE, 4, 5000);
        room(budget, "1", RoomType.STANDARD, 2, 500);

        assertThat(names(new HotelSearchRequest(city, null, null, 4, null, null, null, null, null))).containsExactly("Grand");
        assertThat(names(new HotelSearchRequest(city, null, null, null, null, new BigDecimal("600"), null, null, null))).containsExactly("Budget");
        assertThat(names(new HotelSearchRequest(city, null, null, null, null, null, 4, null, null))).containsExactly("Grand");
        assertThat(names(new HotelSearchRequest(city, null, null, null, null, null, null, Set.of(1L, 2L), null))).containsExactly("Grand");
        assertThat(names(new HotelSearchRequest(city, null, null, null, null, null, null, Set.of(1L), null))).containsExactly("Grand", "Budget");
        // Grand has a room for 4 and a room under 2000, but not one room that is both.
        assertThat(names(new HotelSearchRequest(city, null, null, 4, null, new BigDecimal("2000"), null, null, null))).isEmpty();
        assertThat(names(new HotelSearchRequest("  " + city.toUpperCase(), null, null, null, null, null, null, null, RoomType.SUITE))).containsExactly("Grand");
    }

    @Test
    void hotelsAndRoomsThatCannotBeBookedAreHidden() {
        room(grand, "1", RoomType.STANDARD, 2, 1000);
        Long broken = room(budget, "1", RoomType.STANDARD, 2, 500);
        jdbc.update("UPDATE hotels SET active = false WHERE id = ?", grand);
        jdbc.update("UPDATE rooms SET status = 'MAINTENANCE' WHERE id = ?", broken);

        assertThat(names(any())).isEmpty();
    }

    @Test
    void sortsAndPages() {
        room(grand, "1", RoomType.STANDARD, 2, 1000);
        room(budget, "1", RoomType.STANDARD, 2, 500);

        assertThat(names(any())).containsExactly("Grand", "Budget");
        PageRequest cheapestFirst = PageRequest.of(0, 1, Sort.by("price"));
        PageResponse<HotelSearchResult> first = searchService.search(any(), cheapestFirst);
        assertThat(first.content()).extracting(HotelSearchResult::name).containsExactly("Budget");
        assertThat(first.totalElements()).isEqualTo(2);
        assertThat(first.last()).isFalse();
        PageResponse<HotelSearchResult> second = searchService.search(any(), cheapestFirst.next());
        assertThat(second.content()).extracting(HotelSearchResult::name).containsExactly("Grand");
        assertThat(second.last()).isTrue();
        PageResponse<HotelSearchResult> beyond = searchService.search(any(), PageRequest.of(9, 1));
        assertThat(beyond.content()).isEmpty();
        assertThat(beyond.totalElements()).isEqualTo(2);
    }

    @Test
    void rejectsImpossibleRequests() {
        assertThatThrownBy(() -> search(stay(FRIDAY, null))).isInstanceOf(BusinessException.class);
        assertThatThrownBy(() -> search(stay(FRIDAY, FRIDAY))).isInstanceOf(BusinessException.class);
        assertThatThrownBy(() -> search(stay(FRIDAY, FRIDAY.plusDays(31)))).isInstanceOf(BusinessException.class);
        assertThatThrownBy(() -> searchService.search(any(), PageRequest.of(0, 20, Sort.by("manager.password"))))
                .isInstanceOf(BusinessException.class);
    }

    @Test
    void visitorsCanSearchAndListFreeRoomsOverHttp() throws Exception {
        Long booked = room(grand, "1", RoomType.STANDARD, 2, 1000);
        Long free = room(grand, "2", RoomType.SUITE, 4, 5000);
        bookNight(booked, FRIDAY);

        mockMvc.perform(post("/api/v1/hotels/search").contentType(MediaType.APPLICATION_JSON).content("""
                        {"city":"%s","checkIn":"%s","checkOut":"%s"}""".formatted(city, FRIDAY, FRIDAY.plusDays(1))))
                .andExpect(status().isOk()).andExpect(jsonPath("$.content[0].availableRooms").value(1));
        mockMvc.perform(get("/api/v1/hotels/" + grand + "/rooms").param("checkIn", FRIDAY.toString()).param("checkOut", FRIDAY.plusDays(1).toString()))
                .andExpect(status().isOk()).andExpect(jsonPath("$.length()").value(1)).andExpect(jsonPath("$[0].id").value(free));
    }

    private HotelSearchRequest any() {
        return new HotelSearchRequest(city, null, null, null, null, null, null, null, null);
    }

    private HotelSearchRequest stay(LocalDate checkIn, LocalDate checkOut) {
        return new HotelSearchRequest(city, checkIn, checkOut, null, null, null, null, null, null);
    }

    private PageResponse<HotelSearchResult> search(HotelSearchRequest request) {
        return searchService.search(request, FIRST_PAGE);
    }

    private List<String> names(HotelSearchRequest request) {
        return search(request).content().stream().map(HotelSearchResult::name).toList();
    }

    private Long hotel(String name, int stars, long... amenities) {
        Long id = jdbc.queryForObject("INSERT INTO hotels (name, city, star_rating, manager_id) VALUES (?, ?, ?, 2) RETURNING id",
                Long.class, name, city, stars);
        for (long amenity : amenities) jdbc.update("INSERT INTO hotel_amenities VALUES (?, ?)", id, amenity);
        return id;
    }

    private Long room(Long hotelId, String number, RoomType type, int capacity, int price) {
        return jdbc.queryForObject("INSERT INTO rooms (hotel_id, room_number, room_type, capacity, price) VALUES (?, ?, ?, ?, ?) RETURNING id",
                Long.class, hotelId, number, type.name(), capacity, price);
    }

    private void bookNight(Long roomId, LocalDate night) {
        jdbc.update("INSERT INTO room_inventory (room_id, stay_date, booked) VALUES (?, ?, true)", roomId, night);
    }
}
