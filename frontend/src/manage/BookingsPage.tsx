import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useRef, useState, type FormEvent } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router'
import { describe } from '../api/failure.ts'
import { useTimed } from '../flash/clock.ts'
import { addDays, dayOf, formatDay, serverToday, type Day } from '../lib/dates.ts'
import { RESERVATION_STATUS } from '../lib/labels.ts'
import { formatMoney, pointsValue } from '../lib/money.ts'
import { count } from '../lib/text.ts'
import { Button, buttonClass, Field, Notice } from '../ui/controls.tsx'
import { Message, type Said } from '../ui/Message.tsx'
import { Modal } from '../ui/Modal.tsx'
import { Pager } from '../ui/Pager.tsx'
import { StatusPill } from '../ui/StatusPill.tsx'
import { act, deskState, nightsLeft, type Action, type DeskResult } from './desk.ts'
import { SelectField } from './fields.tsx'
import { filterParams, isPeriod, MAX_DAYS, parseFilter, STATUSES, type BookingFilter, type Status } from './filter.ts'
import { HotelFrame } from './HotelFrame.tsx'
import { bookingsQuery, type Booking } from './queries.ts'

const REFRESH_MS = 30_000

export const Component = () => <HotelFrame tab="Bookings">{(id) => <Bookings hotelId={id} />}</HotelFrame>

/** When the server's day begins, on the clock of this device. */
const newDayHere = () => new Date(`${serverToday()}T00:00:00Z`).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' })

function Bookings({ hotelId }: { hotelId: number }) {
  const [params] = useSearchParams()
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const [offset, setOffset] = useState<number>()
  const today = useTimed((now) => serverToday(offset === undefined ? undefined : new Date(now + offset)))
  const todayHere = useTimed(() => dayOf(new Date()))
  const filter = parseFilter(params, today)
  const { data, error, refetch, isPlaceholderData } = useQuery({ ...bookingsQuery(hotelId, filter), refetchInterval: REFRESH_MS })
  // The server's clock, in case the one of this device is wrong. A difference of seconds is only the way the answer took.
  if (data && (offset === undefined || Math.abs(data.offset - offset) > 5_000)) setOffset(data.offset)

  const [leaving, setLeaving] = useState<Booking | null>(null)
  const [said, setSaid] = useState<Said | null>(null)
  const desk = useMutation({
    mutationFn: ({ booking, action }: { booking: Booking; action: Action }) => act(hotelId, booking, action),
    onMutate: () => setSaid(null),
    onSuccess: (result, { booking, action }) => setSaid(explain(result, booking, action)),
    onError: (failure) => setSaid({ text: describe(failure), problem: true }),
    onSettled: () => {
      setLeaving(null)
      return queryClient.invalidateQueries({ queryKey: ['manage', hotelId] })
    },
  })

  const link = (next: Partial<BookingFilter>) => filterParams(next, today)
  const quick: [string, Partial<BookingFilter>][] = [
    ['Today', { from: today, to: today }],
    ['Next 7 days', { from: today, to: addDays(today, 7) }],
    ['In the house', { from: addDays(today, -MAX_DAYS), to: today, status: 'CHECKED_IN' }],
  ]

  return (
    <>
      <nav aria-label="Quick filters" className="mb-3 flex flex-wrap gap-2">
        {quick.map(([label, wanted]) => {
          const current = link(wanted) === link({ ...filter, page: 0 })
          return (
            <Link key={label} to={link(wanted)} aria-current={current ? 'true' : undefined} className={`${buttonClass('secondary')} ${current ? 'bg-navy-100!' : ''}`}>
              {label}
            </Link>
          )
        })}
      </nav>
      <FilterForm key={link({ ...filter, page: 0 })} filter={filter} onChange={(next) => void navigate(link(next), { preventScrollReset: true })} />
      <p className="mt-3 mb-4 text-sm text-slate-600">
        Shows stays that touch any of these days, arrivals and departures included.
        {today !== todayHere && ` The hotel system still counts ${formatDay(today)}: its days begin at ${newDayHere()} your time.`}
      </p>
      <Message said={said} />
      {error && !data ? (
        <Notice title="We couldn't load the bookings" action={<Button onClick={() => void refetch()}>Try again</Button>}>
          {describe(error)}
        </Notice>
      ) : !data ? (
        <p role="status">Loading…</p>
      ) : (
        <>
          <p role="status" className="mb-3 text-sm text-slate-700">
            {count(data.totalElements, 'booking')}
          </p>
          {data.content.length === 0 ? (
            data.totalElements > 0 ? (
              <Notice title="There are not that many pages" action={<Link to={link({ ...filter, page: 0 })} className={buttonClass()}>Go to the first page</Link>} />
            ) : (
              <Notice title="No bookings">Nothing matches these days and this status.</Notice>
            )
          ) : (
            <ul aria-busy={isPlaceholderData} className={`space-y-3 ${isPlaceholderData ? 'opacity-50' : ''}`}>
              {data.content.map((booking) => (
                <li key={booking.id}>
                  <BookingRow
                    booking={booking}
                    today={today}
                    todayHere={todayHere}
                    busy={desk.isPending || isPlaceholderData}
                    onCheckIn={() => desk.mutate({ booking, action: 'check-in' })}
                    onCheckOut={() => setLeaving(booking)}
                  />
                </li>
              ))}
            </ul>
          )}
          <Pager page={filter.page} totalPages={data.content.length ? data.totalPages : 0} link={(page) => link({ ...filter, page })} />
        </>
      )}
      {leaving && (
        <CheckOutDialog
          booking={leaving}
          today={today}
          dayDiffers={today !== todayHere}
          busy={desk.isPending}
          onConfirm={() => desk.mutate({ booking: leaving, action: 'check-out' })}
          onClose={() => setLeaving(null)}
        />
      )}
    </>
  )
}

