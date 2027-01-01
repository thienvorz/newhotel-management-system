package com.hotelreservation.repository;

import com.hotelreservation.domain.RoomInventory;
import jakarta.persistence.LockModeType;
import jakarta.persistence.QueryHint;
import org.springframework.data.domain.Limit;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Lock;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.jpa.repository.QueryHints;
import org.springframework.data.repository.query.Param;

import java.time.Instant;
import java.time.LocalDate;
import java.util.Collection;
import java.util.List;

public interface RoomInventoryRepository extends JpaRepository<RoomInventory, Long> {

    List<RoomInventory> findByRoomIdAndStayDateBetween(Long roomId, LocalDate start, LocalDate end);

    /**
     * Pessimistic row locks over the exact set of (room, date) inventory rows a
     * booking needs. Locking every target date in one query prevents two
     * bookings from interleaving on overlapping ranges. Locking in date order
     * keeps overlapping ranges from deadlocking.
     */
    @Lock(LockModeType.PESSIMISTIC_WRITE)
    @Query("select i from RoomInventory i where i.roomId = :roomId and i.stayDate in :dates order by i.stayDate")
    List<RoomInventory> lockForDates(@Param("roomId") Long roomId, @Param("dates") List<LocalDate> dates);

    /**
     * Takes every night of the given rooms for a flash sale, in one statement so no booking can slip
     * in between. Returns how many nights it took: fewer than asked means some were already booked.
     */
    @Modifying
    @Query(nativeQuery = true, value = """
            INSERT INTO room_inventory (room_id, stay_date, booked, flash_sale_id)
            SELECT r.id, CAST(d AS date), true, :saleId
            FROM rooms r CROSS JOIN generate_series(CAST(:checkIn AS date), CAST(:checkOut AS date) - 1, interval '1 day') d
            WHERE r.id IN (:roomIds)
            ORDER BY r.id, d
            ON CONFLICT (room_id, stay_date) DO UPDATE
            SET booked = true, flash_sale_id = excluded.flash_sale_id, version = room_inventory.version + 1
            WHERE NOT room_inventory.booked""")
    int holdForSale(@Param("saleId") Long saleId, @Param("roomIds") Collection<Long> roomIds,
                    @Param("checkIn") LocalDate checkIn, @Param("checkOut") LocalDate checkOut);

    /**
     * Locks the first night of an unsold room. SKIP LOCKED: buyers arriving together each get a
     * different room instead of all waiting for the same one.
     */
    @Lock(LockModeType.PESSIMISTIC_WRITE)
    @QueryHints(@QueryHint(name = "jakarta.persistence.lock.timeout", value = "-2")) // Hibernate's SKIP_LOCKED
    @Query("select i from RoomInventory i where " + UNSOLD + " order by i.id")
    List<RoomInventory> lockUnsold(@Param("saleId") Long saleId, @Param("checkIn") LocalDate checkIn, Limit limit);

    @Query("select count(i) from RoomInventory i where " + UNSOLD)
    long countUnsold(@Param("saleId") Long saleId, @Param("checkIn") LocalDate checkIn);

    String UNSOLD = """
            i.flashSaleId = :saleId and i.reservationId is null and i.stayDate = :checkIn
            and exists (select 1 from Room r where r.id = i.roomId and r.status = 'AVAILABLE')""";

    /** Puts rooms back on ordinary sale if their flash sale ended before {@code cutoff} without selling them. */
    @Modifying
    @Query("""
            update RoomInventory i set i.booked = false, i.flashSaleId = null, i.version = i.version + 1
            where i.flashSaleId is not null and i.reservationId is null
            and i.flashSaleId in (select s.id from FlashSale s where s.endsAt < :cutoff)""")
    int releaseUnsold(@Param("cutoff") Instant cutoff);
}
