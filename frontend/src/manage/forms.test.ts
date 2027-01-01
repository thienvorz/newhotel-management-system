import { expect, test } from 'vitest'
import { byRoomNumber, EMPTY_HOTEL, EMPTY_ROOM, hotelErrors, photoUrl, priceOf, roomErrors, roomForm, tidyRoom } from './forms.ts'

test('takes the prices the backend can store', () => {
  expect(['120', ' 99.50 ', '0.01', '99999999.99'].map(priceOf)).toEqual([120, 99.5, 0.01, 99999999.99])
  expect(['', '0', '-5', '1.234', '1e3', '12,50', '$5', '100000000', 'NaN'].map(priceOf)).toEqual(Array(9).fill(null))
})

test('takes only photos the security policy lets through', () => {
  expect(photoUrl(' https://cdn.example/a b.jpg ')).toBe('https://cdn.example/a%20b.jpg')
  for (const bad of ['', 'photo.jpg', 'http://cdn.example/a.jpg', 'javascript:alert(1)', 'data:image/png;base64,AA', `https://cdn.example/${'a'.repeat(1024)}`]) {
    expect(photoUrl(bad)).toBeNull()
  }
})

test('names what is missing', () => {
  expect(Object.keys(hotelErrors({ ...EMPTY_HOTEL, name: '  ' }))).toEqual(['name', 'city'])
  expect(Object.keys(roomErrors({ ...EMPTY_ROOM, capacity: '0' }))).toEqual(['roomNumber', 'capacity', 'price'])
  expect(roomErrors({ ...EMPTY_ROOM, roomNumber: '1', price: '10' })).toEqual({})
})

test('a tidied form equals what comes back from the server', () => {
  const typed = { ...EMPTY_ROOM, roomNumber: ' 101 ', capacity: '02', price: '120.50' }
  const room = { id: 1, hotelId: 1, roomNumber: '101', roomType: 'STANDARD', capacity: 2, price: 120.5, status: 'AVAILABLE', features: null } as const
  expect(tidyRoom(typed)).toEqual(roomForm(room))
})

test('sorts room numbers as people do', () => {
  expect(['10', '2', 'A10', 'A2', '101'].map((roomNumber) => ({ roomNumber })).sort(byRoomNumber).map((r) => r.roomNumber)).toEqual(['2', '10', '101', 'A2', 'A10'])
})
