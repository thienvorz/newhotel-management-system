import { useQueryClient } from '@tanstack/react-query'
import { useCallback, useEffect, useRef, useState } from 'react'
import { useNavigate } from 'react-router'
import { refreshPoints } from '../points/queries.ts'
import { tripQuery } from '../trips/queries.ts'
import { deleteIntent, readIntent, sameOrder, saveIntent, type Intent, type Order } from './intents.ts'
import { sendOrder, type Refusal } from './send.ts'

export type OrderState =
  | { step: 'loading' }
  /** Nothing is under way; the last attempt may have been refused. */
  | { step: 'ready'; refusal?: Refusal; failed?: boolean }
  | { step: 'sending'; intent: Intent }
  /** There may or may not be a booking for this order. Nothing else can be ordered until that is settled. */
  | { step: 'unsure'; intent: Intent }

/** After a reload, an order this young is finished without asking. Later, the customer may have changed plans. */
const RESUME_MS = 10 * 60_000

/** The customer's one unfinished order, and the way to start one. "belongs" tells whether a page is about that order. */
export function useOrder(email: string, belongs: (intent: Intent) => boolean) {
  const [state, setState] = useState<OrderState>({ step: 'loading' })
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const mounted = useRef(false)
  const starting = useRef(false)
  const firstBelongs = useRef(belongs)

  const send = useCallback(
    async (intent: Intent, sentBefore: boolean) => {
      if (mounted.current) setState({ step: 'sending', intent })
      const outcome = await sendOrder(intent, sentBefore)
      // Signed out: the order is kept, and goes on after signing in again.
      if (outcome.kind === 'unsure' || outcome.kind === 'signed-out') {
        if (mounted.current) setState({ step: 'unsure', intent })
        return
      }
      if (outcome.kind === 'booked') {
        const { booking } = outcome
        queryClient.setQueryData(tripQuery(email, booking.id).queryKey, booking)
        if (mounted.current) await navigate(`/my-bookings/${booking.id}`, { replace: true })
      }
      await deleteIntent(email, intent.key)
      void queryClient.invalidateQueries({ queryKey: ['trips', email] })
      const rooms = queryClient.invalidateQueries({ queryKey: ['hotels', intent.hotelId, 'rooms'] })
      const points = refreshPoints(queryClient, email)
      if (outcome.kind === 'refused') await Promise.all([rooms, points]) // explained with today's price, rooms and points, not the old ones
      if (mounted.current) setState(outcome.kind === 'refused' ? { step: 'ready', refusal: outcome.refusal } : { step: 'ready' })
    },
    [email, navigate, queryClient],
  )

  useEffect(() => {
    mounted.current = true
    readIntent(email).then(
      (intent) => {
        if (!mounted.current) return
        if (!intent) setState({ step: 'ready' })
        else if (firstBelongs.current(intent) && Date.now() - intent.createdAt < RESUME_MS) void send(intent, true)
        else setState({ step: 'unsure', intent })
      },
      () => mounted.current && setState({ step: 'ready' }), // start() reports it if storage really doesn't work
    )
    return () => {
      mounted.current = false
    }
  }, [email, send])

  async function start(order: Order) {
    if (starting.current) return // a second click before the button is disabled
    starting.current = true
    try {
      const { intent, isNew } = await saveIntent(email, order)
      if (isNew || sameOrder(intent, order)) void send(intent, !isNew)
      else setState({ step: 'unsure', intent })
    } catch (error) {
      console.error(error) // not saved, so not sent either
      setState({ step: 'ready', failed: true })
    } finally {
      starting.current = false
    }
  }

  async function discard(intent: Intent) {
    await deleteIntent(email, intent.key)
    void queryClient.invalidateQueries({ queryKey: ['trips', email] })
    if (mounted.current) setState({ step: 'ready' })
  }

  return { state, start, resume: (intent: Intent) => send(intent, true), discard }
}
