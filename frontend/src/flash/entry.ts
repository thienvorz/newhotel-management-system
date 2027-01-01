import type { Gateway } from '../booking/intents.ts'
import { objectStore } from '../lib/storage.ts'

export interface Attempt {
  guests: number
  gateway: Gateway
  /** The customer's latest booking before this one. Only a later one can be its result. */
  after: number
  createdAt: number
}

/** What this device knows about one customer in one sale. All tabs share it, and it survives a reload. */
export interface Entry {
  ticket?: string
  /** It has been this ticket's turn. Tells a turn that ran out from a place that was lost. */
  admitted?: boolean
  /** An order whose outcome is not known yet. Saved before it is sent. */
  attempt?: Attempt
  bookingId?: number
}

const run = objectStore('hotel-flash-sales', 'entries')

export const readEntry = (email: string, saleId: number) =>
  run<Entry | undefined>('readonly', (store, finish) => {
    const read = store.get([email, saleId]) as IDBRequest<Entry | undefined>
    read.onsuccess = () => finish(read.result)
  })

/** Reads and writes in one transaction, so that no other tab gets in between. Returns what is saved now. */
export const updateEntry = (email: string, saleId: number, change: (entry: Entry) => Entry) =>
  run<Entry>('readwrite', (store, finish) => {
    const read = store.get([email, saleId]) as IDBRequest<Entry | undefined>
    read.onsuccess = () => {
      const next = change(read.result ?? {})
      store.put(next, [email, saleId])
      finish(next)
    }
  })
