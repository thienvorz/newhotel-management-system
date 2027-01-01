-- Lists a hotel's reservations by date.
CREATE INDEX idx_reservations_hotel_check_in ON reservations(hotel_id, check_in);

-- A room holds one party at a time: nobody checks in until the previous guest has checked out.
CREATE UNIQUE INDEX uq_reservations_checked_in_room ON reservations(room_id) WHERE status = 'CHECKED_IN';
