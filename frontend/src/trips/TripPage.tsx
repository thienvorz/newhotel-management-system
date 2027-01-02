import { useQuery } from '@tanstack/react-query'
import type { ReactNode } from 'react'
import { Link, useParams } from 'react-router'
import { ApiFailure, describe } from '../api/failure.ts'
import type { components } from '../api/schema'
import { saleOfQuery } from '../flash/queries.ts'
import { hotelQuery, roomsQuery } from '../hotel/queries.ts'
import { firstCheckIn, formatDay, nightsBetween } from '../lib/dates.ts'
import { RESERVATION_STATUS, ROOM_TYPES } from '../lib/labels.ts'
import { formatMoney, pointsValue, stayTotal } from '../lib/money.ts'
import { count } from '../lib/text.ts'
import { useUser } from '../session/useUser.ts'
import { Button, buttonClass, Notice } from '../ui/controls.tsx'
import { CancelBooking } from './CancelBooking.tsx'
import { hasLeft } from './review.ts'
import { TripReview } from './TripReview.tsx'
import { canCancel, pointsReturned, tripQuery, wasNeverPaid, type Trip } from './queries.ts'

const time = new Intl.DateTimeFormat('en-US', { timeStyle: 'short' })

/** A booking, from waiting for its payment to the end. The same address all along, so it can be reloaded at any point. */
export function Component() {
  const { id } = useParams()
  const user = useUser()
  if (!user) return null // on the way to the sign-in page
  return /^\d{1,15}$/.test(id ?? '') ? <TripPage key={`${user.email} ${id}`} email={user.email} id={Number(id)} /> : <Missing />
}

const Missing = () => (
  <Notice wholePage title="Booking not found" action={<Link to="/my-bookings" className={buttonClass()}>My bookings</Link>} />
)

function TripPage({ email, id }: { email: string; id: number }) {
  const trip = useQuery(tripQuery(email, id))
  if (trip.data) return <TripDetails trip={trip.data} email={email} offline={trip.isError} />
  if (trip.error instanceof ApiFailure && trip.error.status === 404) return <Missing />
  if (trip.error) {
    return (
      <Notice wholePage title="We couldn't load this booking" action={<Button onClick={() => void trip.refetch()}>Try again</Button>}>
        {describe(trip.error)}
      </Notice>
    )
  }
  return <p role="status">Loading…</p>
}

function explain(trip: Trip): { title: string; text: string; color: string } {
  const green = 'bg-green-50 ring-green-300'
  const orange = 'bg-orange-50 ring-orange-300'
  const grey = 'bg-slate-100 ring-slate-300'
  if (wasNeverPaid(trip)) {
    return {
      title: 'Payment not completed',
      text: `The payment was declined or not made in time, or the booking was cancelled before it was paid. The room is no longer held for you. If any money was taken, it will be refunded in full.${pointsReturned(trip)}`,
      color: orange,
    }
  }
  switch (trip.status) {
    case 'PENDING':
    case 'LOCK_ROOM':
    case 'PAYMENT_PENDING':
      return {
        title: 'Waiting for your payment…',
        text: `This usually takes a few seconds. ${trip.expiresAt ? `We are holding the room for you until ${time.format(new Date(trip.expiresAt))}. ` : ''}You can leave this page and come back later.`,
        color: orange,
      }
    case 'CONFIRMED':
      return { title: 'Booking confirmed', text: 'Your payment went through and the room is yours.', color: green }
    case 'CANCELLED':
      return { title: 'Booking cancelled', text: `${formatMoney(trip.amountDue)} will be refunded in full.${pointsReturned(trip)}`, color: grey }
    default:
      return { title: RESERVATION_STATUS[trip.status], text: '', color: grey }
  }
}

