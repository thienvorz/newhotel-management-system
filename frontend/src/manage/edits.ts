/*
 * The backend replaces a whole hotel or room on every save and does not notice that someone else
 * changed it in the meantime. So what the form started from is compared with what is there now.
 */
type Value = string | readonly number[]
export type Form<T> = { [K in keyof T]: Value }

const same = (a: Value, b: Value) => JSON.stringify(a) === JSON.stringify(b)

export const changedFields = <T extends Form<T>>(before: T, after: T): (keyof T)[] =>
  (Object.keys(before) as (keyof T)[]).filter((field) => !same(before[field], after[field]))

/** Their version with my changes on top. Fields I did not touch stay as they left them. */
export function withMyChanges<T extends Form<T>>(base: T, mine: T, theirs: T): T {
  const result = { ...theirs }
  for (const field of changedFields(base, mine)) result[field] = mine[field]
  return result
}

export type Saved<T> = { kind: 'saved' } | { kind: 'changed'; theirs: T }

/**
 * Saves a form unless what it started from has changed since. Safe to repeat: if the answer to an
 * earlier attempt was lost, its result is recognised.
 *
 * Someone saving between our read and our write still goes unnoticed. Only the backend could prevent that.
 */
export async function saveOver<T extends Form<T>>(base: T, mine: T, read: () => Promise<T>, write: (form: T) => Promise<unknown>): Promise<Saved<T>> {
  const theirs = await read()
  if (!changedFields(mine, theirs).length) return { kind: 'saved' }
  if (changedFields(base, theirs).length) return { kind: 'changed', theirs }
  try {
    await write(mine)
  } catch (error) {
    const now = await read().catch(() => null)
    if (now && !changedFields(mine, now).length) return { kind: 'saved' }
    throw error
  }
  return { kind: 'saved' }
}
