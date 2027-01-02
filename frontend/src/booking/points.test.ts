import { expect, it } from 'vitest'
import { parsePoints } from './points.ts'

it.each([
  ['', 0],
  ['0', 0],
  ['1500', 1500],
  ['1,500', 1500],
  [' 1 500 ', 1500],
  ['1501', null],
  ['-5', null],
  ['12.5', null],
  ['1e3', null],
  ['ten', null],
])('reads %j', (typed, points) => expect(parsePoints(typed, 1500)).toBe(points))
