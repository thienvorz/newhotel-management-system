package com.hotelreservation.dto;

import java.util.List;
import java.util.function.Function;

/**
 * Part of a list, newest first, that goes on from a given entry instead of a page number. Entries
 * added or removed in the meantime therefore neither repeat nor hide others.
 *
 * @param next to be sent as "before" to get what follows, null at the end
 */
public record CursorPage<T>(List<T> content, Long next) {

    /** @param rows one more than {@code size}, if there are as many: that is how the end is noticed */
    public static <R, T> CursorPage<T> of(List<R> rows, int size, Function<R, Long> idOf, Function<R, T> toContent) {
        boolean more = rows.size() > size;
        List<R> shown = more ? rows.subList(0, size) : rows;
        return new CursorPage<>(shown.stream().map(toContent).toList(), more ? idOf.apply(shown.get(size - 1)) : null);
    }
}
