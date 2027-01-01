package com.hotelreservation.controller;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.hotelreservation.AbstractIntegrationTest;
import com.hotelreservation.exception.BusinessException;
import com.hotelreservation.image.ImageStore;
import com.hotelreservation.scheduler.CleanupJob;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.http.HttpStatus;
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
import java.net.URI;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.hamcrest.Matchers.containsString;
import static org.springframework.http.HttpMethod.PUT;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.delete;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.multipart;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.content;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.header;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

/** Name, phone number, photo and password of the signed-in user. */
@AutoConfigureMockMvc
class ProfileTest extends AbstractIntegrationTest {

    private static final String PASSWORD = "correct-horse";

    @Autowired MockMvc mockMvc;
    @Autowired ObjectMapper objectMapper;
    @Autowired JdbcTemplate jdbc;
    @Autowired CleanupJob cleanupJob;

    private final String email = UUID.randomUUID() + "@test.com";
    private JsonNode session;

    @BeforeEach
    void register() throws Exception {
        session = json(send(post("/api/v1/auth/register"), null,
                "{\"email\":\"%s\",\"password\":\"%s\",\"fullName\":\"Ann\"}".formatted(email, PASSWORD)).andExpect(status().isOk()));
    }

    @Test
    void nameAndPhoneCanBeChanged() throws Exception {
        profile().andExpect(jsonPath("$.email").value(email)).andExpect(jsonPath("$.role").value("CUSTOMER"))
                .andExpect(jsonPath("$.fullName").value("Ann")).andExpect(jsonPath("$.phone").isEmpty())
                .andExpect(jsonPath("$.photoId").isEmpty());

        update("{\"fullName\":\" Ann Lee \",\"phone\":\"+84 (90) 123-4567\"}").andExpect(status().isOk());
        profile().andExpect(jsonPath("$.fullName").value("Ann Lee")).andExpect(jsonPath("$.phone").value("+84 (90) 123-4567"));

        update("{\"fullName\":\"Ann Lee\",\"phone\":\" \"}").andExpect(status().isOk()).andExpect(jsonPath("$.phone").isEmpty());
        update("{\"fullName\":\" \"}").andExpect(status().isBadRequest());
        update("{\"fullName\":\"Ann\",\"phone\":\"call me\"}").andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.fieldErrors.phone").exists());
        mockMvc.perform(get("/api/v1/me")).andExpect(status().isUnauthorized());
    }

    @Test
    void photoIsServedToEveryoneInEachSize() throws Exception {
        String id = uploadPhoto();

        for (int width : new int[]{96, 256}) {
            byte[] jpeg = photo(id, width).andExpect(status().isOk())
                    .andExpect(content().contentType(MediaType.IMAGE_JPEG))
                    .andExpect(header().string("Cache-Control", containsString("immutable")))
                    .andExpect(header().string("X-Content-Type-Options", "nosniff"))
                    .andReturn().getResponse().getContentAsByteArray();
            assertThat(ImageIO.read(new ByteArrayInputStream(jpeg)).getWidth()).isEqualTo(width);
        }
        photo(id, 97).andExpect(status().isNotFound());
        photo(UUID.randomUUID().toString(), 96).andExpect(status().isNotFound());
    }

    @Test
    void onlyPhotosCanBeUploaded() throws Exception {
        upload("<script>alert(1)</script>".getBytes()).andExpect(status().isBadRequest());
        upload(new byte[0]).andExpect(status().isBadRequest());
        send(put("/api/v1/me/photo"), accessToken(session), "{}").andExpect(status().isUnsupportedMediaType());
        profile().andExpect(jsonPath("$.photoId").isEmpty());
    }

    @Test
    void cleanupDeletesReplacedAndRemovedPhotosButNotTheCurrentOne() throws Exception {
        String replaced = uploadPhoto();
        String current = uploadPhoto();
        cleanupJob.deleteUnusedPhotos();
        photo(replaced, 96).andExpect(status().isOk()); // too new to be sure nobody needs it

        jdbc.update("UPDATE images SET created_at = now() - interval '2 hours' WHERE id::text IN (?, ?)", replaced, current);
        cleanupJob.deleteUnusedPhotos();
        photo(replaced, 96).andExpect(status().isNotFound());
        photo(replaced, 256).andExpect(status().isNotFound());
        photo(current, 256).andExpect(status().isOk());

        mockMvc.perform(auth(delete("/api/v1/me/photo"), accessToken(session)))
                .andExpect(status().isOk()).andExpect(jsonPath("$.photoId").isEmpty());
        cleanupJob.deleteUnusedPhotos();
        photo(current, 256).andExpect(status().isNotFound());
        assertThat(jdbc.queryForObject("SELECT count(*) FROM images WHERE id::text IN (?, ?)", Integer.class, replaced, current)).isZero();
    }

