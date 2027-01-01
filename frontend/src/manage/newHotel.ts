import { api, unwrap } from '../api/client.ts'
import { objectStore } from '../lib/storage.ts'
import { hotelRequest, type Hotel, type HotelForm } from './forms.ts'
import { allHotels, TIMEOUT_MS } from './queries.ts'
import { sentOnce, type Sent } from './sentOnce.ts'

export interface HotelDraft {
  form: HotelForm
  /** Hotels like it that were there before. Only another one can be the result. */
  before: number[]
}

/** "exists": there is a hotel like this already, and nothing was sent. */
export type HotelOutcome = Sent<HotelDraft> | { kind: 'exists'; hotel: Hotel }

const plain = (text: string) => text.trim().toLowerCase()
const isLike = (form: HotelForm, hotel: Hotel) =>
  plain(hotel.name) === plain(form.name) && plain(hotel.city) === plain(form.city) && plain(hotel.address ?? '') === plain(form.address)

/** One per account. The backend accepts two hotels with the same name and address, so only we can prevent a second one. */
export const hotelDrafts = sentOnce<HotelDraft>({
  name: 'new-hotel',
  store: objectStore('hotel-manage', 'new-hotels'),
  find: async ({ form, before }) => {
    for await (const hotel of allHotels()) if (isLike(form, hotel) && !before.includes(hotel.id)) return hotel.id
    return null
  },
  post: async ({ form }) => (await unwrap(api.POST('/api/v1/hotels', { body: hotelRequest(form), signal: AbortSignal.timeout(TIMEOUT_MS) }))).id,
})

/** @param evenIfAlike the manager knows of the other hotel with this name and address */
export const createHotel = (email: string, form: HotelForm, evenIfAlike = false, late?: number[]): Promise<HotelOutcome> =>
  hotelDrafts.create<HotelOutcome>(
    email,
    async () => {
      const alike: Hotel[] = []
      for await (const hotel of allHotels()) if (isLike(form, hotel)) alike.push(hotel)
      if (alike[0] && !evenIfAlike) return { instead: { kind: 'exists', hotel: alike[0] } }
      return { draft: { form, before: alike.map(({ id }) => id) } }
    },
    late,
  )
