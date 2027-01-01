import { passwordProblem } from '../session/validate.ts'

/** Same as UpdateProfileRequest.java. */
const PHONE = /^\+?[0-9][0-9 ().-]{5,30}$/

export const PHOTO_TYPES = ['image/jpeg', 'image/png', 'image/webp']
const MAX_PHOTO_BYTES = 10 * 1024 * 1024

export type DetailsErrors = Partial<Record<'fullName' | 'phone', string>>
export type PasswordErrors = Partial<Record<'currentPassword' | 'newPassword' | 'repeated', string>>

export function checkDetails(v: { fullName: string; phone: string }): DetailsErrors {
  return {
    ...(!v.fullName.trim() && { fullName: 'Enter your full name.' }),
    ...(v.phone.trim() && !PHONE.test(v.phone.trim()) && { phone: 'Enter a phone number, such as +84 90 123 4567.' }),
  }
}

export function checkPasswords(v: { currentPassword: string; newPassword: string; repeated: string }): PasswordErrors {
  const problem = passwordProblem(v.newPassword)
  return {
    ...(!v.currentPassword && { currentPassword: 'Enter your current password.' }),
    ...(problem && { newPassword: problem }),
    ...(!problem && v.newPassword !== v.repeated && { repeated: 'The passwords are not the same.' }),
  }
}

export const TOO_LARGE = 'This photo is larger than 10 MB. Please choose a smaller one.'

/** Spares a pointless upload. The server looks into the file itself. */
export function photoProblem(file: { type: string; size: number }): string | undefined {
  if (!PHOTO_TYPES.includes(file.type)) return 'Please choose a JPEG, PNG or WebP photo.'
  if (file.size > MAX_PHOTO_BYTES) return TOO_LARGE
  return undefined
}
