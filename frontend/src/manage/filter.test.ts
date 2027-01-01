import { expect, test } from 'vitest'
import { filterParams, parseFilter } from './filter.ts'

const TODAY = '2027-01-10'
const parse = (query: string) => parseFilter(new URLSearchParams(query), TODAY)
const today = { from: TODAY, to: TODAY, status: undefined, page: 0 }

test('shows today unless told otherwise', () => {
  expect(parse('')).toEqual(today)
  expect(parse('from=2027-02-01&to=2027-02-03&status=CONFIRMED&page=3')).toEqual({ from: '2027-02-01', to: '2027-02-03', status: 'CONFIRMED', page: 2 })
  expect(parse('from=2027-02-01')).toEqual({ ...today, from: '2027-02-01', to: '2027-02-01' })
})

test('drops what makes no sense', () => {
  for (const bad of ['from=2027-02-30', 'from=2027-02-02&to=2027-02-01', 'from=2027-01-01&to=2028-01-03', 'to=2027-02-01', 'status=PENDING', 'status=toString', 'page=0', 'page=1.5', 'page=x']) {
    expect(parse(bad), bad).toEqual(today)
  }
  expect(parse('from=2027-01-01&to=2028-01-02').to).toBe('2028-01-02') // 366 days
})

test('the address holds the same filter, and no dates when they are today', () => {
  const filter = { from: '2027-02-01', to: '2027-02-03', status: 'CHECKED_IN', page: 1 } as const
  expect(parse(filterParams(filter, TODAY))).toEqual(filter)
  expect(filterParams({ ...today, status: 'CONFIRMED' }, TODAY)).toBe('?status=CONFIRMED')
})
