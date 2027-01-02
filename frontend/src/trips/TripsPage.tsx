import { useQueries, useQuery } from '@tanstack/react-query'
import { Link } from 'react-router'
import { describe } from '../api/failure.ts'
import { UnfinishedOrder } from '../booking/UnfinishedOrder.tsx'
import { hotelQuery } from '../hotel/queries.ts'
import { formatDay } from '../lib/dates.ts'
import { formatMoney } from '../lib/money.ts'
import { count } from '../lib/text.ts'
import { useUser } from '../session/useUser.ts'
import { Button, buttonClass, Notice } from '../ui/controls.tsx'
import { StatusBadge } from './StatusBadge.tsx'
import { tripsQuery } from './queries.ts'

export function Component() {
  const user = useUser()
  const trips = useQuery({ ...tripsQuery(user?.email ?? ''), enabled: user !== null })
  // A booking holds only the hotel's id.
  const hotelIds = [...new Set(trips.data?.map((trip) => trip.hotelId))]
  const hotels = useQueries({ queries: hotelIds.map(hotelQuery) })
  const nameOf = (hotelId: number) => hotels[hotelIds.indexOf(hotelId)]?.data?.name

  return (
    <>
      <title>My bookings – StayNow</title>
      <h1 className="mb-6 text-2xl font-bold text-navy-900">My bookings</h1>
      {user && (
        <div className="mb-6 empty:hidden">
          <UnfinishedOrder key={user.email} email={user.email} />
        </div>
      )}
      {trips.data?.length === 0 ? (
        <Notice title="You have no bookings yet" action={<Link to="/hotels" className={buttonClass()}>Find a room</Link>} />
      ) : trips.data ? (
        <ul className="space-y-4">
          {trips.data.map((trip) => (
            <li
              key={trip.id}
              className="relative flex flex-wrap items-center justify-between gap-x-4 gap-y-3 rounded-2xl bg-white p-5 shadow-sm ring-1 ring-slate-200 transition-shadow focus-within:ring-2 focus-within:ring-orange-500 hover:shadow-md"
            >
              <div className="min-w-0">
                <h2 className="font-semibold wrap-break-word text-navy-900">
                  <Link to={`/my-bookings/${trip.id}`} className="outline-none after:absolute after:inset-0">
                    {nameOf(trip.hotelId) ?? `Booking #${trip.id}`}
                  </Link>
                </h2>
                <p className="text-sm text-slate-700">
                  {formatDay(trip.checkIn)} – {formatDay(trip.checkOut)} · {count(trip.guests, 'guest')}
                </p>
              </div>
              <div className="flex items-center gap-4">
                <StatusBadge trip={trip} />
                <p className="text-right text-lg font-bold text-navy-900">
                  {formatMoney(trip.amountDue)}
                  {trip.pointsUsed > 0 && <span className="block text-sm font-normal text-slate-700">+ {count(trip.pointsUsed, 'point')}</span>}
                </p>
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
