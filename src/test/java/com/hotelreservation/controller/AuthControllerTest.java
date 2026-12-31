package com.hotelreservation.controller;

import com.hotelreservation.AbstractIntegrationTest;
import com.hotelreservation.domain.User;
import com.hotelreservation.domain.enums.Role;
import com.hotelreservation.repository.UserRepository;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.http.MediaType;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.ResultActions;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

@AutoConfigureMockMvc
class AuthControllerTest extends AbstractIntegrationTest {

    @Autowired MockMvc mockMvc;
    @Autowired UserRepository userRepository;
    @Autowired PasswordEncoder passwordEncoder;

    @ParameterizedTest
    @ValueSource(strings = {"admin@hotel.com", "manager@hotel.com", "customer@hotel.com"})
    void seedAccountsCanLogIn(String email) throws Exception {
        login(email, "password123")
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.accessToken").isNotEmpty());
    }

    @Test
    void rejectedLoginsAreIndistinguishable() throws Exception {
        userRepository.save(User.builder().email("disabled@hotel.com")
                .password(passwordEncoder.encode("password123"))
                .fullName("Disabled").role(Role.CUSTOMER).enabled(false).build());

        expectRejected(login("customer@hotel.com", "wrong-password"));
        expectRejected(login("nobody@hotel.com", "password123"));
        expectRejected(login("disabled@hotel.com", "password123"));
    }

    @ParameterizedTest
    @ValueSource(strings = {"ADMIN", "HOTEL_MANAGER"})
    void registrationIgnoresRequestedRole(String role) throws Exception {
        String email = role.toLowerCase() + "-wannabe@hotel.com";
        postJson("/api/v1/auth/register", """
                {"email":"%s","password":"password123","fullName":"Mallory","role":"%s"}""".formatted(email, role))
                .andExpect(status().isOk());

        assertThat(userRepository.findByEmail(email).orElseThrow().getRole()).isEqualTo(Role.CUSTOMER);
    }

    private void expectRejected(ResultActions result) throws Exception {
        result.andExpect(status().isUnauthorized())
                .andExpect(jsonPath("$.message").value("Invalid email or password"));
    }

    private ResultActions login(String email, String password) throws Exception {
        return postJson("/api/v1/auth/login",
                "{\"email\":\"%s\",\"password\":\"%s\"}".formatted(email, password));
    }

    private ResultActions postJson(String url, String body) throws Exception {
        return mockMvc.perform(post(url).contentType(MediaType.APPLICATION_JSON).content(body));
    }
}
