-- On top of seed.sql: 5000 customers in all, and an admin to create sales (the seeded one can't sign in here).
INSERT INTO users (id, email, password, full_name, role)
SELECT 100000 + g, 'lt' || g || '@loadtest.local', 'not-a-login', 'Load Test ' || g, 'CUSTOMER'
FROM generate_series(501, 5000) g ON CONFLICT DO NOTHING;
INSERT INTO users (email, password, full_name, role)
VALUES ('admin@loadtest.local', 'not-a-login', 'Load Test Admin', 'ADMIN') ON CONFLICT DO NOTHING;
