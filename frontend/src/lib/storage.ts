/**
 * One object store in a database of its own. IndexedDB rather than localStorage because a
 * transaction sees every write finished before it, in any tab; see docs/decisions.md.
 */
export function objectStore(database: string, name: string) {
  let connection: Promise<IDBDatabase> | undefined

  function open(): Promise<IDBDatabase> {
    connection ??= new Promise<IDBDatabase>((resolve, reject) => {
      const request = indexedDB.open(database, 1)
      request.onupgradeneeded = () => request.result.createObjectStore(name)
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

  /** Runs the action in one transaction. Resolves, with what "finish" was given last, once it is saved. */
  return async function run<T>(mode: IDBTransactionMode, action: (store: IDBObjectStore, finish: (result: T) => void) => void): Promise<T> {
    const db = await open()
    return new Promise((resolve, reject) => {
      const transaction = db.transaction(name, mode)
      let result: T
      transaction.oncomplete = () => resolve(result)
      transaction.onabort = () => reject(transaction.error ?? new Error('IndexedDB transaction aborted'))
      action(transaction.objectStore(name), (value) => (result = value))
    })
  }
}
