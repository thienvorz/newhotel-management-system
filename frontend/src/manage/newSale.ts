import { api, unwrap } from '../api/client.ts'
import { ApiFailure, isAnswer } from '../api/failure.ts'
import type { components } from '../api/schema'
import { objectStore } from '../lib/storage.ts'
import type { Room } from './forms.ts'
import { allSales, readFreeRooms, TIMEOUT_MS } from './queries.ts'
import { kindOf, saleRequest, type SaleForm } from './saleForm.ts'
import { sentOnce, type Sent } from './sentOnce.ts'

type Schemas = components['schemas']
type Sale = Schemas['FlashSaleResponse']

export interface SaleDraft {
  hotelId: number
  request: Schemas['FlashSaleRequest']
}

/** "gone": these rooms can't be sold any more, or are not as they were shown, and nothing was created. */
export type SaleOutcome = Sent<SaleDraft> | { kind: 'gone'; rooms: Room[] }

const sameMoment = (a: string, b: string) => Date.parse(a) === Date.parse(b)
const isFrom = ({ request }: SaleDraft, sale: Sale) =>
  sale.name === request.name && sale.checkIn === request.checkIn && sale.checkOut === request.checkOut && sale.price === request.price &&
  sale.rooms === request.roomIds.length && sameMoment(sale.startsAt, request.startsAt) && sameMoment(sale.endsAt, request.endsAt)

/**
 * One per account and hotel. A sale takes its rooms at once, so the server refuses the same one a
 * second time. But the page would not know why, and after a reload a manager might pick other rooms.
 */
export const saleDrafts = sentOnce<SaleDraft>({
  name: 'new-sale',
  store: objectStore('hotel-manage-sales', 'new-sales'),
  find: async (draft) => {
    for await (const sale of allSales(draft.hotelId)) if (isFrom(draft, sale)) return sale.id
    return null
  },
  post: async ({ hotelId, request }) =>
    (await unwrap(api.POST('/api/v1/manager/hotels/{hotelId}/flash-sales', { params: { path: { hotelId } }, body: request, signal: AbortSignal.timeout(TIMEOUT_MS) }))).id,
})

export const saleKey = (email: string, hotelId: number) => `${email} ${hotelId}`

/** A refusal doesn't say which rooms were the problem, so the free ones are asked for before, and again after a refusal. */
export async function createSale(email: string, hotelId: number, form: SaleForm, late?: number[]): Promise<SaleOutcome> {
  const request = saleRequest(form)
  const gone = async () => {
    const { rooms } = await readFreeRooms(hotelId, request)
    return form.rooms.filter((chosen) => !rooms.some((room) => room.id === chosen.id && kindOf(room) === kindOf(chosen) && room.price > request.price))
  }
  try {
    return await saleDrafts.create<SaleOutcome>(
      saleKey(email, hotelId),
      async () => {
        const rooms = await gone()
        return rooms.length ? { instead: { kind: 'gone', rooms } } : { draft: { hotelId, request } }
      },
      late,
    )
  } catch (error) {
    if (!isAnswer(error) || (error.status !== 409 && error.status !== 400)) throw error
    const rooms = await gone()
    if (rooms.length) return { kind: 'gone', rooms }
    throw error
  }
}

/** Ending a sale twice does no harm. After a lost answer, the list tells whether it is over. */
export async function endSale(hotelId: number, id: number): Promise<void> {
  try {
    await unwrap(api.DELETE('/api/v1/manager/hotels/{hotelId}/flash-sales/{id}', { params: { path: { hotelId, id } }, signal: AbortSignal.timeout(TIMEOUT_MS) }))
  } catch (error) {
    if (error instanceof ApiFailure && isAnswer(error)) throw error
    for await (const sale of allSales(hotelId)) if (sale.id === id && Date.parse(sale.endsAt) <= Date.now()) return
    throw error
  }
}
