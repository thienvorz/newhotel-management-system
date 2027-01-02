import type { components } from '../api/schema'
import type { Day } from '../lib/dates.ts'
import { newKey } from '../lib/key.ts'
import { objectStore } from '../lib/storage.ts'

export type Gateway = components['schemas']['ReservationRequest']['gateway']

/** What the customer agreed to. */
export interface Order {
  hotelId: number
  roomId: number
  checkIn: Day
  checkOut: Day
  guests: number
  gateway: Gateway
  /** The price of the stay, before points. */
  expectedTotal: number
  /** Missing in orders that were saved before there were points. */
  points?: number
}

/** An order that was sent, or was about to be, and whose outcome is not known yet. */
export interface Intent extends Order {
  /** The Idempotency-Key. However often the order is sent with it, the backend makes one booking. */
  key: string
  createdAt: number
}

/** One per account: a second order must wait until it is clear what became of the first. */
const run = objectStore('hotel-bookings', 'intents')

/**
 * Saves the order before it is sent. If there is an unfinished one, possibly from another tab, that
 * one is returned instead: in one transaction, so two tabs can't both think they were first.
 */
export function saveIntent(email: string, order: Order): Promise<{ intent: Intent; isNew: boolean }> {
  const intent: Intent = { ...order, key: newKey(), createdAt: Date.now() }
  return run('readwrite', (store, finish) => {
    const read = store.get(email) as IDBRequest<Intent | undefined>
    read.onsuccess = () => {
      if (read.result) return finish({ intent: read.result, isNew: false })
      store.put(intent, email)
      finish({ intent, isNew: true })
    }
  })
}

export const readIntent = (email: string) =>
  run<Intent | null>('readonly', (store, finish) => {
    const read = store.get(email) as IDBRequest<Intent | undefined>
    read.onsuccess = () => finish(read.result ?? null)
  })

/** Only this one: another tab may have finished it and started the next. */
export const deleteIntent = (email: string, key: string) =>
  run<void>('readwrite', (store) => {
    const read = store.get(email) as IDBRequest<Intent | undefined>
    read.onsuccess = () => {
      if (read.result?.key === key) store.delete(email)
    }
  })

export const sameOrder = (a: Order, b: Order) =>
  a.roomId === b.roomId && a.checkIn === b.checkIn && a.checkOut === b.checkOut && a.guests === b.guests && a.gateway === b.gateway && a.expectedTotal === b.expectedTotal && (a.points ?? 0) === (b.points ?? 0)
