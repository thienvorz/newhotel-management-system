import { describe, expect, it } from 'vitest'
import { START, step, type Event, type State } from './queue.ts'

const run = (events: Event[], from: State = START) => events.reduce(step, from)

const lobby = (secondsLeft: number, now = 0): Event => ({ type: 'status', now, status: { ticket: 't', state: 'LOBBY', secondsLeft, pollAfterSeconds: 15 } })
const waiting = (ahead: number, now = 0): Event => ({ type: 'status', now, status: { ticket: 't', state: 'WAITING', ahead, roomsLeft: 2, pollAfterSeconds: 2 } })
const admitted = (secondsLeft: number, now = 0): Event => ({ type: 'status', now, status: { ticket: 't', state: 'ADMITTED', secondsLeft, roomsLeft: 1, pollAfterSeconds: 15 } })
const silent = (now = 0): Event => ({ type: 'silent', now, jitter: 1 })
const buy: Event = { type: 'buy' }
const booked: Event = { type: 'booked', bookingId: 42, justNow: true }

describe('the way to a room', () => {
  it('leads through the lobby and the queue to the turn and the booking', () => {
    const places = []
    let state = START
    for (const event of [{ type: 'nothing' }, { type: 'join' }, lobby(60), waiting(3, 60_000), waiting(0, 62_000), admitted(120, 64_000), buy, booked] satisfies Event[]) {
      state = step(state, event)
      places.push(state.place.at)
    }
    expect(places).toEqual(['outside', 'joining', 'lobby', 'waiting', 'waiting', 'admitted', 'buying', 'bought'])
    expect(state).toEqual({ place: { at: 'bought', bookingId: 42, justNow: true }, askAt: null, failures: 0 })
  })

  it('asks again when the server says so, and at the latest when the turn is over', () => {
    expect(run([lobby(60, 1000)]).askAt).toBe(16_000)
    expect(run([waiting(3, 1000)]).askAt).toBe(3_000)
    expect(run([admitted(120, 1000)]).askAt).toBe(16_000)
    expect(run([admitted(4, 1000)]).askAt).toBe(5_000)
    expect(run([admitted(0, 1000)]).askAt).toBeGreaterThan(1000) // not without end in the same moment
  })

  it('never gives the customer more time for hearing of it later', () => {
    // 119.1 s are sent as 120, and 104.0 as 104.
    expect(run([admitted(120, 0), admitted(104, 15_100)]).place).toMatchObject({ turnEndsAt: 119_100 })
    expect(run([admitted(104, 0), admitted(104, 800)]).place).toMatchObject({ turnEndsAt: 104_000 })
  })

  it('goes to the back after joining again, with a turn of its own', () => {
    expect(run([admitted(1, 0), { type: 'gone', why: 'turn-passed' }, { type: 'join' }, waiting(9, 5000), admitted(120, 9000)]).place).toMatchObject({ turnEndsAt: 129_000 })
  })
})

describe('no answer', () => {
  it('keeps the place and asks more and more seldom, but far more often than every 45 seconds', () => {
    let state = run([waiting(3)])
    const pauses = []
    for (let i = 0; i < 6; i++) {
      state = step(state, silent(1000))
      pauses.push((state.askAt ?? 0) - 1000)
    }
    expect(pauses).toEqual([1000, 2000, 4000, 8000, 8000, 8000])
    expect(state.place).toMatchObject({ at: 'waiting', ahead: 3 })
    expect(step(state, waiting(2)).failures).toBe(0)
  })

  it('spreads the customers, who have all lost the connection at the same moment', () => {
    expect(step(START, { type: 'silent', now: 0, jitter: 0 }).askAt).toBe(500)
  })

  it('is not taken for a lost place after a reload', () => {
    expect(run([silent(), silent()]).place.at).toBe('loading')
  })
})

describe('losing the place', () => {
  it.each(['place-lost', 'turn-passed', 'unpaid'] as const)('stops asking, and says that it was %s', (why) => {
    expect(run([waiting(0), { type: 'gone', why }])).toEqual({ place: { at: 'outside', loss: why }, askAt: null, failures: 0 })
  })

  it('still says so when the tab is looked at again', () => {
    expect(run([waiting(0), { type: 'gone', why: 'place-lost' }, { type: 'nothing' }]).place).toEqual({ at: 'outside', loss: 'place-lost' })
  })

  it('ends with the sale', () => {
    for (const event of [lobby(9), waiting(1), admitted(9)]) expect(run([event, { type: 'gone', why: 'over' }])).toEqual({ place: { at: 'over' }, askAt: null, failures: 0 })
  })

  it('offers to join once more if that failed', () => {
    expect(run([{ type: 'nothing' }, { type: 'join' }, { type: 'not-joined' }])).toMatchObject({ place: { at: 'outside' }, problem: 'not-joined' })
  })
})

describe('buying', () => {
  const buying = run([admitted(120), buy])

  it('starts only when it is the turn, and once', () => {
    expect(run([waiting(0), buy]).place.at).toBe('waiting')
    expect(step(buying, buy)).toBe(buying)
  })

  it('is not disturbed by what the queue says: a purchase ends the turn', () => {
    for (const event of [{ type: 'gone', why: 'turn-passed' }, admitted(100), waiting(5), { type: 'resume' }] satisfies Event[]) expect(step(buying, event)).toBe(buying)
  })

  it('goes on after a lost answer, and after a reload', () => {
    expect(step(buying, silent(5000))).toMatchObject({ place: { at: 'buying' }, askAt: 6000 })
    expect(run([{ type: 'resume' }, silent(), booked]).place.at).toBe('bought')
  })

  it('lets the server say whose turn it is after a refusal', () => {
    const refused = step(buying, { type: 'refused', now: 7000 })
    expect(refused).toMatchObject({ place: { at: 'admitted', turnEndsAt: 120_000 }, askAt: 7000, problem: 'refused' })
    expect(step(refused, admitted(110, 7100)).problem).toBe('refused')
    expect(run([{ type: 'gone', why: 'turn-passed' }], refused)).toEqual({ place: { at: 'outside', loss: 'turn-passed' }, askAt: null, failures: 0 })
    expect(run([admitted(110, 7100), buy], refused).problem).toBeUndefined()
  })

  it('remembers the refusal of an order from before a reload', () => {
    const refused = run([{ type: 'resume' }, { type: 'refused', now: 0 }])
    expect(refused.place.at).toBe('loading')
    expect(step(refused, admitted(60))).toMatchObject({ place: { at: 'admitted' }, problem: 'refused' })
  })

  it('goes back to the form if nothing was sent', () => {
    expect(step(buying, { type: 'not-sent', now: 0 })).toMatchObject({ place: { at: 'admitted' }, problem: 'not-sent' })
  })
})
