package com.hotelreservation.service;

import com.fasterxml.jackson.core.type.TypeReference;
import com.hotelreservation.cache.StampedeSafeCache;
import com.hotelreservation.dto.PageResponse;
import com.hotelreservation.dto.search.HotelSearchRequest;
import com.hotelreservation.dto.search.HotelSearchResult;
import com.hotelreservation.exception.BusinessException;
import com.hotelreservation.repository.HotelSearchRepository;
import com.hotelreservation.repository.HotelSearchRepository.Order;
import lombok.RequiredArgsConstructor;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.data.domain.Pageable;
import org.springframework.data.domain.Sort;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;

import java.time.Duration;
import java.time.LocalDate;
import java.time.temporal.ChronoUnit;
import java.util.Locale;
import java.util.TreeSet;

/**
 * Finds hotels with free rooms. Results may be up to a minute old: a room can be taken while the
 * customer is still looking at the list anyway, and booking always checks the database.
 */
@Service
@RequiredArgsConstructor
public class SearchService {

    private static final int MAX_PAGE_SIZE = 50;
    private static final int MAX_NIGHTS = 30;
    private static final TypeReference<PageResponse<HotelSearchResult>> RESULT = new TypeReference<>() {};

    private final HotelSearchRepository searchRepository;
    private final StampedeSafeCache cache;

    @Value("${app.search.cache-enabled}")
    private boolean cacheEnabled;
    @Value("${app.search.fresh-for}")
    private Duration freshFor;
    @Value("${app.search.keep-for}")
    private Duration keepFor;

    public PageResponse<HotelSearchResult> search(HotelSearchRequest request, Pageable pageable) {
        validateStay(request.checkIn(), request.checkOut());
        if (request.city() != null && request.city().length() > 128) {
            throw new BusinessException("City is too long", HttpStatus.BAD_REQUEST);
        }
        HotelSearchRequest criteria = normalize(request);
        int page = pageable.getPageNumber();
        int size = Math.min(pageable.getPageSize(), MAX_PAGE_SIZE);
        Order order = orderOf(pageable.getSort());

        if (!cacheEnabled) return searchRepository.search(criteria, page, size, order);
        // The number belongs to the structure of the result: entries of another one are never read.
        String key = "search:v3:%s:%d:%d:%s".formatted(order, page, size, criteria);
        return cache.get(key, RESULT, freshFor, keepFor, () -> searchRepository.search(criteria, page, size, order));
    }

    public static void validateStay(LocalDate checkIn, LocalDate checkOut) {
        if (checkIn == null && checkOut == null) return;
        if (checkIn == null || checkOut == null) {
            throw new BusinessException("Give both check-in and check-out, or neither", HttpStatus.BAD_REQUEST);
        }
        long nights = ChronoUnit.DAYS.between(checkIn, checkOut);
        if (nights < 1 || nights > MAX_NIGHTS) {
            throw new BusinessException("A stay is 1 to " + MAX_NIGHTS + " nights", HttpStatus.BAD_REQUEST);
        }
    }

    /** Equivalent searches must share one cache entry: " goa" and "Goa", 100 and 100.00, any amenity order. */
    private HotelSearchRequest normalize(HotelSearchRequest r) {
        String city = r.city() == null || r.city().isBlank() ? null : r.city().trim().toLowerCase(Locale.ROOT);
        return new HotelSearchRequest(city, r.checkIn(), r.checkOut(), r.guests(),
                r.minPrice() == null ? null : r.minPrice().stripTrailingZeros(),
                r.maxPrice() == null ? null : r.maxPrice().stripTrailingZeros(),
                r.starRating(), r.amenityIds() == null || r.amenityIds().isEmpty() ? null : new TreeSet<>(r.amenityIds()),
                r.roomType(), r.minGuestRating() == null ? null : r.minGuestRating().stripTrailingZeros());
    }

    private Order orderOf(Sort sort) {
        Sort.Order first = sort.stream().findFirst().orElse(Sort.Order.desc("starRating"));
        return switch (first.getProperty()) {
            case "starRating" -> first.isAscending() ? Order.CLASS_ASC : Order.CLASS_DESC;
            case "guestRating" -> first.isAscending() ? Order.GUEST_RATING_ASC : Order.GUEST_RATING_DESC;
            case "price" -> first.isAscending() ? Order.PRICE_ASC : Order.PRICE_DESC;
            default -> throw new BusinessException("Sort by starRating, guestRating or price", HttpStatus.BAD_REQUEST);
        };
    }
}
