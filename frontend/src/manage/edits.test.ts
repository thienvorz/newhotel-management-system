import { expect, test } from 'vitest'
import { changedFields, saveOver, withMyChanges } from './edits.ts'

const base = { name: 'Old', city: 'Hue', ids: [1, 2] as readonly number[] }

test('compares field by field, lists by content', () => {
  expect(changedFields(base, { ...base, ids: [1, 2] })).toEqual([])
  expect(changedFields(base, { ...base, name: 'New', ids: [1] })).toEqual(['name', 'ids'])
})

test('puts my changes on top of theirs and keeps the rest of theirs', () => {
  expect(withMyChanges(base, { ...base, name: 'Mine' }, { name: 'Theirs', city: 'Hanoi', ids: [3] })).toEqual({ name: 'Mine', city: 'Hanoi', ids: [3] })
})

/** A server that holds one form. */
function server(now: typeof base, onWrite?: () => void) {
  const state = { now, writes: 0 }
  return {
    state,
    read: () => Promise.resolve(state.now),
    write: (form: typeof base) => {
      state.writes++
      state.now = form
      onWrite?.()
      return Promise.resolve()
    },
  }
}
const mine = { ...base, name: 'Mine' }

test('saves when nobody else has', async () => {
  const { state, read, write } = server(base)
  expect(await saveOver(base, mine, read, write)).toEqual({ kind: 'saved' })
  expect(state.now).toEqual(mine)
})

test('writes nothing over what someone else saved', async () => {
  const theirs = { ...base, city: 'Hanoi' }
  const { state, read, write } = server(theirs)
  expect(await saveOver(base, mine, read, write)).toEqual({ kind: 'changed', theirs })
  expect(state.writes).toBe(0)
})

test('a lost answer counts as saved once the server has my version, and saving again sends nothing', async () => {
  const { state, read, write } = server(base, () => {
    throw new TypeError('Failed to fetch')
  })
  expect(await saveOver(base, mine, read, write)).toEqual({ kind: 'saved' })
  expect(await saveOver(base, mine, read, write)).toEqual({ kind: 'saved' })
  expect(state.writes).toBe(1)
})

test('fails when the server never got it', async () => {
  const { read } = server(base)
  await expect(saveOver(base, mine, read, () => Promise.reject(new TypeError('Failed to fetch')))).rejects.toThrow('Failed to fetch')
})
