import { expect, it } from 'vitest'
import { describe as explain, toFailure } from './failure.ts'

it('survives an answer that is not JSON, as nginx sends when the backend is down', async () => {
  const failure = await toFailure(new Response('<html>502</html>', { status: 502 }))
  expect(failure.status).toBe(502)
  expect(explain(failure)).toContain('went wrong')
})

it('says how long to wait', async () => {
  const response = Response.json({ message: 'Too many failed sign-ins' }, { status: 429, headers: { 'Retry-After': '601' } })
  expect(explain(await toFailure(response))).toContain('11 minutes')
})

it('tells a broken connection from a refusal', () => {
  expect(explain(new TypeError('Failed to fetch'))).toContain('reach the server')
})
