import { expect, test } from 'vitest'
import { ApiFailure } from '../api/failure.ts'
import { changedFields, saveFrom, withMyChanges, type Versioned } from './edits.ts'

const base = { name: 'Old', city: 'Hue', ids: [1, 2] as readonly number[] }

test('compares field by field, lists by content', () => {
  expect(changedFields(base, { ...base, ids: [1, 2] })).toEqual([])
  expect(changedFields(base, { ...base, name: 'New', ids: [1] })).toEqual(['name', 'ids'])
})

test('puts my changes on top of theirs and keeps the rest of theirs', () => {
  expect(withMyChanges(base, { ...base, name: 'Mine' }, { name: 'Theirs', city: 'Hanoi', ids: [3] })).toEqual({ name: 'Mine', city: 'Hanoi', ids: [3] })
})

/** A server that holds one form and refuses what was made from an older version. */
function server(form: typeof base, version: number) {
  const state = { now: { form, version } as Versioned<typeof base>, loseAnswers: false, writes: 0 }
  return {
    state,
    read: () => Promise.resolve(state.now),
    write: (form: typeof base, version: number) => {
      state.writes++
      if (version !== state.now.version) return Promise.reject(new ApiFailure(409, null, null))
      state.now = { form, version: version + 1 }
      return state.loseAnswers ? Promise.reject(new TypeError('Failed to fetch')) : Promise.resolve(version + 1)
    },
  }
}
const mine = { ...base, name: 'Mine' }

test('saves when nobody else has', async () => {
  const { state, read, write } = server(base, 3)
  expect(await saveFrom({ form: base, version: 3 }, mine, read, write)).toEqual({ kind: 'saved', version: 4 })
  expect(state.now.form).toEqual(mine)
})

test('writes nothing over what someone else saved', async () => {
  const theirs = { form: { ...base, city: 'Hanoi' }, version: 4 }
  const { state, read, write } = server(theirs.form, 4)
  expect(await saveFrom({ form: base, version: 3 }, mine, read, write)).toEqual({ kind: 'changed', theirs })
  expect(state.now).toEqual(theirs)
})

test('saves if only something outside the form has changed', async () => {
  const { state, read, write } = server(base, 5)
  expect(await saveFrom({ form: base, version: 3 }, mine, read, write)).toEqual({ kind: 'saved', version: 6 })
  expect(state.now.form).toEqual(mine)
})

test('a lost answer counts as saved once the server has my version, also when it is sent again', async () => {
  const { state, read, write } = server(base, 3)
  state.loseAnswers = true
  expect(await saveFrom({ form: base, version: 3 }, mine, read, write)).toEqual({ kind: 'saved', version: 4 })
  expect(await saveFrom({ form: base, version: 3 }, mine, read, write)).toEqual({ kind: 'saved', version: 4 })
})

test('fails when the server never got it, or refused it for another reason', async () => {
  const { read } = server(base, 3)
  const from = { form: base, version: 3 }
  await expect(saveFrom(from, mine, read, () => Promise.reject(new TypeError('Failed to fetch')))).rejects.toThrow('Failed to fetch')
  await expect(saveFrom(from, mine, read, () => Promise.reject(new ApiFailure(409, null, null)))).rejects.toMatchObject({ status: 409 })
  await expect(saveFrom(from, mine, () => Promise.reject(new Error('not asked')), () => Promise.reject(new ApiFailure(400, null, null)))).rejects.toMatchObject({ status: 400 })
})
