import { expect, it } from 'vitest'
import { checkLogin, checkRegistration } from './validate.ts'

const good = { email: 'an@example.com', password: 'matkhau123', fullName: 'An' }

it('accepts good values', () => {
  expect(checkRegistration(good)).toEqual({})
  expect(checkLogin({ email: 'an@example.com', password: 'x' })).toEqual({})
})

it('names every wrong field', () => {
  expect(Object.keys(checkRegistration({ email: 'an@', password: 'short', fullName: ' ' })).sort()).toEqual(['email', 'fullName', 'password'])
})

it('measures the password in bytes, as BCrypt does', () => {
  expect(checkRegistration({ ...good, password: 'a'.repeat(72) })).toEqual({})
  expect(checkRegistration({ ...good, password: 'ế'.repeat(25) })).toHaveProperty('password')
})
