import { useQuery } from '@tanstack/react-query'
import { useState, type FormEvent, type ReactNode } from 'react'
import { Link, useNavigate, useParams, useSearchParams } from 'react-router'
import { ApiFailure, describe } from '../api/failure.ts'
import { hotelQuery, roomsQuery } from '../hotel/queries.ts'
import { formatDay, nightsBetween } from '../lib/dates.ts'
import { ROOM_TYPES } from '../lib/labels.ts'
import { afterPoints, formatMoney, maxPoints, pointsValue, stayTotal } from '../lib/money.ts'
import { count } from '../lib/text.ts'
import { pointsQuery } from '../points/queries.ts'
import { parseCriteria, toParams } from '../search/criteria.ts'
import { useUser } from '../session/useUser.ts'
import { Button, buttonClass, Notice } from '../ui/controls.tsx'
import type { Stay } from '../ui/StayPicker.tsx'
import type { Gateway, Intent } from './intents.ts'
import { SendingPanel, UnsurePanel } from './OrderPanels.tsx'
import { PaymentFields } from './PaymentFields.tsx'
import { PointsField } from './PointsField.tsx'
import { parsePoints } from './points.ts'
import { useOrder } from './useOrder.ts'

export function Component() {
  const user = useUser()
  const { id, roomId } = useParams()
  const [params] = useSearchParams()
  const { checkIn, checkOut, guests } = parseCriteria(params)
  if (!user) return null // on the way to the sign-in page
  const stay = checkIn && checkOut ? { checkIn, checkOut } : null
  return (
    <>
      <title>Confirm your booking – StayNow</title>
      <h1 className="mb-6 text-2xl font-bold text-navy-900">Confirm your booking</h1>
      <BookPage key={[user.email, id, roomId, checkIn, checkOut].join()} email={user.email} hotelId={Number(id)} roomId={Number(roomId)} stay={stay} wantedGuests={guests} />
    </>
  )
}

interface Props {
  email: string
  hotelId: number
  roomId: number
  stay: Stay | null
  wantedGuests: number | undefined
}

