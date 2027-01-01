import { isAnswer } from '../api/failure.ts'
import { oneAtATime } from '../lib/lock.ts'
import type { objectStore } from '../lib/storage.ts'

/*
 * For things the backend creates without an Idempotency-Key. They are sent once. If no answer comes,
 * we look whether the thing is there; it is sent again only when the manager says so.
 */

/** "unsure": it was sent, or was about to be, and may or may not exist. */
export type Sent<D> = { kind: 'created'; id: number } | { kind: 'unsure'; draft: D }

interface Options<D> {
  /** Names the lock between tabs. */
  name: string
  /** One draft per key. All tabs share it, and it survives a reload. */
  store: ReturnType<typeof objectStore>
  /** The id of what came of the draft, or null if there is nothing. */
  find: (draft: D) => Promise<number | null>
  /** Returns the id of what was created. */
  post: (draft: D) => Promise<number>
}

const LATE_MS = [1_000, 2_000, 4_000]
const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

export function sentOnce<D extends object>({ name, store: run, find, post }: Options<D>) {
  const exclusively = <T>(key: string, action: () => Promise<T>) => oneAtATime(`${name} ${key}`, action)
  const save = (key: string, draft: D) => run<void>('readwrite', (store) => void store.put(draft, key))
  const remove = (key: string) => run<void>('readwrite', (store) => void store.delete(key))

  async function look(key: string, draft: D): Promise<Sent<D> | null> {
    const id = await find(draft)
    if (id === null) return null
    await remove(key)
    return { kind: 'created', id }
  }

  async function settle(key: string): Promise<Sent<D> | null> {
    const draft = await run<D | undefined>('readonly', (store, finish) => {
      const read = store.get(key) as IDBRequest<D | undefined>
      read.onsuccess = () => finish(read.result)
    })
    return draft ? ((await look(key, draft)) ?? { kind: 'unsure', draft }) : null
  }

  async function send(key: string, draft: D, sentBefore: boolean, late: number[]): Promise<Sent<D>> {
    await save(key, draft)
    try {
      const id = await post(draft)
      await remove(key)
      return { kind: 'created', id }
    } catch (error) {
      if (isAnswer(error)) {
        // Maybe refused because the attempt before did go through.
        const earlier = sentBefore && (await look(key, draft))
        if (earlier) return earlier
        await remove(key)
        throw error
      }
    }
    for (const ms of late) {
      await pause(ms) // it may still be under way
      const found = await look(key, draft).catch(() => null)
      if (found) return found
    }
    return { kind: 'unsure', draft }
  }

  return {
    /**
     * Sends what "prepare" makes, unless it returns a reason not to. A second call, from a double
     * click or another tab, waits for the first. Throws if it is certain that nothing was created.
     */
    create: <R>(key: string, prepare: () => Promise<{ draft: D } | { instead: R }>, late = LATE_MS): Promise<Sent<D> | R> =>
      exclusively(key, async () => {
        const unfinished = await settle(key)
        if (unfinished?.kind === 'unsure') return unfinished
        const prepared = await prepare()
        return 'instead' in prepared ? prepared.instead : send(key, prepared.draft, false, late)
      }),
    /** What became of a draft sent earlier, or null if there is none to ask about. Sends nothing. */
    check: (key: string) => exclusively(key, () => settle(key)),
    /** Sends it once more, unless it has turned up by now. */
    sendAgain: (key: string, late = LATE_MS) =>
      exclusively(key, async () => {
        const outcome = await settle(key)
        return outcome?.kind === 'unsure' ? send(key, outcome.draft, true, late) : outcome
      }),
    forget: (key: string) => exclusively(key, () => remove(key)),
  }
}