function TripDetails({ trip, email, offline }: { trip: Trip; email: string; offline: boolean }) {
  const hotel = useQuery(hotelQuery(trip.hotelId))
  const room = useQuery({ ...roomsQuery(trip.hotelId, null), select: (rooms) => rooms.find(({ id }) => id === trip.roomId) })
  const { title, text, color } = explain(trip)
  const waiting = trip.status === 'PAYMENT_PENDING'
  const nights = nightsBetween(trip.checkIn, trip.checkOut)

  return (
    <>
      <title>{`${title} – StayNow`}</title>
      {/* Read out when the payment is settled. */}
      <div role="status" className={`rounded-2xl p-6 ring-1 ${color}`}>
        <h1 className="flex items-center gap-3 text-2xl font-bold text-navy-900">
          {waiting && <span aria-hidden="true" className="size-6 shrink-0 animate-spin rounded-full border-3 border-orange-300 border-t-navy-900" />}
          {title}
        </h1>
        {text && <p className="mt-2 max-w-prose">{text}</p>}
        {offline && <p className="mt-2 text-sm font-medium text-red-700">We can't reach the server, so this may be out of date. We keep trying.</p>}
      </div>

      <section aria-labelledby="stay" className="mt-6 rounded-2xl bg-white p-6 shadow-sm ring-1 ring-slate-200">
        <h2 id="stay" className="text-lg font-semibold wrap-break-word text-navy-900">
          {hotel.data ? (
            <Link to={`/hotels/${trip.hotelId}`} className="underline decoration-navy-200 underline-offset-4">
              {hotel.data.name}
            </Link>
          ) : hotel.error ? (
            hotel.error instanceof ApiFailure && hotel.error.status === 404 ? 'This hotel is no longer listed' : "We couldn't load the hotel"
          ) : (
            'Loading…'
          )}
        </h2>
        {hotel.data && <p className="text-sm text-slate-600">{[hotel.data.address, hotel.data.city].filter(Boolean).join(', ')}</p>}
        <dl className="mt-4 grid gap-4 sm:grid-cols-3">
          <Fact label="Check-in">{formatDay(trip.checkIn)}</Fact>
          <Fact label="Check-out">{`${formatDay(trip.checkOut)} (${count(nights, 'night')})`}</Fact>
          <Fact label="Guests">{trip.guests}</Fact>
          {room.data && <Fact label="Room">{`${ROOM_TYPES[room.data.roomType]} · Room ${room.data.roomNumber}`}</Fact>}
          <Fact label={trip.pointsUsed > 0 ? 'Price' : 'Total'}>{formatMoney(trip.totalAmount)}</Fact>
          {trip.pointsUsed > 0 && (
            <>
              <Fact label="Points used">{`${trip.pointsUsed.toLocaleString('en-US')} (−${formatMoney(pointsValue(trip.pointsUsed))})`}</Fact>
              {!wasNeverPaid(trip) && <Fact label={trip.status === 'PAYMENT_PENDING' ? 'Left to pay' : 'You paid'}>{formatMoney(trip.amountDue)}</Fact>}
            </>
          )}
          <Fact label="Booking number">#{trip.id}</Fact>
        </dl>
        <div className="mt-6 flex flex-wrap gap-3">
          {wasNeverPaid(trip) && hotel.data && trip.checkIn >= firstCheckIn() && <TryAgain trip={trip} room={room.data} />}
          {canCancel(trip) && <CancelBooking trip={trip} email={email} />}
          <Link to="/my-bookings" className={buttonClass('secondary')}>
            All my bookings
          </Link>
        </div>
      </section>
      {hasLeft(trip) && <TripReview trip={trip} email={email} />}
    </>
  )
}

/**
 * The way to another try, for as long as the room can be had like that. A room from a flash sale
 * goes back to the sale while that is open, and costs its usual price afterwards.
 */
function TryAgain({ trip, room }: { trip: Trip; room: components['schemas']['RoomResponse'] | undefined }) {
  const usualTotal = room && stayTotal(room.price, nightsBetween(trip.checkIn, trip.checkOut))
  const wasCheaper = usualTotal !== undefined && trip.totalAmount < usualTotal
  const sale = useQuery({ ...saleOfQuery(trip, room), enabled: wasCheaper })
  const stay = `checkIn=${trip.checkIn}&checkOut=${trip.checkOut}&guests=${trip.guests}`

  if (wasCheaper && sale.isPending) return null
  if (sale.data) {
    return (
      <Link to={`/flash-sales/${sale.data.id}`} className={buttonClass()}>
        Back to the flash sale
      </Link>
    )
  }
  return (
    <>
      {usualTotal !== undefined && (
        <Link to={`/hotels/${trip.hotelId}/rooms/${trip.roomId}/book?${stay}`} className={buttonClass()}>
          {usualTotal === trip.totalAmount ? 'Book again' : `Book again for ${formatMoney(usualTotal)}`}
        </Link>
      )}
      <Link to={`/hotels/${trip.hotelId}?${stay}`} className={buttonClass('secondary')}>
        Choose another room
      </Link>
    </>
  )
}

const Fact = ({ label, children }: { label: string; children: ReactNode }) => (
  <div>
    <dt className="text-sm text-slate-600">{label}</dt>
    <dd className="font-medium">{children}</dd>
  </div>
)
