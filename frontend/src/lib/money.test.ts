import { expect, it } from 'vitest'
import { afterPoints, formatMoney, maxPoints, stayTotal } from './money.ts'

it('adds up cents exactly', () => {
  expect(0.1 * 3).not.toBe(0.3)
  expect(stayTotal(0.1, 3)).toBe(0.3)
  expect(stayTotal(1234.56, 30)).toBe(37036.8)
  expect(stayTotal(99_999_999.99, 30)).toBe(2_999_999_999.7)
})

it('shows cents only when there are any', () => {
  expect(formatMoney(3500)).toBe('$3,500')
  expect(formatMoney(80.5)).toBe('$80.50')
})

it('takes points off a price without losing a cent', () => {
  expect(afterPoints(300.3, 15_015)).toBe(150.15)
  expect(afterPoints(0.3, 10)).toBe(0.2) // 0.3 - 0.1 is not, in floating point
  expect(afterPoints(200, 0)).toBe(200)
})

it('allows half of the price, rounded down, and never more points than there are', () => {
  expect(maxPoints(300.03, 1_000_000, 50)).toBe(15_001)
  expect(maxPoints(300, 700, 50)).toBe(700)
  expect(maxPoints(0.01, 700, 50)).toBe(0)
})
