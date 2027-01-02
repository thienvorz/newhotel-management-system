import type { Page } from '@playwright/test'
import { execFile } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { promisify } from 'node:util'
import { addDays, serverToday } from '../src/lib/dates.ts'
import { expect, signIn, test as base, tokenOf } from './fixtures.ts'

export const today = serverToday()
const run = promisify(execFile)

/** The API takes no booking for today, so bookings are put into the test stack's own database. */
export async function sql(statement: string) {
  // E2E_URL chooses the stack for the browser only. Without this, its tests would write to the default one.
  if (process.env.E2E_URL && !process.env.COMPOSE_PROJECT_NAME) throw new Error('With E2E_URL, set COMPOSE_PROJECT_NAME to the project of the same stack')
  const { stdout } = await run('docker', ['compose', '-f', 'e2e/docker-compose.yml', 'exec', '-T', 'postgres', 'psql', '-U', 'hotel', '-d', 'hotel_reservation', '-v', 'ON_ERROR_STOP=1', '-qtAc', statement])
  return stdout.trim()
}
export const quote = (text: string) => `'${text.replaceAll("'", "''")}'`

export interface Hotel {
  id: number
  name: string
  rooms: { id: number; roomNumber: string }[]
}

export const test = base.extend<{
  /** A name no other test uses. Every hotel with it is removed afterwards. */
  name: string
  /** A hotel of manager@hotel.com with two rooms. */
  hotel: Hotel
  asManager: { page: Page; headers: Record<string, string> }
}>({
  // eslint-disable-next-line no-empty-pattern -- Playwright wants the braces
  name: async ({}, use) => {
    const name = `E2E Manage ${randomUUID().slice(0, 8)}`
    await use(name)
    const hotels = `(SELECT id FROM hotels WHERE name LIKE ${quote(`${name}%`)})`
    await sql(`DELETE FROM room_inventory WHERE room_id IN (SELECT id FROM rooms WHERE hotel_id IN ${hotels});
      DELETE FROM reviews WHERE hotel_id IN ${hotels}; DELETE FROM reservations WHERE hotel_id IN ${hotels}; DELETE FROM hotels WHERE id IN ${hotels}`)
  },
  asManager: async ({ page, request }, use) => {
    const headers = await tokenOf(request, 'manager@hotel.com', 'password123')
    await signIn(page, 'manager@hotel.com')
    await expect(page).toHaveURL('/manage')
    await use({ page, headers })
  },
  hotel: async ({ request, name }, use) => {
    const headers = await tokenOf(request, 'manager@hotel.com', 'password123')
    const create = async (path: string, data: object) => {
      const response = await request.post(`/api/v1${path}`, { headers, data })
      expect(response.ok()).toBe(true)
      return (await response.json()) as { id: number; roomNumber: string }
    }
    const { id } = await create('/hotels', { name, city: 'E2E Town', address: '1 Test Street', starRating: 3, amenityIds: [1] })
    const room = (roomNumber: string) => create(`/hotels/${id}/rooms`, { roomNumber, roomType: 'DELUXE', capacity: 2, price: 100 })
    await use({ id, name, rooms: [await room('101'), await room('102')] })
  },
})

/** Days are counted from today. Live bookings hold their nights, as booking would. */
export const addBooking = (hotel: Hotel, status: string, from: number, to: number, room = 0, customer = '3') =>
  sql(`WITH r AS (INSERT INTO reservations (customer_id, hotel_id, room_id, check_in, check_out, guests, total_amount, status)
      VALUES (${customer}, ${hotel.id}, ${hotel.rooms[room]!.id}, '${addDays(today, from)}', '${addDays(today, to)}', 2, 300, '${status}') RETURNING id, room_id),
    i AS (INSERT INTO room_inventory (room_id, stay_date, booked, reservation_id)
      SELECT room_id, d::date, true, id FROM r, generate_series('${addDays(today, from)}'::date, '${addDays(today, to - 1)}'::date, '1 day') d WHERE ${status !== 'CANCELLED'})
    SELECT id FROM r`).then(Number)
