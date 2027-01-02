package com.hotelreservation.dto.review;

import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;

import static org.assertj.core.api.Assertions.assertThat;

class GuestNameTest {

    @ParameterizedTest
    @CsvSource({
            "Jane Customer, Jane C.",
            "'  Jane   Mary  customer ', Jane C.",
            "Nguyễn Văn Ánh, Nguyễn Á.",
            "Anne-Marie O’Neill, Anne-Marie O.",
            "Madonna, M.",
            "jane@example.com, J.",
            "jane@example.com Doe, J.",
            "0901234567 An, Guest",
            "Jane 0901234567, Jane",
            "0901234567, Guest",
            "😀, Guest"})
    void neverGivesAwayTheWholeName(String fullName, String shown) {
        assertThat(GuestName.shorten(fullName)).isEqualTo(shown);
    }

    @ParameterizedTest
    @CsvSource({"Mai A\u0301nh, Mai Á."})
    void keepsAccentsTypedAsSeparateCharacters(String fullName, String shown) {
        assertThat(GuestName.shorten(fullName)).isEqualTo(shown);
    }
}