function explain(result: DeskResult, { guestName, roomNumber }: Booking, action: Action): Said {
  switch (result.kind) {
    case 'done':
      return { text: action === 'check-in' ? `${guestName} is checked in to room ${roomNumber}.` : `${guestName} has checked out of room ${roomNumber}.` }
    case 'changed':
      return { text: `This booking has changed in the meantime. It is now: ${RESERVATION_STATUS[result.status]}.`, problem: true }
    case 'occupied':
      return { text: `Room ${roomNumber} still has its last guest checked in. Check them out first; “In the house” shows who it is.`, problem: true }
    case 'not-today':
      return { text: `${guestName} can only be checked in on the days of the stay. The hotel system's days begin at ${newDayHere()} your time.`, problem: true }
    case 'unsure':
      return { text: 'The connection broke, and the booking has not changed so far. Look at its status below and try again. Trying again does no harm.', problem: true }
  }
}

function FilterForm({ filter, onChange }: { filter: BookingFilter; onChange: (filter: BookingFilter) => void }) {
  const [from, setFrom] = useState(filter.from)
  const [to, setTo] = useState(filter.to)
  const [status, setStatus] = useState<Status | ''>(filter.status ?? '')
  const [wrong, setWrong] = useState(false)

  function submit(event: FormEvent) {
    event.preventDefault()
    const fine = isPeriod(from, to)
    setWrong(!fine)
    if (fine) onChange({ from, to, status: status || undefined, page: 0 })
  }

  return (
    <form noValidate onSubmit={submit} aria-label="Filter bookings" className="grid items-start gap-4 rounded-2xl bg-white p-4 shadow-sm ring-1 ring-slate-200 sm:grid-cols-3 lg:grid-cols-[1fr_1fr_1fr_auto]">
      <Field id="from" label="From" type="date" value={from} onChange={(e) => setFrom(e.target.value)} />
      <Field id="to" label="To" type="date" value={to} error={wrong ? `Choose a day after the first one, at most ${MAX_DAYS} days later.` : undefined} onChange={(e) => setTo(e.target.value)} />
      <SelectField
        id="status"
        label="Status"
        value={status}
        options={[['', 'Any status'], ...STATUSES.map((value) => [value, RESERVATION_STATUS[value]] as const)]}
        onChange={setStatus}
      />
      <Button type="submit" className="sm:col-span-3 lg:col-span-1 lg:mt-6">
        Show
      </Button>
    </form>
  )
}

