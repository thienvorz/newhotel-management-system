package com.hotelreservation.flashsale;

import com.hotelreservation.domain.FlashSale;
import com.hotelreservation.domain.Hotel;
import com.hotelreservation.domain.Reservation;
import com.hotelreservation.domain.Room;
import com.hotelreservation.domain.RoomInventory;
import com.hotelreservation.domain.enums.ReservationStatus;
import com.hotelreservation.domain.enums.RoomStatus;
import com.hotelreservation.dto.PageResponse;
import com.hotelreservation.dto.flashsale.FlashSalePurchase;
import com.hotelreservation.dto.flashsale.FlashSaleRequest;
import com.hotelreservation.dto.flashsale.FlashSaleResponse;
import com.hotelreservation.dto.flashsale.QueueStatus;
import com.hotelreservation.dto.reservation.ReservationResponse;
import com.hotelreservation.exception.BusinessException;
import com.hotelreservation.exception.ResourceNotFoundException;
import com.hotelreservation.exception.RoomUnavailableException;
import com.hotelreservation.mapper.ReservationMapper;
import com.hotelreservation.payment.PaymentInitiator;
import com.hotelreservation.payment.PaymentRequest;
import com.hotelreservation.repository.FlashSaleRepository;
import com.hotelreservation.repository.HotelRepository;
import com.hotelreservation.repository.ReservationRepository;
import com.hotelreservation.repository.RoomInventoryRepository;
import com.hotelreservation.repository.RoomRepository;
import com.hotelreservation.repository.UserRepository;
import com.hotelreservation.security.SecurityUtils;
import com.hotelreservation.service.ReservationService;
import com.hotelreservation.service.SearchService;
import lombok.RequiredArgsConstructor;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.data.domain.Limit;
import org.springframework.data.domain.PageRequest;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.transaction.support.TransactionTemplate;

import java.math.BigDecimal;
import java.time.Duration;
import java.time.Instant;
import java.time.LocalDate;
import java.time.ZoneId;
import java.time.temporal.ChronoUnit;
import java.util.List;
import java.util.Optional;

/**
 * Sells rooms to far more customers than there are rooms. The queue decides who may try, the
 * database who gets a room:
 *
 *  - A sale's rooms are marked booked when it is created, so search and ordinary bookings need no
 *    knowledge of sales.
 *  - At most as many customers are let in as rooms are left, so whoever is let in gets one.
 *  - If the queue were wrong, a purchase still locks its room and a unique index still allows one
 *    room per customer: the worst case is a customer turned away, never a room sold twice.
 */
@Service
@RequiredArgsConstructor
public class FlashSaleService {

    private final FlashSaleRepository saleRepository;
    private final FlashSaleQueue queue;
    private final HotelRepository hotelRepository;
    private final RoomRepository roomRepository;
    private final RoomInventoryRepository inventoryRepository;
    private final ReservationRepository reservationRepository;
    private final UserRepository userRepository;
    private final ReservationService reservationService;
    private final ReservationMapper reservationMapper;
    private final PaymentInitiator paymentInitiator;
    private final SecurityUtils securityUtils;
    private final TransactionTemplate transactionTemplate;

    @Value("${app.flash-sale.queue-enabled}")
    private boolean queueEnabled;
    @Value("${app.flash-sale.lobby}")
    private Duration lobby;
    @Value("${app.flash-sale.max-buying}")
    private int maxBuying;
    @Value("${app.flash-sale.payment-window}")
    private Duration paymentWindow;

