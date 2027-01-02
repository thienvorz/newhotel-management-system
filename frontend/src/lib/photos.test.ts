import { expect, it } from 'vitest'
import { photoProblem } from './photos.ts'

it('stops files that the server would refuse', () => {
  expect(photoProblem({ type: 'image/webp', size: 10 * 1024 * 1024 })).toBeUndefined()
  expect(photoProblem({ type: 'image/jpeg', size: 10 * 1024 * 1024 + 1 })).toContain('10 MB')
  expect(photoProblem({ type: 'image/svg+xml', size: 1 })).toContain('JPEG')
})
