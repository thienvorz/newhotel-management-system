package com.hotelreservation.controller;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.hotelreservation.AbstractIntegrationTest;
import com.hotelreservation.scheduler.CleanupJob;
import com.hotelreservation.security.JwtService;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.http.MediaType;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.mock.web.MockMultipartFile;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.ResultActions;
import org.springframework.test.web.servlet.request.MockHttpServletRequestBuilder;

import javax.imageio.ImageIO;
import java.awt.image.BufferedImage;
import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.util.ArrayList;
import java.util.Collections;
import java.util.List;
import java.util.UUID;
import java.util.concurrent.Callable;
import java.util.concurrent.Executors;
import java.util.stream.Collectors;
import java.util.stream.IntStream;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.delete;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.multipart;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

@AutoConfigureMockMvc
class HotelPhotosTest extends AbstractIntegrationTest {

    private static final byte[] NOT_A_PHOTO = "<script>alert(1)</script>".getBytes();

    @Autowired MockMvc mockMvc;
    @Autowired ObjectMapper objectMapper;
    @Autowired JwtService jwtService;
    @Autowired JdbcTemplate jdbc;
    @Autowired CleanupJob cleanupJob;

    private final String city = "City " + UUID.randomUUID();
    private String owner;
    private Long hotel;

    @BeforeEach
    void createHotel() {
        owner = manager();
        hotel = jdbc.queryForObject("INSERT INTO hotels (name, city, star_rating, manager_id) "
                + "VALUES ('Inn', ?, 3, (SELECT max(id) FROM users)) RETURNING id", Long.class, city);
        jdbc.update("INSERT INTO rooms (hotel_id, room_number, room_type, capacity, price) VALUES (?, '101', 'STANDARD', 10, 1000)", hotel);
    }

    @Test
    void photosKeepTheirProportionsInEveryWidth() throws Exception {
        JsonNode photo = json(upload(owner, photo(2000, 1000)).andExpect(status().isOk())).at("/photos/0");
        assertThat(photo.get("width").asInt()).isEqualTo(1600);
        assertThat(photo.get("height").asInt()).isEqualTo(800);
        assertThat(photo.get("widths").toString()).isEqualTo("[480,960,1600]");
        for (JsonNode width : photo.get("widths")) {
            BufferedImage file = ImageIO.read(new ByteArrayInputStream(image(photo.get("id").asText(), width.asInt())
                    .andExpect(status().isOk()).andReturn().getResponse().getContentAsByteArray()));
            assertThat(file.getWidth()).isEqualTo(width.asInt());
            assertThat(file.getHeight()).isEqualTo(width.asInt() / 2);
        }
    }

    @Test
    void guestsSeeThePhotosInOrderAndTheCoverInTheSearch() throws Exception {
        search(1).andExpect(jsonPath("$.content[0].coverPhoto").isEmpty());
        String a = add(), b = add(), c = add();
        assertThat(shown()).containsExactly(a, b, c);

        reorder(owner, 3, c, a, b).andExpect(status().isOk()).andExpect(jsonPath("$.version").value(4));
        assertThat(shown()).containsExactly(c, a, b);
        search(2).andExpect(jsonPath("$.content[0].coverPhoto.id").value(c)).andExpect(jsonPath("$.content[0].coverPhoto.widths[0]").value(300));

        remove(owner, c).andExpect(status().isOk());
        remove(owner, c).andExpect(status().isNotFound());
        assertThat(shown()).containsExactly(a, b);
        search(3).andExpect(jsonPath("$.content[0].coverPhoto.id").value(a));
        assertThat(add()).isEqualTo(shown().get(2));
    }

