import { expect, it } from 'vitest'
import { formatMoney, stayTotal } from './money.ts'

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
