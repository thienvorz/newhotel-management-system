/*
 * setTimeout for a tab in the background. Chrome lets the timers of a tab that has been hidden for
 * five minutes run once a minute, which is too seldom to keep a place in the queue. Timers in a
 * worker are not held back, and neither are the messages it sends.
 */
let worker: Worker | undefined
let serial = 0
const pending = new Map<number, () => void>()

function ring(id: number) {
  const action = pending.get(id)
  pending.delete(id)
  action?.()
}

/** Returns a function that cancels it. */
export function alarm(ms: number, action: () => void): () => void {
  const id = serial++
  const wait = Math.max(0, ms)
  pending.set(id, action)
  const timer = setTimeout(() => ring(id), wait) // in case there is no worker; whichever is first counts
  try {
    worker ??= Object.assign(new Worker(new URL('./alarm.worker.ts', import.meta.url), { type: 'module' }), {
      onmessage: ({ data }: MessageEvent<number>) => ring(data),
    })
    worker.postMessage({ id, ms: wait })
  } catch {
    // not supported
  }
  return () => {
    clearTimeout(timer)
    pending.delete(id)
  }
}
