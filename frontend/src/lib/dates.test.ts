import { describe, expect, it } from 'vitest'
import { addDays, firstCheckIn, formatDay, isDay, isStay, nightsBetween } from './dates.ts'

describe('days', () => {
  it('rejects days that do not exist', () => {
    expect(['2027-02-28', '2028-02-29'].every(isDay)).toBe(true)
    expect(['2027-02-29', '2027-13-01', '2027-1-1', '', 'abc', '2027-01-01T00:00'].some(isDay)).toBe(false)
  })

  it('counts nights across months and daylight saving changes', () => {
    expect(nightsBetween('2027-02-27', '2027-03-02')).toBe(3)
    expect(nightsBetween('2027-03-27', '2027-03-29')).toBe(2)
    expect(addDays('2027-12-31', 1)).toBe('2028-01-01')
  })

  it('allows stays of 1 to 30 nights, as the backend does', () => {
    expect(isStay('2027-01-10', '2027-01-10')).toBe(false)
    expect(isStay('2027-01-10', '2027-01-09')).toBe(false)
    expect(isStay('2027-01-10', '2027-01-11')).toBe(true)
    expect(isStay('2027-01-01', '2027-01-31')).toBe(true)
    expect(isStay('2027-01-01', '2027-02-01')).toBe(false)
  })

  it('never offers a check-in the backend, which runs in UTC, would refuse', () => {
    for (let hour = 0; hour < 24; hour++) {
      const now = new Date(Date.UTC(2027, 0, 10, hour, 30))
      expect(firstCheckIn(now) > now.toISOString().slice(0, 10)).toBe(true)
    }
  })

  it('formats the same day in any time zone', () => {
    expect(formatDay('2027-01-08')).toBe('Fri, Jan 8, 2027')
  })
})