function BookPage({ email, hotelId, roomId, stay, wantedGuests }: Props) {
  const navigate = useNavigate()
  const { state, start, resume, discard } = useOrder(
    email,
    (intent: Intent) => intent.roomId === roomId && intent.checkIn === stay?.checkIn && intent.checkOut === stay.checkOut,
  )
  const known = Number.isSafeInteger(hotelId) && Number.isSafeInteger(roomId)
  const hotel = useQuery({ ...hotelQuery(hotelId), enabled: known })
  const rooms = useQuery({ ...roomsQuery(hotelId, stay), enabled: known && stay !== null })
  const room = rooms.data?.find((candidate) => candidate.id === roomId)

  const [chosenGuests, setGuests] = useState(wantedGuests ?? 1)
  const [gateway, setGateway] = useState<Gateway>('STRIPE')
  const loyalty = useQuery(pointsQuery(email))
  const [typedPoints, setTypedPoints] = useState('')
  // The price the customer has seen. The list is loaded again now and then, and may bring another.
  const [seenPrice, setSeenPrice] = useState<number>()
  if (room && seenPrice === undefined) setSeenPrice(room.price)

  const chooseAgain = (
    <Link to={`/hotels/${hotelId}?${toParams({ ...stay, guests: wantedGuests, sort: 'starRating,desc', page: 0 })}`} className={buttonClass()}>
      Choose another room
    </Link>
  )

  if (state.step === 'loading') return <p role="status">Loading…</p>
  if (state.step === 'unsure') {
    const { intent } = state
    return <UnsurePanel intent={intent} onResume={() => void resume(intent)} onDiscard={() => void discard(intent).then(() => navigate('/my-bookings'))} />
  }
  if (state.step === 'sending' && !room) return <SendingPanel intent={state.intent} />

  const refusal = state.step === 'ready' ? state.refusal : undefined
  if (!known || (hotel.error instanceof ApiFailure && hotel.error.status === 404)) {
    return <Notice title="Hotel not found" action={<Link to="/hotels" className={buttonClass()}>Find another hotel</Link>} />
  }
  if (!stay) {
    return (
      <Notice title="Choose your dates first" action={<Link to={`/hotels/${hotelId}`} className={buttonClass()}>Choose dates</Link>}>
        These dates are missing or can no longer be booked.
      </Notice>
    )
  }
  const error = (!hotel.data && hotel.error) || (!rooms.data && rooms.error)
  if (error) {
    const reload = () => void Promise.all([hotel.refetch(), rooms.refetch()])
    return (
      <Notice title="We couldn't load this room" action={<Button onClick={reload}>Try again</Button>}>
        {describe(error)}
      </Notice>
    )
  }
  if (!hotel.data || !rooms.data) return <p role="status">Loading…</p>
  if (refusal === 'sold-out' || refusal === 'invalid' || !room) {
    return (
      <div role="alert">
        <Notice title={refusal === 'invalid' ? "This booking can't be made" : 'This room is no longer available'} action={chooseAgain}>
          {refusal === 'invalid'
            ? 'The dates or the number of guests are no longer possible. Please choose again.'
            : 'It has been booked or taken off sale for these dates. Other rooms or dates may still be free.'}
          {refusal && ' You were not charged.'}
        </Notice>
      </div>
    )
  }

  const nights = nightsBetween(stay.checkIn, stay.checkOut)
  const total = stayTotal(room.price, nights)
  const guests = Math.min(chosenGuests, room.capacity)
  const repriced = seenPrice !== undefined && seenPrice !== room.price
  const sending = state.step === 'sending'
  const most = loyalty.data ? maxPoints(total, loyalty.data.balance, loyalty.data.maxPercent) : 0
  const points = parsePoints(typedPoints, most)
  const due = afterPoints(total, points ?? 0)

  function onSubmit(event: FormEvent) {
    event.preventDefault()
    if (points === null) return document.getElementById('points')?.focus()
    setSeenPrice(room?.price)
    void start({ hotelId, roomId, ...(stay as Stay), guests, gateway, expectedTotal: total, points })
  }

  return (
    <form onSubmit={onSubmit} className="grid items-start gap-6 md:grid-cols-[1fr_22rem]">
      <section aria-labelledby="stay" className="rounded-2xl bg-white p-5 shadow-sm ring-1 ring-slate-200 md:order-2">
        <h2 id="stay" className="text-lg font-semibold wrap-break-word text-navy-900">
          {hotel.data.name}
        </h2>
        <p className="text-sm text-slate-600">{[hotel.data.address, hotel.data.city].filter(Boolean).join(', ')}</p>
        <dl className="mt-4 space-y-2 text-sm">
          <Row label="Room">{`${ROOM_TYPES[room.roomType]} · Room ${room.roomNumber}`}</Row>
          <Row label="Check-in">{formatDay(stay.checkIn)}</Row>
          <Row label="Check-out">{formatDay(stay.checkOut)}</Row>
          <Row label={`${formatMoney(room.price)} × ${count(nights, 'night')}`}>{formatMoney(total)}</Row>
          {points !== null && points > 0 && <Row label={count(points, 'point')}>−{formatMoney(pointsValue(points))}</Row>}
        </dl>
        <p className="mt-4 flex items-baseline justify-between border-t border-slate-200 pt-4">
          <span className="font-semibold">{points ? 'Left to pay' : 'Total'}</span>
          <span className="text-2xl font-bold text-navy-900">{formatMoney(due)}</span>
        </p>
      </section>

      <div className="space-y-6 rounded-2xl bg-white p-5 shadow-sm ring-1 ring-slate-200 sm:p-6">
        <PaymentFields capacity={room.capacity} guests={guests} gateway={gateway} disabled={sending} onGuests={setGuests} onGateway={setGateway} />
        <PointsField query={loyalty} most={most} value={typedPoints} wrong={points === null} disabled={sending} onChange={setTypedPoints} />

        <p className="text-sm text-slate-600">Free cancellation until the day before check-in, with a full refund. Points you used come back too.</p>

        <div role="alert" className="rounded-xl bg-orange-50 p-4 text-sm text-slate-800 ring-1 ring-orange-300 empty:hidden">
          {state.step === 'ready' && state.failed ? (
            "We couldn't start the booking on this device, so nothing was sent. Please try again."
          ) : repriced ? (
            <>
              <strong>The price has changed.</strong> This stay now costs {formatMoney(total)} instead of {formatMoney(stayTotal(seenPrice, nights))}.
              {refusal && ' Your booking was not made and you were not charged.'}{' '}
              <Link to={`/hotels/${hotelId}?${toParams({ ...stay, guests, sort: 'starRating,desc', page: 0 })}`} className="font-medium text-navy-700 underline">
                See other rooms
              </Link>
            </>
          ) : refusal === 'points' ? (
            'Your booking was not made and you were not charged: you have fewer points than you wanted to use. They may have been used in another tab. Please check the number and try again.'
          ) : refusal ? (
            'Someone else may be booking this room right now. You were not charged. Please try again in a minute.'
          ) : null}
        </div>

        <Button type="submit" className="w-full sm:w-auto" disabled={sending}>
          {sending ? 'Booking…' : repriced ? `Accept and pay ${formatMoney(due)}` : `Confirm and pay ${formatMoney(due)}`}
        </Button>
      </div>
    </form>
  )
}

const Row = ({ label, children }: { label: string; children: ReactNode }) => (
  <div className="flex justify-between gap-4">
    <dt className="text-slate-600">{label}</dt>
    <dd className="text-right font-medium">{children}</dd>
  </div>
)
