import { isAnswer } from '../api/failure.ts'

/*
 * Every save names the version the form started from, and the backend refuses it if someone else has
 * saved since. Then the manager sees what changed and decides.
 */
type Value = string | readonly number[]
export type Form<T> = { [K in keyof T]: Value }

/** A form as it is on the server. */
export interface Versioned<T> {
  form: T
  version: number
}

const same = (a: Value, b: Value) => JSON.stringify(a) === JSON.stringify(b)

export const changedFields = <T extends Form<T>>(before: T, after: T): (keyof T)[] =>
  (Object.keys(before) as (keyof T)[]).filter((field) => !same(before[field], after[field]))

/** Their version with my changes on top. Fields I did not touch stay as they left them. */
export function withMyChanges<T extends Form<T>>(base: T, mine: T, theirs: T): T {
  const result = { ...theirs }
  for (const field of changedFields(base, mine)) result[field] = mine[field]
  return result
}

export type Saved<T> = { kind: 'saved'; version: number } | { kind: 'changed'; theirs: Versioned<T> }

/**
 * Saves a form unless what it started from has changed. Safe to repeat: if the answer to an earlier
 * attempt was lost, its result is recognised.
 *
 * @param write returns the new version
 */
export async function saveFrom<T extends Form<T>>(
  base: Versioned<T>,
  mine: T,
  read: () => Promise<Versioned<T>>,
  write: (form: T, version: number) => Promise<number>,
): Promise<Saved<T>> {
  try {
    return { kind: 'saved', version: await write(mine, base.version) }
  } catch (error) {
    if (isAnswer(error) && error.status !== 409) throw error
    const now = await read().catch(() => null)
    if (!now || now.version === base.version) throw error // not saved, for another reason
    if (!changedFields(mine, now.form).length) return { kind: 'saved', version: now.version }
    if (changedFields(base.form, now.form).length) return { kind: 'changed', theirs: now }
    // Only something that is not in the form has changed, such as the status of a room.
    return saveFrom(now, mine, read, write)
  }
}
