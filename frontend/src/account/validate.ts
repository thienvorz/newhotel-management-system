import { phoneProblem } from '../lib/phone.ts'
import { passwordProblem } from '../session/validate.ts'

export type DetailsErrors = Partial<Record<'fullName' | 'phone', string>>
export type PasswordErrors = Partial<Record<'currentPassword' | 'newPassword' | 'repeated', string>>

export function checkDetails(v: { fullName: string; phone: string }): DetailsErrors {
  const phone = phoneProblem(v.phone)
  return {
    ...(!v.fullName.trim() && { fullName: 'Enter your full name.' }),
    ...(phone && { phone }),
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