    @Test
    void storageOutageIsReportedAsTemporary() {
        ImageStore unreachable = new ImageStore(URI.create("http://localhost:1"), "us-east-1", "a", "b", "c");
        assertThatThrownBy(() -> unreachable.get(UUID.randomUUID(), 96)).isInstanceOfSatisfying(BusinessException.class,
                e -> assertThat(e.getStatus()).isEqualTo(HttpStatus.SERVICE_UNAVAILABLE));
    }

    @Test
    void changingThePasswordSignsOutEveryOtherDevice() throws Exception {
        JsonNode laptop = json(login(PASSWORD).andExpect(status().isOk()));

        JsonNode renewed = json(changePassword(PASSWORD, "battery-staple").andExpect(status().isOk()));

        for (JsonNode old : new JsonNode[]{session, laptop}) {
            mockMvc.perform(auth(get("/api/v1/me"), accessToken(old))).andExpect(status().isUnauthorized());
            refresh(old).andExpect(status().isUnauthorized());
        }
        mockMvc.perform(auth(get("/api/v1/me"), accessToken(renewed))).andExpect(status().isOk());
        refresh(renewed).andExpect(status().isOk());
        login(PASSWORD).andExpect(status().isUnauthorized());
        login("battery-staple").andExpect(status().isOk());
    }

    @Test
    void aStolenSessionCannotGuessThePassword() throws Exception {
        for (int i = 0; i < 5; i++) changePassword("guess-number-" + i, "battery-staple").andExpect(status().isUnprocessableEntity());
        changePassword(PASSWORD, "battery-staple").andExpect(status().isTooManyRequests());
        profile().andExpect(status().isOk()); // a wrong guess doesn't end the session
    }

    @Test
    void newPasswordFollowsTheSameRulesAsSigningUp() throws Exception {
        changePassword(PASSWORD, "short").andExpect(status().isBadRequest()).andExpect(jsonPath("$.fieldErrors.newPassword").exists());
    }

    private String uploadPhoto() throws Exception {
        ByteArrayOutputStream png = new ByteArrayOutputStream();
        ImageIO.write(new BufferedImage(300, 200, BufferedImage.TYPE_INT_RGB), "png", png);
        return json(upload(png.toByteArray()).andExpect(status().isOk())).get("photoId").asText();
    }

    private ResultActions upload(byte[] content) throws Exception {
        return mockMvc.perform(auth(multipart(PUT, "/api/v1/me/photo")
                .file(new MockMultipartFile("file", "me.jpg", "image/jpeg", content)), accessToken(session)));
    }

    private ResultActions photo(String id, int width) throws Exception {
        return mockMvc.perform(get("/api/v1/images/{id}/{width}.jpg", id, width));
    }

    private ResultActions profile() throws Exception {
        return mockMvc.perform(auth(get("/api/v1/me"), accessToken(session)));
    }

    private ResultActions update(String body) throws Exception {
        return send(put("/api/v1/me"), accessToken(session), body);
    }

    private ResultActions changePassword(String current, String next) throws Exception {
        return send(put("/api/v1/me/password"), accessToken(session),
                "{\"currentPassword\":\"%s\",\"newPassword\":\"%s\"}".formatted(current, next));
    }

    private ResultActions login(String password) throws Exception {
        return send(post("/api/v1/auth/login"), null, "{\"email\":\"%s\",\"password\":\"%s\"}".formatted(email, password));
    }

    private ResultActions refresh(JsonNode session) throws Exception {
        return send(post("/api/v1/auth/refresh"), null, "{\"refreshToken\":\"%s\"}".formatted(session.get("refreshToken").asText()));
    }

    private ResultActions send(MockHttpServletRequestBuilder request, String accessToken, String body) throws Exception {
        if (accessToken != null) auth(request, accessToken);
        return mockMvc.perform(request.contentType(MediaType.APPLICATION_JSON).content(body));
    }

    private static MockHttpServletRequestBuilder auth(MockHttpServletRequestBuilder request, String accessToken) {
        return request.header("Authorization", "Bearer " + accessToken);
    }

    private static String accessToken(JsonNode session) {
        return session.get("accessToken").asText();
    }

    private JsonNode json(ResultActions result) throws Exception {
        return objectMapper.readTree(result.andReturn().getResponse().getContentAsString());
    }
}
