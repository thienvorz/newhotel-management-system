-- 500 customers + 2000 rooms with fixed id ranges. Idempotent.
INSERT INTO users (id, email, password, full_name, role)
SELECT 100000 + g, 'lt' || g || '@loadtest.local', 'not-a-login', 'Load Test ' || g, 'CUSTOMER'
FROM generate_series(1, 500) g ON CONFLICT DO NOTHING;
INSERT INTO rooms (id, hotel_id, room_number, room_type, capacity, price)
SELECT 100000 + g, 1, 'LT-' || g, 'STANDARD', 2, 1000
FROM generate_series(1, 2000) g ON CONFLICT DO NOTHING;
