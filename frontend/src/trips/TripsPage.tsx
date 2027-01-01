import { useQuery } from '@tanstack/react-query'
import { Link } from 'react-router'
import { describe } from '../api/failure.ts'
import { formatDay } from '../lib/dates.ts'
import { RESERVATION_STATUS } from '../lib/labels.ts'
import { formatMoney } from '../lib/money.ts'
import { count } from '../lib/text.ts'
import { useUser } from '../session/useUser.ts'
import { Button, buttonClass, Notice } from '../ui/controls.tsx'
import { tripsQuery } from './queries.ts'

/** Read-only for now; booking and cancelling come with PR 2. */
export function Component() {
  const user = useUser()
  const trips = useQuery({ ...tripsQuery(user?.email ?? ''), enabled: user !== null })
  return (
    <>
      <title>My bookings – StayNow</title>
      <h1 className="mb-6 text-2xl font-bold text-navy-900">My bookings</h1>
      {trips.data?.length === 0 ? (
        <Notice title="You have no bookings yet" action={<Link to="/hotels" className={buttonClass()}>Find a room</Link>} />
      ) : trips.data ? (
        <ul className="space-y-4">
          {trips.data.map((trip) => (
            <li key={trip.id} className="flex flex-wrap items-center justify-between gap-4 rounded-2xl bg-white p-5 shadow-sm ring-1 ring-slate-200">
              <div>
                <h2 className="font-semibold text-navy-900">Booking #{trip.id}</h2>
                <p className="text-sm text-slate-700">
                  {formatDay(trip.checkIn)} – {formatDay(trip.checkOut)} · {count(trip.guests, 'guest')}
                </p>
                <Link to={`/hotels/${trip.hotelId}`} className="inline-flex min-h-11 items-center text-sm font-medium text-navy-700 underline">
                  View hotel
                </Link>
              </div>
              <div className="text-right">
                <p className="text-lg font-bold text-navy-900">{formatMoney(trip.totalAmount)}</p>
                <p className="text-sm font-medium text-slate-700">{RESERVATION_STATUS[trip.status]}</p>
              </div>
            </li>
          ))}
        </ul>
      ) : trips.error ? (
        <Notice title="We couldn't load your bookings" action={<Button onClick={() => void trips.refetch()}>Try again</Button>}>
          {describe(trips.error)}
        </Notice>
      ) : (
        <p role="status">Loading…</p>
      )}
    </>
  )
}
