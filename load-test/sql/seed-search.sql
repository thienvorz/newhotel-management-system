-- Search dataset: 2,000 hotels in 50 cities (Bengaluru holds 10%), 40,000 rooms, and about
-- 1M booked nights (42% occupancy over the next 60 days). Deterministic.
SELECT setseed(0.42);
INSERT INTO hotels (id, name, description, city, address, star_rating, manager_id)
SELECT 200000 + g, 'Search Hotel ' || g, repeat('Comfortable rooms close to everything. ', 5),
       CASE WHEN g % 10 = 0 THEN 'Bengaluru' ELSE 'City ' || (g % 49) END, g || ' Main Road', 1 + (random() * 4)::int, 2
FROM generate_series(1, 2000) g;
INSERT INTO hotel_images (hotel_id, url) SELECT 200000 + g, 'https://img.test/' || g || '/' || i FROM generate_series(1, 2000) g, generate_series(1, 5) i;
INSERT INTO hotel_amenities (hotel_id, amenity_id) SELECT 200000 + g, a FROM generate_series(1, 2000) g, generate_series(1, 7) a WHERE (g + a) % 2 = 0;
INSERT INTO rooms (id, hotel_id, room_number, room_type, capacity, price)
SELECT 1000000 + (g - 1) * 20 + n, 200000 + g, 'S' || n, (ARRAY['STANDARD','DELUXE','PREMIUM','SUITE'])[1 + n % 4], 1 + n % 4, 1000 + (random() * 9000)::int
FROM generate_series(1, 2000) g, generate_series(1, 20) n;
INSERT INTO room_inventory (room_id, stay_date, booked)
SELECT r.id, (now() AT TIME ZONE 'utc')::date + d, true FROM rooms r, generate_series(1, 60) d WHERE r.id > 1000000 AND random() < 0.42;
VACUUM ANALYZE;
