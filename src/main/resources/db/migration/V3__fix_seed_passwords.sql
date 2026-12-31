-- V2 seeded a BCrypt hash that does not match 'password123', so no seed account could log in.
-- Matching on the broken hash leaves any password changed since then untouched.
UPDATE users
SET password = '$2a$10$xqNWb/UTFzoIsxtsMyoj5OjRXjsnr/zvcruOw3w1IBaSio03NGOy2',
    updated_at = now()
WHERE email IN ('admin@hotel.com', 'manager@hotel.com', 'customer@hotel.com')
  AND password = '$2a$10$7EqJtq98hPqEX7fNZaFWoOa2j3k5x1sQx0bqk2n0qXwYb3dGkQK2u';