    @Transactional
    public FlashSaleResponse create(Long hotelId, FlashSaleRequest req) {
        Hotel hotel = findManagedHotel(hotelId);
        if (!hotel.isActive()) throw new ResourceNotFoundException("Hotel not found: " + hotelId);
        SearchService.validateStay(req.checkIn(), req.checkOut());
        if (!req.startsAt().isBefore(req.endsAt())) {
            throw new BusinessException("The sale must start before it ends", HttpStatus.BAD_REQUEST);
        }
        if (!req.endsAt().atZone(ZoneId.systemDefault()).toLocalDate().isBefore(req.checkIn())) {
            throw new BusinessException("The sale must end before the check-in day", HttpStatus.BAD_REQUEST);
        }
        List<Room> rooms = roomRepository.findAllById(req.roomIds());
        if (rooms.size() < req.roomIds().size() || rooms.stream().anyMatch(r -> !r.getHotel().getId().equals(hotelId))) {
            throw new ResourceNotFoundException("Some of these rooms are not in this hotel");
        }
        Room first = rooms.get(0);
        for (Room room : rooms) {
            if (room.getStatus() != RoomStatus.AVAILABLE) {
                throw new BusinessException("Room " + room.getRoomNumber() + " is out of use", HttpStatus.CONFLICT);
            }
            if (room.getRoomType() != first.getRoomType() || room.getCapacity() != first.getCapacity()) {
                throw new BusinessException("Customers can't choose a room, so all must have the same type and capacity", HttpStatus.BAD_REQUEST);
            }
            if (req.price().compareTo(room.getPrice()) >= 0) {
                throw new BusinessException("The price must be below the usual one of room " + room.getRoomNumber(), HttpStatus.BAD_REQUEST);
            }
        }
        FlashSale sale = saleRepository.saveAndFlush(FlashSale.builder()
                .hotelId(hotelId).name(req.name())
                .roomType(first.getRoomType()).capacity(first.getCapacity()).rooms(rooms.size())
                .checkIn(req.checkIn()).checkOut(req.checkOut()).price(req.price())
                .startsAt(req.startsAt()).endsAt(req.endsAt())
                .build());
        int held = inventoryRepository.holdForSale(sale.getId(), req.roomIds(), req.checkIn(), req.checkOut());
        if (held < rooms.size() * nights(sale)) {
            throw new BusinessException("Some of these rooms are already booked in that period", HttpStatus.CONFLICT);
        }
        return get(sale.getId());
    }

    /** Ends a sale at once. Rooms already bought stay bought. */
    public void end(Long hotelId, Long saleId) {
        transactionTemplate.executeWithoutResult(tx -> {
            findManagedHotel(hotelId);
            FlashSale sale = saleRepository.findByIdAndHotelId(saleId, hotelId)
                    .orElseThrow(() -> new ResourceNotFoundException("Flash sale not found: " + saleId));
            Instant now = Instant.now();
            if (sale.getEndsAt().isAfter(now)) sale.setEndsAt(now);
        });
        queue.close(saleId);
    }

    @Transactional(readOnly = true)
    public PageResponse<FlashSaleResponse> listForHotel(Long hotelId, int page, int size) {
        findManagedHotel(hotelId);
        return PageResponse.from(saleRepository.findForHotel(hotelId, PageRequest.of(page, size)));
    }

    /** Open and upcoming sales. */
    public PageResponse<FlashSaleResponse> current(int page, int size) {
        return PageResponse.from(saleRepository.findCurrent(Instant.now(), PageRequest.of(page, size)));
    }

    public FlashSaleResponse get(Long saleId) {
        return saleRepository.findResponse(saleId)
                .orElseThrow(() -> new ResourceNotFoundException("Flash sale not found: " + saleId));
    }

    public QueueStatus join(Long saleId, Long customerId) {
        FlashSale sale = find(saleId);
        Instant now = Instant.now();
        if (!now.isBefore(sale.getEndsAt())) throw new BusinessException("This sale is over", HttpStatus.CONFLICT);
        if (now.isBefore(sale.getStartsAt().minus(lobby))) {
            throw new BusinessException("The queue opens " + lobby.toMinutes() + " minutes before the sale", HttpStatus.CONFLICT);
        }
        if (reservationRepository.findFlashSalePurchase(saleId, customerId).isPresent()) {
            throw new BusinessException("You already have a room from this sale", HttpStatus.CONFLICT);
        }
        return queue.join(saleId, customerId, sale.getStartsAt(), sale.getEndsAt());
    }