    @Test
    void anOrderMadeFromOutdatedPhotosIsRefused() throws Exception {
        String a = add(), b = add();
        reorder(owner, 2, b, a).andExpect(status().isOk());
        reorder(owner, 2, a, b).andExpect(status().isConflict()); // would undo what someone else just did
        add();
        reorder(owner, 3, a, b).andExpect(status().isConflict());
        assertThat(shown()).startsWith(b, a).hasSize(3);

        long version = jdbc.queryForObject("SELECT photos_version FROM hotels WHERE id = ?", Long.class, hotel);
        assertThat(version).isEqualTo(4); // refused requests don't count
        reorder(owner, version, a, b).andExpect(status().isBadRequest());
        reorder(owner, version, a, b, b).andExpect(status().isBadRequest());
        reorder(owner, version, a, b, UUID.randomUUID().toString()).andExpect(status().isBadRequest());
        assertThat(shown()).startsWith(b, a);
    }

    /** Ten uploads at once into the last three places, one of them broken. */
    @Test
    void theLimitHoldsForSimultaneousUploadsAndABadPhotoHarmsNoOther() throws Exception {
        for (int i = 1; i <= 17; i++) {
            UUID id = UUID.randomUUID();
            jdbc.update("INSERT INTO images (id) VALUES (?)", id);
            jdbc.update("INSERT INTO hotel_photos VALUES (?, ?, ?, 100, 100)", id, hotel, i);
        }
        byte[] good = photo(300, 200);
        List<Callable<Integer>> uploads = IntStream.range(0, 10).<Callable<Integer>>mapToObj(n ->
                () -> upload(owner, n == 4 ? NOT_A_PHOTO : good).andReturn().getResponse().getStatus()).toList();
        List<Integer> answers;
        try (var threads = Executors.newFixedThreadPool(uploads.size())) {
            answers = threads.invokeAll(uploads).stream().map(f -> f.resultNow()).toList();
        }

        assertThat(Collections.frequency(answers, 200)).isEqualTo(3);
        assertThat(answers).containsOnly(200, 400, 409); // the broken one may also have come too late
        assertThat(shown()).hasSize(20).doesNotHaveDuplicates();
        upload(owner, good).andExpect(status().isConflict());
    }

    @Test
    void onlyTheHotelsManagerAndAdminsChangePhotos() throws Exception {
        String a = add(), b = add();
        long images = jdbc.queryForObject("SELECT count(*) FROM images", Long.class);
        for (String stranger : List.of(manager(), jwtService.generateAccessToken("customer@hotel.com", "CUSTOMER", 0))) {
            upload(stranger, photo(300, 200)).andExpect(status().isForbidden());
            remove(stranger, a).andExpect(status().isForbidden());
            reorder(stranger, 2, b, a).andExpect(status().isForbidden());
        }
        mockMvc.perform(multipart(url()).file(new MockMultipartFile("file", photo(300, 200)))).andExpect(status().isUnauthorized());
        assertThat(shown()).containsExactly(a, b);
        assertThat(jdbc.queryForObject("SELECT count(*) FROM images", Long.class)).isEqualTo(images); // refused before storing anything

        String admin = jwtService.generateAccessToken("admin@hotel.com", "ADMIN", 0);
        reorder(admin, 2, b, a).andExpect(status().isOk());
        remove(admin, a).andExpect(status().isOk());

        // Someone else's photo can't be reached through your own hotel, and a closed hotel can't be changed.
        String rivalsPhoto = shown().get(0);
        String rival = manager();
        Long rivalHotel = jdbc.queryForObject("INSERT INTO hotels (name, city, star_rating, manager_id) "
                + "VALUES ('Other', 'Hue', 3, (SELECT max(id) FROM users)) RETURNING id", Long.class);
        mockMvc.perform(auth(delete("/api/v1/hotels/{h}/photos/{p}", rivalHotel, rivalsPhoto), rival)).andExpect(status().isNotFound());
        jdbc.update("UPDATE hotels SET active = false WHERE id = ?", hotel);
        upload(owner, photo(300, 200)).andExpect(status().isNotFound());
        remove(owner, rivalsPhoto).andExpect(status().isNotFound());
    }

