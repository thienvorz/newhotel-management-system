package com.hotelreservation.controller;

import com.hotelreservation.AbstractIntegrationTest;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.context.SpringBootTest.WebEnvironment;
import org.springframework.boot.test.web.client.TestRestTemplate;
import org.springframework.boot.test.web.server.LocalManagementPort;
import org.springframework.boot.test.web.server.LocalServerPort;

import static org.assertj.core.api.Assertions.assertThat;

/** Needs real ports, because the management endpoints are kept private by being on a separate one. */
@SpringBootTest(webEnvironment = WebEnvironment.RANDOM_PORT, properties = "management.server.port=0")
class ActuatorExposureTest extends AbstractIntegrationTest {

    @Autowired TestRestTemplate http;
    @LocalServerPort int apiPort;
    @LocalManagementPort int managementPort;

    @Test
    void endpointsAreOnlyOnTheManagementPort() {
        for (String endpoint : new String[]{"health", "metrics"}) {
            assertThat(statusOf(managementPort, endpoint)).as(endpoint).isEqualTo(200);
            assertThat(statusOf(apiPort, endpoint)).as(endpoint).isEqualTo(401);
        }
    }

    private int statusOf(int port, String endpoint) {
        return http.getForEntity("http://localhost:" + port + "/actuator/" + endpoint, String.class).getStatusCode().value();
    }
}
