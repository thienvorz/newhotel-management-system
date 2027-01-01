package com.hotelreservation.repository;

import com.hotelreservation.domain.Hotel;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.Pageable;
import org.springframework.data.jpa.repository.JpaRepository;

import java.util.Optional;

public interface HotelRepository extends JpaRepository<Hotel, Long> {

    /** Deleted hotels stay in the table for their reservations, but the API treats them as gone. */
    Optional<Hotel> findByIdAndActiveTrue(Long id);

    boolean existsByIdAndActiveTrue(Long id);

    Page<Hotel> findByActiveTrue(Pageable pageable);

    Page<Hotel> findByManagerEmailAndActiveTrue(String email, Pageable pageable);
}
