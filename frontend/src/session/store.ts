import { objectStore } from '../lib/storage.ts'

/**
 * The session as all tabs share it, in IndexedDB.
 *
 * Not localStorage: a tab can read an old value there even while it holds a Web Lock, because each
 * process keeps its own copy. That would send a used refresh token and end every session of the
 * user. IndexedDB transactions see every write finished before them, in any tab.
 * See docs/decisions.md for the experiment.
 */
export interface Tokens {
  accessToken: string
  refreshToken: string
}

const KEY = 'tokens'
const run = objectStore('hotel', 'session')

export const readTokens = () =>
  run<Tokens | undefined>('readonly', (store, finish) => {
    const read = store.get(KEY) as IDBRequest<Tokens | undefined>
    read.onsuccess = () => finish(read.result)
  })
export const writeTokens = (tokens: Tokens) => run<void>('readwrite', (store) => void store.put(tokens, KEY))
export const deleteTokens = () => run<void>('readwrite', (store) => void store.delete(KEY))
