package com.hotelreservation.dto.review;

/** Text typed by users, to be shown as plain text only. */
public final class UserText {

    static final int MAX = 2000;

    private UserText() {}

    /** Without control characters, one of which (NUL) PostgreSQL can't even store, except for line breaks. */
    public static String clean(String text) {
        return text == null ? null : text.replace("\r\n", "\n").replaceAll("[\\p{Cc}&&[^\n\t]]", "").strip();
    }
}
