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

const STORE = 'session'
const KEY = 'tokens'

let connection: Promise<IDBDatabase> | undefined

function open(): Promise<IDBDatabase> {
  connection ??= new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open('hotel', 1)
    request.onupgradeneeded = () => request.result.createObjectStore(STORE)
    request.onsuccess = () => {
      const db = request.result
      // The browser may close it, for example when the user clears site data.
      db.onclose = () => (connection = undefined)
      db.onversionchange = () => {
        db.close()
        connection = undefined
      }
      resolve(db)
    }
    request.onerror = () => reject(request.error ?? new Error('IndexedDB is not available'))
  }).catch((error: unknown) => {
    connection = undefined
    throw error
  })
  return connection
}

async function run<T>(mode: IDBTransactionMode, action: (store: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await open()
  return new Promise((resolve, reject) => {
    const transaction = db.transaction(STORE, mode)
    const request = action(transaction.objectStore(STORE))
    transaction.oncomplete = () => resolve(request.result)
    transaction.onabort = () => reject(transaction.error ?? new Error('IndexedDB transaction aborted'))
  })
}

export const readTokens = () => run<Tokens | undefined>('readonly', (store) => store.get(KEY) as IDBRequest<Tokens | undefined>)
export const writeTokens = (tokens: Tokens) => run('readwrite', (store) => store.put(tokens, KEY))
export const deleteTokens = () => run('readwrite', (store) => store.delete(KEY))
