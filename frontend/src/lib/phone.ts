/** Same as UpdateProfileRequest.java. */
const PHONE = /^\+?[0-9][0-9 ().-]{5,30}$/

/** Undefined if it is fine or left empty. */
export const phoneProblem = (text: string): string | undefined =>
  text.trim() && !PHONE.test(text.trim()) ? 'Enter a phone number, such as +84 90 123 4567.' : undefined
