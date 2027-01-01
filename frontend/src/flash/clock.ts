import { useSyncExternalStore } from 'react'

/*
 * Page time: milliseconds since the page was opened, as performance.now() counts them. All moments
 * of a sale are converted to it with the help of the server's clock, so it makes no difference if
 * the clock of this device is wrong, or is corrected while the customer waits.
 */
export const now = () => performance.now()

/** What to add to page time to get the server's time. Call it right after the response arrived. */
export function serverOffset(response: Response): number {
  const date = Date.parse(response.headers.get('Date') ?? '')
  // The header has no fraction of a second. Half a second is the best guess.
  const serverNow = Number.isNaN(date) ? Date.now() : date + 500
  return serverNow - now()
}

/** Converts a moment the server names to page time. Call it right after the response arrived. */
export function pageTime(response: Response): (moment: string) => number {
  const offset = serverOffset(response)
  return (moment) => Date.parse(moment) - offset
}

const everyQuarter = (tick: () => void) => {
  const timer = setInterval(tick, 250)
  return () => clearInterval(timer)
}

/** Reads something that depends on the time. Renders again only when the result changes, so it has to be a plain value. */
export const useTimed = <T extends string | number>(read: (now: number) => T): T => useSyncExternalStore(everyQuarter, () => read(now()))

export const secondsUntil = (moment: number, at: number) => Math.max(0, Math.ceil((moment - at) / 1000))

const two = (n: number) => String(n).padStart(2, '0')

/** "2d 3h", "3:04:05", "4:05". */
export function formatLeft(seconds: number): string {
  const hours = Math.floor(seconds / 3600)
  if (hours >= 24) return `${Math.floor(hours / 24)}d ${hours % 24}h`
  const minutes = Math.floor(seconds / 60) % 60
  return hours > 0 ? `${hours}:${two(minutes)}:${two(seconds % 60)}` : `${minutes}:${two(seconds % 60)}`
}
