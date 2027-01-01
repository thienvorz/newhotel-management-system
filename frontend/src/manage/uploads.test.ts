import { expect, test } from 'vitest'
import { ApiFailure } from '../api/failure.ts'
import { uploadAll } from './uploads.ts'

const file = (name: string, type = 'image/jpeg') => new File(['x'], name, { type })
const files = ['a', 'b', 'c', 'd'].map((name) => file(name))

/** A server that answers some files with an error. */
function server(errors: Record<string, unknown> = {}) {
  const got: string[] = []
  const send = ({ name }: File) => {
    got.push(name)
    return name in errors ? Promise.reject(errors[name] as Error) : Promise.resolve()
  }
  return { got, send }
}
const failure = (status: number) => new ApiFailure(status, null, null)

test('sends the photos in the order they were chosen, one at a time', async () => {
  let underWay = 0
  const order: string[] = []
  const started: number[] = []
  const send = async ({ name }: File) => {
    expect(++underWay).toBe(1)
    await new Promise((resolve) => setTimeout(resolve, name === 'a' ? 20 : 1))
    underWay--
    order.push(name)
  }
  expect(await uploadAll(files, 20, send, (n) => started.push(n))).toEqual([])
  expect(order).toEqual(['a', 'b', 'c', 'd'])
  expect(started).toEqual([1, 2, 3, 4])
})

test('a bad photo does not stop the others', async () => {
  const { got, send } = server({ b: failure(400), c: new TypeError('Failed to fetch') })
  const refused = await uploadAll([file('x.pdf', 'application/pdf'), ...files], 20, send, () => {})
  expect(got).toEqual(['a', 'b', 'c', 'd'])
  expect(refused.map(({ name, why }) => [name, why.slice(0, 22)])).toEqual([
    ['x.pdf', 'Please choose a JPEG, '],
    ['b', "We can't read this pho"],
    ['c', 'The connection broke, '],
  ])
})

test('sends no more than there is room for, here or according to the server', async () => {
  const here = server()
  expect((await uploadAll(files, 2, here.send, () => {})).map(({ name }) => name)).toEqual(['c', 'd'])
  expect(here.got).toEqual(['a', 'b'])

  const there = server({ b: failure(409) })
  const refused = await uploadAll(files, 20, there.send, () => {})
  expect(refused.map(({ name }) => name)).toEqual(['b', 'c', 'd'])
  expect(new Set(refused.map(({ why }) => why))).toEqual(new Set(['A hotel can have at most 20 photos.']))
  expect(there.got).toEqual(['a', 'b'])
})
