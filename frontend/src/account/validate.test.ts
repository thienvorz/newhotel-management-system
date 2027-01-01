import { describe, expect, it } from 'vitest'
import { checkDetails, checkPasswords } from './validate.ts'

describe('the details', () => {
  it.each(['', ' ', '0901234567', '+84 (90) 123-4567'])('accept "%s" as a phone number', (phone) => {
    expect(checkDetails({ fullName: 'An', phone })).toEqual({})
  })
  it.each(['call me', '12345', '+', '090123456x'])('reject "%s" as a phone number', (phone) => {
    expect(checkDetails({ fullName: 'An', phone })).toHaveProperty('phone')
  })
  it('need a name', () => {
    expect(checkDetails({ fullName: '  ', phone: '' })).toHaveProperty('fullName')
  })
})

describe('the password form', () => {
  const filled = { currentPassword: 'old', newPassword: 'battery-staple', repeated: 'battery-staple' }
  it('accepts the same new password twice', () => {
    expect(checkPasswords(filled)).toEqual({})
  })
  it('names each field that is wrong', () => {
    expect(Object.keys(checkPasswords({ currentPassword: '', newPassword: 'short', repeated: '' }))).toEqual(['currentPassword', 'newPassword'])
    expect(Object.keys(checkPasswords({ ...filled, repeated: 'battery-stable' }))).toEqual(['repeated'])
  })
})