interface RowProps {
  booking: Booking
  today: Day
  todayHere: Day
  busy: boolean
  onCheckIn: () => void
  onCheckOut: () => void
}

function BookingRow({ booking, today, todayHere, busy, onCheckIn, onCheckOut }: RowProps) {
  const state = deskState(booking, today, todayHere)
  return (
    <article className="flex flex-wrap items-center justify-between gap-x-6 gap-y-3 rounded-2xl bg-white p-4 shadow-sm ring-1 ring-slate-200">
      <div className="min-w-0 flex-1 basis-64">
        <h2 className="font-semibold wrap-break-word text-navy-900">
          <bdi>{booking.guestName}</bdi>
        </h2>
        <p className="text-sm break-all text-slate-600">{booking.guestEmail}</p>
        <p className="mt-1 text-sm text-slate-700">
          Room {booking.roomNumber} · {formatDay(booking.checkIn)} – {formatDay(booking.checkOut)}
        </p>
        <p className="text-sm text-slate-700">
          {count(booking.guests, 'guest')} · {formatMoney(booking.totalAmount)}
          {booking.pointsUsed > 0 && ` (${formatMoney(pointsValue(booking.pointsUsed))} of it in points)`} · #{booking.id}
        </p>
      </div>
      <div className="flex flex-wrap items-center gap-3">
        {state === 'waiting' && <p className="text-sm text-slate-600">Check-in opens at {newDayHere()}</p>}
        {state === 'missed' && <p className="text-sm text-slate-600">Never checked in</p>}
        {state === 'check-out' && booking.checkOut < today && <p className="text-sm font-medium text-red-700">Should have left</p>}
        <StatusPill status={booking.status} />
        {state === 'check-in' && (
          <Button disabled={busy} onClick={onCheckIn} aria-label={`Check in ${booking.guestName}`}>
            Check in
          </Button>
        )}
        {state === 'check-out' && (
          <Button variant="secondary" disabled={busy} onClick={onCheckOut} aria-haspopup="dialog" aria-label={`Check out ${booking.guestName}`}>
            Check out
          </Button>
        )}
      </div>
    </article>
  )
}

interface CheckOutProps {
  booking: Booking
  today: Day
  dayDiffers: boolean
  busy: boolean
  onConfirm: () => void
  onClose: () => void
}

/** Always asks, as a check-out can't be undone, and says what it costs the guest to leave early. */
function CheckOutDialog({ booking, today, dayDiffers, busy, onConfirm, onClose }: CheckOutProps) {
  const dialog = useRef<HTMLDialogElement>(null)
  const nights = nightsLeft(booking, today)
  return (
    <Modal ref={dialog} title={nights ? 'Check out early, without a refund?' : 'Check out?'} onClose={onClose}>
      <p className="mt-2 wrap-break-word text-slate-700">
        <bdi>{booking.guestName}</bdi>, room {booking.roomNumber}, is booked until {formatDay(booking.checkOut)}.
      </p>
      {nights > 0 && (
        <div className="mt-3 rounded-xl bg-orange-50 p-4 text-sm text-orange-950 ring-1 ring-orange-200">
          <p className="font-semibold">
            {count(nights, 'night')} left: {formatDay(today)} – {formatDay(booking.checkOut)}
          </p>
          <ul className="mt-2 list-disc space-y-1 pl-5">
            <li>The guest gets no money back for them.</li>
            <li>They go back on sale at once, and someone else may book them.</li>
          </ul>
          {dayDiffers && <p className="mt-2">The hotel system still counts {formatDay(today)}. Its next day begins at {newDayHere()} your time.</p>}
        </div>
      )}
      <p className="mt-3 text-slate-700">This can&apos;t be undone.</p>
      <div className="mt-6 flex flex-wrap justify-end gap-3">
        <Button variant="secondary" onClick={() => dialog.current?.close()}>
          Keep checked in
        </Button>
        <Button disabled={busy} onClick={onConfirm}>
          {busy ? 'Checking out…' : nights ? 'Check out, no refund' : 'Check out'}
        </Button>
      </div>
    </Modal>
  )
}
