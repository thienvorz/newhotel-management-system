import { useQuery } from '@tanstack/react-query'
import { hotelQuery } from '../hotel/queries.ts'
import { formatDay } from '../lib/dates.ts'
import { afterPoints, formatMoney } from '../lib/money.ts'
import { count } from '../lib/text.ts'
import { Button, Notice } from '../ui/controls.tsx'
import type { Intent } from './intents.ts'

function OrderLine({ intent }: { intent: Intent }) {
  const hotel = useQuery(hotelQuery(intent.hotelId))
  const { points = 0 } = intent
  return (
    <p className="mt-2 font-medium text-slate-800">
      {hotel.data && `${hotel.data.name}, `}
      {formatDay(intent.checkIn)} – {formatDay(intent.checkOut)}, {count(intent.guests, 'guest')}, {formatMoney(afterPoints(intent.expectedTotal, points))}
      {points > 0 && ` and ${count(points, 'point')}`}
    </p>
  )
}

export const SendingPanel = ({ intent }: { intent: Intent }) => (
  <div role="status">
    <Notice title="Finishing your booking…">
      You can reload this page or lose the connection: you won't be booked twice.
      <OrderLine intent={intent} />
    </Notice>
  </div>
)

export const UnsurePanel = ({ intent, onResume, onDiscard }: { intent: Intent; onResume: () => void; onDiscard: () => void }) => (
  <div role="alert">
    <Notice
      title="We don't know yet if this booking went through"
      action={
        <div className="flex flex-wrap justify-center gap-3">
          <Button onClick={onResume}>Finish this booking</Button>
          <Button variant="secondary" onClick={onDiscard}>
            I don't want it anymore
          </Button>
        </div>
      }
    >
      <OrderLine intent={intent} />
      <p className="mt-2">
        The connection was lost before we got an answer. Finishing it is safe: you won't be booked twice. If you don't want it anymore, check My
        bookings: if it did go through, you can cancel it there.
      </p>
    </Notice>
  </div>
)
