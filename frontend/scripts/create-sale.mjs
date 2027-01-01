// Creates a flash sale to try out by hand, in a hotel of its own, as the seeded manager. Optionally
// with other customers in the queue, who take a room and give it back, so that the queue moves.
// Usage: npm run sale -- http://127.0.0.1:8080 [minutes until it opens, default 1] [other customers, default 0]
const [base, minutes = '1', others = '0'] = process.argv.slice(2)
if (!base) throw new Error('Give the address of the backend: this writes to its database')

const HOTEL = 'Flash Sale Demo Hotel'
const ROOMS = 2
const OPEN_MINUTES = 30
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
const day = (n) => new Date(Date.now() + n * 86_400_000).toISOString().slice(0, 10)

async function call(method, path, token, body) {
  const response = await fetch(`${base}/api/v1${path}`, {
    method,
    headers: { 'Content-Type': 'application/json', ...(token && { Authorization: `Bearer ${token}` }) },
    body: body && JSON.stringify(body),
  })
  if (!response.ok) throw new Error(`${method} ${path}: ${response.status} ${await response.text()}`)
  return response.json()
}

const manager = (await call('POST', '/auth/login', null, { email: 'manager@hotel.com', password: 'password123' })).accessToken
let hotel
for (let page = 0, last = false; !hotel && !last; page++) {
  const result = await call('GET', `/manager/hotels?size=50&page=${page}`, manager)
  hotel = result.content.find(({ name }) => name === HOTEL)
  last = result.last
}
if (!hotel) {
  hotel = await call('POST', '/hotels', manager, { name: HOTEL, city: 'Hue', address: '1 Demo Street', starRating: 4, amenityIds: [1, 6] })
  for (let i = 1; i <= ROOMS; i++) await call('POST', `/hotels/${hotel.id}/rooms`, manager, { roomNumber: `10${i}`, roomType: 'DELUXE', capacity: 3, price: 120 })
}

// Earlier sales still hold their nights, so take the first stay for which all rooms are free.
let stay, rooms
for (let n = 14; !stay && n < 120; n += 2) {
  const free = await call('GET', `/hotels/${hotel.id}/rooms?checkIn=${day(n)}&checkOut=${day(n + 2)}`)
  if (free.length >= ROOMS) [stay, rooms] = [{ checkIn: day(n), checkOut: day(n + 2) }, free]
}
if (!stay) throw new Error('No free nights left in the demo hotel')

const startsAt = Date.now() + Math.max(Number(minutes) * 60_000, 2000)
const sale = await call('POST', `/manager/hotels/${hotel.id}/flash-sales`, manager, {
  name: 'Two nights in Hue', roomIds: rooms.slice(0, ROOMS).map(({ id }) => id), ...stay, price: 59,
  startsAt: new Date(startsAt).toISOString(), endsAt: new Date(startsAt + OPEN_MINUTES * 60_000).toISOString(),
})
console.log(`Sale ${sale.id}: ${ROOMS} rooms, opens at ${new Date(startsAt).toLocaleTimeString()}, for ${OPEN_MINUTES} minutes. Open /flash-sales/${sale.id}`)

/** Waits for a turn, holds a room for a few seconds, and gives it back. */
async function takePart(n) {
  const account = { email: `sale-guest-${n}@example.com`, password: 'password123' }
  const session = await call('POST', '/auth/register', null, { ...account, fullName: `Sale guest ${n}` }).catch(() => call('POST', '/auth/login', null, account))
  const queue = `/flash-sales/${sale.id}/queue`
  const { ticket } = await call('POST', queue, session.accessToken)
  for (;;) {
    const status = await call('GET', `${queue}/${ticket}`)
    if (status.state === 'ADMITTED') break
    await sleep(status.pollAfterSeconds * 1000)
  }
  const { id } = await call('POST', `/flash-sales/${sale.id}/reservations`, session.accessToken, { guests: 1, gateway: 'STRIPE' })
  console.log(`Guest ${n} has a room`)
  await sleep(8000)
  await call('POST', `/reservations/${id}/cancel`, session.accessToken).catch(() => undefined) // the payment was declined
  console.log(`Guest ${n} has given it back`)
}
if (Number(others) > 0) {
  console.log(`${others} other customers are in the queue. Keep this running.`)
  await Promise.all(Array.from({ length: Number(others) }, (_, i) => takePart(i + 1)))
}
