const queues = new Map<string, Promise<unknown>>()

/** Actions with the same name run one at a time across all tabs. Web Locks need HTTPS or localhost; without them, only within this tab. */
export function oneAtATime<T>(name: string, action: () => Promise<T>): Promise<T> {
  if (navigator.locks) return navigator.locks.request(name, action) as Promise<T>
  const result = (queues.get(name) ?? Promise.resolve()).then(action)
  queues.set(name, result.catch(() => undefined))
  return result
}
