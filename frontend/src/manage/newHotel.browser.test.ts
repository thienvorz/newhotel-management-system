import { http, HttpResponse } from 'msw'
import { beforeEach, expect, test } from 'vitest'
import { server } from '../test/server.ts'
import { EMPTY_HOTEL, type Hotel } from './forms.ts'
import { createHotel, hotelDrafts } from './newHotel.ts'

const { check: checkDraft, sendAgain, forget: forgetDraft } = hotelDrafts
const form = { ...EMPTY_HOTEL, name: 'Zen', city: 'Hue' }
let email = ''
let hotels: Hotel[] = []
let posts = 0
/** What the server does with the next hotels sent to it. */
let mode: 'answer' | 'lose the answer' | 'lose the request' | 'refuse' = 'answer'

const add = (name: string, city = 'Hue') => {
  const hotel = { id: 1000 + hotels.length, name, city, address: '', description: '', starRating: 3, phone: null, checkInTime: null, checkOutTime: null, houseRules: null, active: true, amenityIds: [], version: 0, photos: [], photosVersion: 0 }
  hotels.push(hotel)
  return hotel
}

beforeEach(() => {
  email = `${crypto.randomUUID()}@example.com`
  hotels = []
  posts = 0
  mode = 'answer'
  for (let i = 0; i < 60; i++) add(`Hotel ${i}`) // more than one page of 50; "Zen" comes last
  server.use(
    http.get('*/api/v1/manager/hotels', ({ request }) => {
      const page = Number(new URL(request.url).searchParams.get('page'))
      return HttpResponse.json({ content: hotels.slice(page * 50, page * 50 + 50), last: (page + 1) * 50 >= hotels.length })
    }),
    http.post('*/api/v1/hotels', async ({ request }) => {
      posts++
      if (mode === 'refuse') return HttpResponse.json({}, { status: 400 })
      if (mode === 'lose the request') return HttpResponse.error()
      const { name } = (await request.json()) as { name: string }
      const hotel = add(name)
      return mode === 'lose the answer' ? HttpResponse.error() : HttpResponse.json(hotel)
    }),
  )
})
const zens = () => hotels.filter(({ name }) => name === 'Zen').length

test('a double click makes one hotel', async () => {
  const [first, second] = await Promise.all([createHotel(email, form), createHotel(email, form)])
  expect(first).toEqual({ kind: 'created', id: 1060 })
  expect(second).toMatchObject({ kind: 'exists', hotel: { id: 1060 } })
  expect(posts).toBe(1)
})

test('finds its hotel on the last page when the answer is lost', async () => {
  mode = 'lose the answer'
  expect(await createHotel(email, form, false, [0])).toEqual({ kind: 'created', id: 1060 })
  expect(await checkDraft(email)).toBeNull()
  expect(posts).toBe(1)
})

test('does not take an older hotel of the same name for the new one', async () => {
  const old = add('ZEN ')
  expect(await createHotel(email, form)).toMatchObject({ kind: 'exists', hotel: { id: old.id } })
  expect(posts).toBe(0)
  mode = 'lose the request'
  expect(await createHotel(email, form, true, [0])).toMatchObject({ kind: 'unsure' })
})

test('never sends again by itself, only when told to', async () => {
  mode = 'lose the request'
  expect(await createHotel(email, form, false, [0])).toMatchObject({ kind: 'unsure' })
  expect(await checkDraft(email)).toMatchObject({ kind: 'unsure', draft: { form } }) // as after a reload
  expect(await createHotel(email, { ...form, name: 'Other' })).toMatchObject({ kind: 'unsure' }) // from another tab
  expect(posts).toBe(1)
  mode = 'answer'
  expect(await sendAgain(email)).toMatchObject({ kind: 'created' })
  expect(await sendAgain(email)).toBeNull()
  expect(posts).toBe(2)
  expect(zens()).toBe(1)
})

test('sends nothing when the hotel has turned up in the meantime', async () => {
  mode = 'lose the request'
  await createHotel(email, form, false, [0])
  add('Zen')
  expect(await sendAgain(email)).toMatchObject({ kind: 'created' })
  expect(posts).toBe(1)
})

test('forgets a refused hotel, and one the manager gives up', async () => {
  mode = 'refuse'
  await expect(createHotel(email, form)).rejects.toMatchObject({ status: 400 })
  expect(await checkDraft(email)).toBeNull()
  mode = 'lose the request'
  await createHotel(email, form, false, [0])
  await forgetDraft(email)
  expect(await checkDraft(email)).toBeNull()
})
