import { ApiFailure, describe } from '../api/failure.ts'
import type { components } from '../api/schema'

export type HotelPhoto = components['schemas']['PhotoResponse']

export const PHOTO_TYPES = ['image/jpeg', 'image/png', 'image/webp']
const MAX_PHOTO_BYTES = 10 * 1024 * 1024
const UPLOAD_TIMEOUT_MS = 120_000 // 10 MB on a slow phone connection

const TOO_LARGE = 'This photo is larger than 10 MB. Please choose a smaller one.'

/** Spares a pointless upload. The server looks into the file itself. */
export function photoProblem(file: { type: string; size: number }): string | undefined {
  if (!PHOTO_TYPES.includes(file.type)) return 'Please choose a JPEG, PNG or WebP photo.'
  if (file.size > MAX_PHOTO_BYTES) return TOO_LARGE
  return undefined
}

/** Why an upload failed. */
export function explainUpload(error: unknown): string {
  if (error instanceof ApiFailure && error.status === 413) return TOO_LARGE
  if (error instanceof ApiFailure && error.status === 400) return "We can't read this photo. Please choose another JPEG, PNG or WebP photo with at most 50 megapixels."
  return describe(error)
}

/** The options of an API call that sends a photo. */
export function photoUpload(file: File) {
  const form = new FormData()
  form.append('file', file)
  return {
    body: { file: file.name }, // what the types ask for; the form below is what is sent
    bodySerializer: () => form,
    signal: AbortSignal.timeout(UPLOAD_TIMEOUT_MS),
  }
}
