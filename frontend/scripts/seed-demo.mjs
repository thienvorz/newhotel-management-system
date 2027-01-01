// Creates sample hotels in Vietnam through the public API, as the seeded manager. Running it again
// adds only what is missing.
// Usage: npm run seed -- http://127.0.0.1:18082
const base = process.argv[2]
if (!base) throw new Error('Give the address of the backend: this writes to its database')

const CITIES = [
  ['Hanoi', 14, ['Old Quarter', 'West Lake', 'Hoan Kiem', 'Ba Dinh']],
  ['Da Nang', 8, ['My Khe', 'Han River', 'Son Tra', 'Marble Hills']],
  ['Ho Chi Minh City', 8, ['Ben Thanh', 'Saigon', 'Thao Dien', 'Cho Lon']],
  ['Hoi An', 5, ['Lantern', 'An Bang', 'Old Bridge', 'Cua Dai']],
  ['Da Lat', 5, ['Xuan Huong', 'Langbiang', 'Pine Hill', 'Mimosa']],
]
const KINDS = ['Hotel', 'Riverside', 'Boutique', 'Residence']
const ROOMS = [
  ['101', 'STANDARD', 2, 1, 'Double bed, street view'],
  ['102', 'STANDARD', 2, 1, 'Twin beds'],
  ['201', 'DELUXE', 3, 1.6, 'Balcony, work desk'],
  ['301', 'SUITE', 4, 3, 'Separate living room, bathtub'],
]

async function call(method, path, body, token) {
  const response = await fetch(`${base}/api/v1${path}`, {
    method,
    headers: { 'Content-Type': 'application/json', ...(token && { Authorization: `Bearer ${token}` }) },
    body: body && JSON.stringify(body),
  })
  if (!response.ok) throw new Error(`${method} ${path}: ${response.status} ${await response.text()}`)
  return response.status === 204 ? null : response.json()
}

const { accessToken } = await call('POST', '/auth/login', { email: 'manager@hotel.com', password: 'password123' })
const existing = new Set()
for (let page = 0, last = false; !last; page++) {
  const result = await call('GET', `/manager/hotels?size=50&page=${page}`, undefined, accessToken)
  result.content.forEach((hotel) => existing.add(hotel.name))
  last = result.last
}

const wanted = CITIES.flatMap(([city, count, places]) =>
  Array.from({ length: count }, (_, i) => ({
    name: `${places[i % places.length]} ${KINDS[Math.floor(i / places.length)]}`,
    description: `In the ${places[i % places.length]} area of ${city}, close to restaurants, markets and sights.`,
    city,
    address: `${12 + i * 7} ${places[i % places.length]}`,
    starRating: 3 + (i % 3),
    amenityIds: [1, 2, 3, 4, 5, 6, 7].filter((a) => a === 1 || (a * 3 + i) % 4 < 2),
    price: 32 + ((i * 37) % 90),
  })),
).filter((hotel) => !existing.has(hotel.name))

await Promise.all(
  wanted.map(async ({ price, ...hotel }) => {
    const { id } = await call('POST', '/hotels', hotel, accessToken)
    for (const [roomNumber, roomType, capacity, factor, features] of ROOMS) {
      await call('POST', `/hotels/${id}/rooms`, { roomNumber, roomType, capacity, price: Math.round(price * factor), features }, accessToken)
    }
  }),
)
console.log(`${wanted.length} hotels added, ${existing.size} were there already`)
