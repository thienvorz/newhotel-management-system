package com.hotelreservation.repository;

import com.hotelreservation.domain.Hotel;
import org.springframework.data.jpa.repository.JpaRepository;

public interface HotelRepository extends JpaRepository<Hotel, Long> {
    long countByActiveTrue();
}
