import { expect, it } from 'vitest'
import { count } from './text.ts'

it('counts', () => {
  expect([0, 1, 2, 2042].map((n) => count(n, 'hotel'))).toEqual(['0 hotels', '1 hotel', '2 hotels', '2,042 hotels'])
})
