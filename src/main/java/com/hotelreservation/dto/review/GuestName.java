package com.hotelreservation.dto.review;

import java.text.Normalizer;

/** "Jane Mary Customer" becomes "Jane C.", and a name of one word its first letter. */
final class GuestName {

    private GuestName() {}

    static String shorten(String fullName) {
        // NFC puts a letter and its accents into one character, so that an initial keeps them.
        String[] words = Normalizer.normalize(fullName, Normalizer.Form.NFC).strip().split("\\s+");
        String last = initial(words[words.length - 1]);
        // People also enter their email address or phone number as a name.
        if (words.length == 1 || !words[0].matches("[\\p{L}\\p{M}'’-]+")) {
            String first = initial(words[0]);
            return first.isEmpty() ? "Guest" : first;
        }
        return last.isEmpty() ? words[0] : words[0] + " " + last;
    }

    private static String initial(String word) {
        if (word.isEmpty() || !Character.isLetter(word.codePointAt(0))) return "";
        return Character.toString(Character.toUpperCase(word.codePointAt(0))) + ".";
    }
}
