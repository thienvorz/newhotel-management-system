import { useQueryClient } from '@tanstack/react-query'
import { useEffect, useReducer, useRef } from 'react'
import { alarm } from './alarm.ts'
import { buy, type Order } from './buy.ts'
import { inquire, join } from './inquire.ts'
import { START, step } from './queue.ts'
import type { Sale } from './sale.ts'

/** Keeps the customer's place in a sale for as long as the page is open, and lets them join and buy. */
export function useQueue(email: string, sale: Sale) {
  const client = useQueryClient()
  const [state, dispatch] = useReducer(step, START)
  const { place, askAt } = state

  // The sale is loaded again now and then, which must not disturb the schedule.
  const latestSale = useRef(sale)
  useEffect(() => {
    latestSale.current = sale
  }, [sale])

  useEffect(() => {
    let over = false
    let asking = false
    async function ask() {
      if (asking) return
      asking = true
      const event = await inquire(client, email, latestSale.current, (early) => !over && dispatch(early))
      asking = false
      if (!over) dispatch(event)
    }
    // A phone may have stopped everything while the page was in the background, and another tab may have moved on.
    const wake = () => void (document.visibilityState === 'visible' && ask())
    const cancel = askAt === null ? () => {} : alarm(askAt - performance.now(), () => void ask())
    document.addEventListener('visibilitychange', wake)
    window.addEventListener('pageshow', wake)
    window.addEventListener('online', wake)
    return () => {
      over = true
      cancel()
      document.removeEventListener('visibilitychange', wake)
      window.removeEventListener('pageshow', wake)
      window.removeEventListener('online', wake)
    }
  }, [client, email, askAt])

  const bookingId = place.at === 'bought' ? place.bookingId : null
  useEffect(() => {
    if (bookingId !== null) void client.invalidateQueries({ queryKey: ['trips', email] })
  }, [client, email, bookingId])

  return {
    state,
    join: async () => {
      dispatch({ type: 'join' })
      dispatch(await join(client, email, sale))
    },
    buy: async (order: Order) => {
      dispatch({ type: 'buy' })
      dispatch(await buy(email, sale, order))
    },
  }
}
