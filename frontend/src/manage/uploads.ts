import { ApiFailure } from '../api/failure.ts'
import { explainUpload, photoProblem } from '../lib/photos.ts'

/** Same as HotelPhotoService.java. */
export const MAX_PHOTOS = 20
const FULL = `A hotel can have at most ${MAX_PHOTOS} photos.`

export interface Refused {
  name: string
  why: string
}

/** Reasons that hold for every other photo as well. */
function sameForAll(error: unknown): string | undefined {
  if (!(error instanceof ApiFailure)) return undefined
  if (error.status === 409) return FULL
  if (error.status === 404) return 'This hotel has been closed.'
  return error.status === 401 || error.status === 403 ? explainUpload(error) : undefined
}

/** Without an answer from the app itself, the photo may have been added. */
const isUnknown = (error: unknown) => !(error instanceof ApiFailure) || error.status === 502 || error.status === 504

/**
 * Sends photos one after the other, so that they keep the order they were chosen in. Those that
 * fail don't stop the others.
 *
 * @param room    how many more photos the hotel can have
 * @param onStart gets the number of the photo about to be sent
 * @returns the photos that were not added, or of which we don't know
 */
export async function uploadAll(files: File[], room: number, send: (file: File) => Promise<unknown>, onStart: (n: number) => void): Promise<Refused[]> {
  const refused: Refused[] = []
  let over: string | undefined
  for (const [i, file] of files.entries()) {
    const why = photoProblem(file) ?? over ?? (room <= 0 ? FULL : undefined)
    if (why) {
      refused.push({ name: file.name, why })
      continue
    }
    onStart(i + 1)
    try {
      await send(file)
      room--
    } catch (error) {
      over = sameForAll(error)
      refused.push({
        name: file.name,
        why: over ?? (isUnknown(error) ? "The connection broke, so we don't know if this photo was added. Look for it above before you send it again." : explainUpload(error)),
      })
    }
  }
  return refused
}
