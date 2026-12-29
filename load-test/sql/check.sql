-- One JSON row describing what is really in the DB after a run.
WITH active AS (
  SELECT * FROM reservations WHERE status IN ('PAYMENT_PENDING','CONFIRMED','CHECKED_IN')
), nights AS (
  SELECT a.id, a.room_id, d::date AS stay_date
  FROM active a, generate_series(a.check_in, a.check_out - 1, interval '1 day') d
)
SELECT json_build_object(
  'reservationsByStatus', (SELECT coalesce(json_object_agg(status, n), '{}') FROM (SELECT status, count(*) n FROM reservations GROUP BY status) s),
  'doubleBookedRoomNights', (SELECT count(*) FROM (SELECT 1 FROM nights GROUP BY room_id, stay_date HAVING count(*) > 1) x),
  'activeNights', (SELECT count(*) FROM nights),
  'inventoryRows', (SELECT count(*) FROM room_inventory),
  'inventoryBooked', (SELECT count(*) FROM room_inventory WHERE booked),
  'bookedWithoutActiveReservation', (SELECT count(*) FROM room_inventory i WHERE booked AND NOT EXISTS (SELECT 1 FROM nights n WHERE n.id = i.reservation_id AND n.room_id = i.room_id AND n.stay_date = i.stay_date)),
  'activeNightsWithoutInventory', (SELECT count(*) FROM nights n WHERE NOT EXISTS (SELECT 1 FROM room_inventory i WHERE i.booked AND i.reservation_id = n.id AND i.room_id = n.room_id AND i.stay_date = n.stay_date)),
  'paymentsByStatus', (SELECT coalesce(json_object_agg(status, n), '{}') FROM (SELECT status, count(*) n FROM payments GROUP BY status) s)
);