    /**
     * Holds a room and starts payment, like an ordinary booking. Safe to repeat: a customer who
     * already has a room from this sale gets that one back.
     */
    public ReservationResponse buy(Long saleId, Long customerId, FlashSalePurchase req) {
        if (queueEnabled && !queue.isTurnOf(saleId, customerId)) {
            return reservationRepository.findFlashSalePurchase(saleId, customerId).map(reservationMapper::toResponse)
                    .orElseThrow(() -> new BusinessException("It is not your turn in the queue", HttpStatus.CONFLICT));
        }
        Purchase purchase = transactionTemplate.execute(tx -> purchase(saleId, customerId, req));
        Reservation reservation = purchase.reservation();
        if (purchase.isNew()) {
            paymentInitiator.start(req.gateway(), new PaymentRequest(reservation.getId(), reservation.getTotalAmount()));
        }
        if (queueEnabled) queue.leave(saleId, customerId);
        return reservationMapper.toResponse(reservation);
    }

    private record Purchase(Reservation reservation, boolean isNew) {}

    private Purchase purchase(Long saleId, Long customerId, FlashSalePurchase req) {
        // A double click must not lock a second room, even briefly: that room is promised to someone else.
        userRepository.findByIdForUpdate(customerId).orElseThrow();
        Optional<Reservation> earlier = reservationRepository.findFlashSalePurchase(saleId, customerId);
        if (earlier.isPresent()) return new Purchase(earlier.get(), false);

        FlashSale sale = find(saleId);
        Instant now = Instant.now();
        if (!sale.isOpen(now)) throw new BusinessException("This sale is not open", HttpStatus.CONFLICT);
        if (req.guests() > sale.getCapacity()) {
            throw new BusinessException("This room sleeps at most " + sale.getCapacity(), HttpStatus.BAD_REQUEST);
        }
        Long roomId = inventoryRepository.lockUnsold(saleId, sale.getCheckIn(), Limit.of(1)).stream()
                .map(RoomInventory::getRoomId).findFirst()
                .orElseThrow(() -> new RoomUnavailableException("No room is left right now; one may come back if a payment fails"));
        List<LocalDate> dates = sale.getCheckIn().datesUntil(sale.getCheckOut()).toList();
        List<RoomInventory> nights = inventoryRepository.lockForDates(roomId, dates);

        return new Purchase(reservationService.assign(nights, Reservation.builder()
                .customerId(customerId)
                .hotelId(sale.getHotelId())
                .roomId(roomId)
                .flashSaleId(saleId)
                .checkIn(sale.getCheckIn())
                .checkOut(sale.getCheckOut())
                .guests(req.guests())
                .totalAmount(sale.getPrice().multiply(BigDecimal.valueOf(nights(sale))))
                .status(ReservationStatus.PAYMENT_PENDING)
                .expiresAt(now.plus(paymentWindow))
                .build(), req.gateway()), true);
    }

    /**
     * Lets in as many customers as there are rooms left, up to {@code max-buying} at a time. The
     * turns must be counted before the rooms: someone buying in between then makes the result too
     * low for a moment, whereas the other way round one customer too many would be let in.
     */
    public void admitNext() {
        for (FlashSale sale : saleRepository.findOpen(Instant.now())) {
            FlashSaleQueue.Snapshot snapshot = queue.snapshot(sale.getId());
            long roomsLeft = inventoryRepository.countUnsold(sale.getId(), sale.getCheckIn());
            long free = Math.max(0, Math.min(maxBuying, roomsLeft) - snapshot.active());
            queue.admit(sale.getId(), snapshot, free, roomsLeft);
        }
    }

    /** Returns the number of nights put back on ordinary sale. */
    @Transactional
    public int releaseUnsold(Instant endedBefore) {
        return inventoryRepository.releaseUnsold(endedBefore);
    }

    private FlashSale find(Long saleId) {
        return saleRepository.findById(saleId).filter(s -> hotelRepository.existsByIdAndActiveTrue(s.getHotelId()))
                .orElseThrow(() -> new ResourceNotFoundException("Flash sale not found: " + saleId));
    }

    /** Includes deleted hotels, whose sales can still be looked at and ended. */
    private Hotel findManagedHotel(Long hotelId) {
        Hotel hotel = hotelRepository.findById(hotelId)
                .orElseThrow(() -> new ResourceNotFoundException("Hotel not found: " + hotelId));
        securityUtils.requireCanManage(hotel);
        return hotel;
    }

    private static long nights(FlashSale sale) {
        return ChronoUnit.DAYS.between(sale.getCheckIn(), sale.getCheckOut());
    }
}
