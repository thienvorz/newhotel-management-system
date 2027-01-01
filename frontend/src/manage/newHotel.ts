import { api, unwrap } from '../api/client.ts'
import { isAnswer } from '../api/failure.ts'
import { oneAtATime } from '../lib/lock.ts'
import { objectStore } from '../lib/storage.ts'
import { hotelRequest, type Hotel, type HotelForm } from './forms.ts'
import { allHotels, TIMEOUT_MS } from './queries.ts'

/*
 * Creating a hotel takes no Idempotency-Key, and the backend accepts two hotels with the same name
 * and address. So a hotel is sent once. If no answer comes, we look whether it is there; it is sent
 * again only when the manager says so.
 */

/** A hotel that was sent, or was about to be, and may or may not exist. */
export interface Draft {
  form: HotelForm
  /** Hotels like it that were there before. Only another one can be the result. */
  before: number[]
}

export type Outcome =
  | { kind: 'created'; id: number }
  /** There is a hotel like this already. Nothing was sent. */
  | { kind: 'exists'; hotel: Hotel }
  | { kind: 'unsure'; draft: Draft }

/** One per account. All tabs share it, and it survives a reload. */
const run = objectStore('hotel-manage', 'new-hotels')
const readDraft = (email: string) =>
  run<Draft | undefined>('readonly', (store, finish) => {
    const read = store.get(email) as IDBRequest<Draft | undefined>
    read.onsuccess = () => finish(read.result)
  })
const saveDraft = (email: string, draft: Draft) => run<void>('readwrite', (store) => void store.put(draft, email))
const deleteDraft = (email: string) => run<void>('readwrite', (store) => void store.delete(email))

const LATE_MS = [1_000, 2_000, 4_000]
const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))
const exclusively = <T>(email: string, action: () => Promise<T>) => oneAtATime(`new-hotel ${email}`, action)

const plain = (text: string) => text.trim().toLowerCase()
const isLike = (form: HotelForm, hotel: Hotel) =>
  plain(hotel.name) === plain(form.name) && plain(hotel.city) === plain(form.city) && plain(hotel.address ?? '') === plain(form.address)

/**
 * Creates a hotel. A second call, from a double click or another tab, waits for the first and then
 * finds its hotel. Throws if it is certain that nothing was created.
 *
 * @param evenIfAlike the manager knows of the other hotel with this name and address
 */
export const createHotel = (email: string, form: HotelForm, evenIfAlike = false, late = LATE_MS): Promise<Outcome> =>
  exclusively(email, async () => {
    const unfinished = await settle(email)
    if (unfinished?.kind === 'unsure') return unfinished
    const alike: Hotel[] = []
    for await (const hotel of allHotels()) if (isLike(form, hotel)) alike.push(hotel)
    if (alike[0] && !evenIfAlike) return { kind: 'exists', hotel: alike[0] }
    return send(email, { form, before: alike.map(({ id }) => id) }, late)
  })

/** What became of a hotel sent earlier, or null if there is none to ask about. Sends nothing. */
export const checkDraft = (email: string): Promise<Outcome | null> => exclusively(email, () => settle(email))

/** Sends it once more, unless it has turned up by now. */
export const sendAgain = (email: string, late = LATE_MS): Promise<Outcome | null> =>
  exclusively(email, async () => {
    const outcome = await settle(email)
    return outcome?.kind === 'unsure' ? send(email, outcome.draft, late) : outcome
  })

export const forgetDraft = (email: string) => exclusively(email, () => deleteDraft(email))

async function settle(email: string): Promise<Outcome | null> {
  const draft = await readDraft(email)
  return draft ? ((await look(email, draft)) ?? { kind: 'unsure', draft }) : null
}

async function look(email: string, { form, before }: Draft): Promise<Outcome | null> {
  for await (const hotel of allHotels()) {
    if (!isLike(form, hotel) || before.includes(hotel.id)) continue
    await deleteDraft(email)
    return { kind: 'created', id: hotel.id }
  }
  return null
}

async function send(email: string, draft: Draft, late: number[]): Promise<Outcome> {
  await saveDraft(email, draft)
  try {
    const { id } = await unwrap(api.POST('/api/v1/hotels', { body: hotelRequest(draft.form), signal: AbortSignal.timeout(TIMEOUT_MS) }))
    await deleteDraft(email)
    return { kind: 'created', id }
  } catch (error) {
    if (isAnswer(error)) {
      await deleteDraft(email)
      throw error
    }
  }
  for (const ms of late) {
    await pause(ms) // it may still be under way
    const found = await look(email, draft).catch(() => null)
    if (found) return found
  }
  return { kind: 'unsure', draft }
}
