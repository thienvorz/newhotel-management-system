import { expect, it } from 'vitest'
import { accessToken } from '../test/tokens.ts'
import { userFrom } from './user.ts'

it('reads email and role', () => {
  expect(userFrom(accessToken(1, 'a@b.vn', 'ADMIN'))).toEqual({ email: 'a@b.vn', role: 'ADMIN' })
})

it('does not trust odd tokens', () => {
  for (const token of ['', 'x', 'a.b.c', `a.${btoa('{"sub":"a","role":"ROOT"}')}.c`, `a.${btoa('null')}.c`]) expect(userFrom(token)).toBeNull()
})
