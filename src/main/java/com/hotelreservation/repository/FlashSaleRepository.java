package com.hotelreservation.repository;

import com.hotelreservation.domain.FlashSale;
import com.hotelreservation.dto.flashsale.FlashSaleResponse;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.Pageable;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

import java.time.Instant;
import java.util.List;
import java.util.Optional;

public interface FlashSaleRepository extends JpaRepository<FlashSale, Long> {

    String RESPONSE = """
            select new com.hotelreservation.dto.flashsale.FlashSaleResponse(
                s.id, s.hotelId, h.name, s.name, s.roomType, s.capacity, s.checkIn, s.checkOut, s.price, s.rooms,
                (select count(i) from RoomInventory i where i.flashSaleId = s.id and i.reservationId is null and i.stayDate = s.checkIn),
                s.startsAt, s.endsAt)
            from FlashSale s join Hotel h on h.id = s.hotelId
            """;

    @Query(RESPONSE + "where s.id = :id and h.active = true")
    Optional<FlashSaleResponse> findResponse(@Param("id") Long id);

    /** Open and upcoming sales. */
    @Query(RESPONSE + "where s.endsAt > :now and h.active = true order by s.startsAt, s.id")
    Page<FlashSaleResponse> findCurrent(@Param("now") Instant now, Pageable pageable);

    @Query(RESPONSE + "where s.hotelId = :hotelId order by s.startsAt desc, s.id desc")
    Page<FlashSaleResponse> findForHotel(@Param("hotelId") Long hotelId, Pageable pageable);

    Optional<FlashSale> findByIdAndHotelId(Long id, Long hotelId);

    @Query("select s from FlashSale s join Hotel h on h.id = s.hotelId where s.startsAt <= :now and s.endsAt > :now and h.active = true")
    List<FlashSale> findOpen(@Param("now") Instant now);
}
