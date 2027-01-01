import { http, HttpResponse } from 'msw'
import { beforeEach, expect, test } from 'vitest'
import { server } from '../test/server.ts'
import { roomForm, type Room, type RoomForm } from './forms.ts'
import { addRoom, updateRoom } from './saveRoom.ts'

const room = (id: number, roomNumber: string): Room => ({ id, hotelId: 7, roomNumber, roomType: 'DELUXE', capacity: 2, price: 99.5, status: 'AVAILABLE', features: null })
let rooms: Room[] = []
let lost = false

beforeEach(() => {
  rooms = [room(1, '101'), room(2, '102')]
  lost = false
  const save = (id: number, form: RoomForm) => {
    if (rooms.some((other) => other.id !== id && other.roomNumber === form.roomNumber)) return HttpResponse.json({}, { status: 409 })
    rooms = [...rooms.filter((other) => other.id !== id), { ...room(id, form.roomNumber), ...form, capacity: Number(form.capacity), price: Number(form.price) }]
    return lost ? HttpResponse.error() : HttpResponse.json({})
  }
  server.use(
    http.get('*/api/v1/hotels/7/rooms', () => HttpResponse.json(rooms)),
    http.post('*/api/v1/hotels/7/rooms', async ({ request }) => save(3, (await request.json()) as RoomForm)),
    http.put('*/api/v1/hotels/7/rooms/:id', async ({ request, params }) => save(Number(params.id), (await request.json()) as RoomForm)),
  )
})
const form = (roomNumber: string) => roomForm(room(0, roomNumber))

test('a room whose answer was lost is there, also when it is sent again', async () => {
  lost = true
  expect(await addRoom(7, form('103'), false)).toEqual({ kind: 'saved' })
  rooms = rooms.map((r) => (r.id === 3 ? { ...r, id: 4 } : r)) // the server now sees another room with this number
  expect(await addRoom(7, form('103'), true)).toEqual({ kind: 'saved' })
  expect(rooms).toHaveLength(3)
})

test('says when the number is taken', async () => {
  expect(await addRoom(7, form('101'), false)).toEqual({ kind: 'number-taken' })
  expect(await updateRoom(7, 2, form('102'), form('101'))).toEqual({ kind: 'number-taken' })
})

test('does not overwrite what someone else saved', async () => {
  rooms = [room(1, '101'), { ...room(2, '102'), price: 80 }]
  expect(await updateRoom(7, 2, form('102'), { ...form('102'), capacity: '4' })).toEqual({ kind: 'changed', theirs: { ...form('102'), price: '80' } })
  expect(await updateRoom(7, 9, form('109'), form('110')).catch((e: unknown) => e)).toMatchObject({ status: 404 })
})