    @Test
    void cleanupDeletesRemovedPhotosButKeepsThoseOfHotelsOpenOrClosed() throws Exception {
        String kept = add(), removed = add();
        remove(owner, removed).andExpect(status().isOk());
        jdbc.update("UPDATE images SET created_at = now() - interval '2 hours' WHERE id::text IN (?, ?)", kept, removed);

        cleanupJob.deleteUnusedPhotos();
        image(removed, 300).andExpect(status().isNotFound());
        image(kept, 300).andExpect(status().isOk());

        jdbc.update("UPDATE hotels SET active = false WHERE id = ?", hotel); // it may be opened again
        cleanupJob.deleteUnusedPhotos();
        image(kept, 300).andExpect(status().isOk());
        assertThat(jdbc.queryForList("SELECT id::text FROM images WHERE id::text IN (?, ?)", String.class, kept, removed)).containsExactly(kept);
    }

    private String url() { return "/api/v1/hotels/" + hotel + "/photos"; }

    /** Adds a photo 300 pixels wide and returns its id. */
    private String add() throws Exception {
        JsonNode photos = json(upload(owner, photo(300, 200)).andExpect(status().isOk())).get("photos");
        return photos.get(photos.size() - 1).get("id").asText();
    }

    private ResultActions upload(String token, byte[] content) throws Exception {
        return mockMvc.perform(auth(multipart(url()).file(new MockMultipartFile("file", "a.jpg", "image/jpeg", content)), token));
    }

    private ResultActions remove(String token, String photo) throws Exception {
        return mockMvc.perform(auth(delete(url() + "/" + photo), token));
    }

    private ResultActions reorder(String token, long version, String... photos) throws Exception {
        String ids = List.of(photos).stream().map(id -> '"' + id + '"').collect(Collectors.joining(","));
        return mockMvc.perform(auth(put(url() + "/order"), token).contentType(MediaType.APPLICATION_JSON)
                .content("{\"version\":%d,\"photoIds\":[%s]}".formatted(version, ids)));
    }

    /** The ids a guest gets, in order. */
    private List<String> shown() throws Exception {
        List<String> ids = new ArrayList<>();
        json(mockMvc.perform(get("/api/v1/hotels/" + hotel)).andExpect(status().isOk())).get("photos").forEach(p -> ids.add(p.get("id").asText()));
        return ids;
    }

    /** Another number of guests each time, or the answer would come from the cache. */
    private ResultActions search(int guests) throws Exception {
        return mockMvc.perform(post("/api/v1/hotels/search").contentType(MediaType.APPLICATION_JSON)
                .content("{\"city\":\"%s\",\"guests\":%d}".formatted(city, guests))).andExpect(status().isOk());
    }

    private ResultActions image(String id, int width) throws Exception {
        return mockMvc.perform(get("/api/v1/images/{id}/{width}.jpg", id, width));
    }

    private static byte[] photo(int width, int height) throws Exception {
        ByteArrayOutputStream out = new ByteArrayOutputStream();
        ImageIO.write(new BufferedImage(width, height, BufferedImage.TYPE_INT_RGB), "jpeg", out);
        return out.toByteArray();
    }

    private String manager() {
        String email = UUID.randomUUID() + "@owner.com";
        jdbc.update("INSERT INTO users (email, password, full_name, role) VALUES (?, 'not-a-login', 'Manager', 'HOTEL_MANAGER')", email);
        return jwtService.generateAccessToken(email, "HOTEL_MANAGER", 0);
    }

    private static MockHttpServletRequestBuilder auth(MockHttpServletRequestBuilder request, String token) {
        return request.header("Authorization", "Bearer " + token);
    }

    private JsonNode json(ResultActions result) throws Exception {
        return objectMapper.readTree(result.andReturn().getResponse().getContentAsString());
    }
}
