/*
 * Times are typed as the clock on the manager's wall shows them, and sent in UTC. Twice a year many
 * places skip an hour or go through one twice, so a wall clock time can mean no moment, or two.
 */
const MINUTE = 60_000
const DAY = 86_400_000

/** Minutes to add to the local time to get UTC, at a given moment. */
const offsetHere = (ms: number) => new Date(ms).getTimezoneOffset()

export type LocalTime = { kind: 'ok'; ms: number } | { kind: 'twice'; ms: number } | { kind: 'skipped' } | { kind: 'empty' }

/** Reads the value of a datetime-local field, such as "2027-01-10T09:30". "twice" gives the first of the two. */
export function readLocal(text: string, offsetAt = offsetHere): LocalTime {
  const asUtc = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(text) ? Date.parse(`${text}:00Z`) : NaN
  if (Number.isNaN(asUtc)) return { kind: 'empty' }
  // The offsets on either side of a change. Each is right if it also holds at the moment it leads to.
  const moments = [...new Set([asUtc - DAY, asUtc + DAY].map(offsetAt))]
    .map((offset) => ({ offset, ms: asUtc + offset * MINUTE }))
    .filter(({ offset, ms }) => offsetAt(ms) === offset)
    .map(({ ms }) => ms)
    .sort((a, b) => a - b)
  if (moments[0] === undefined) return { kind: 'skipped' }
  return { kind: moments.length > 1 ? 'twice' : 'ok', ms: moments[0] }
}

const local = new Intl.DateTimeFormat('en-US', { dateStyle: 'medium', timeStyle: 'short' })
const utc = new Intl.DateTimeFormat('en-US', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'UTC' })
export const formatMoment = (moment: string | number) => local.format(typeof moment === 'string' ? Date.parse(moment) : moment)
export const formatUtc = (ms: number) => `${utc.format(ms)} UTC`
export const timeZoneHere = () => Intl.DateTimeFormat().resolvedOptions().timeZone
