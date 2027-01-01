import { keepPreviousData, useQuery } from '@tanstack/react-query'
import { useRef, useState, type FormEvent } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router'
import { describe } from '../api/failure.ts'
import { useTimed } from '../flash/clock.ts'
import { addDays, formatDay, isDay, serverToday, type Day } from '../lib/dates.ts'
import { count } from '../lib/text.ts'
import { Button, buttonClass, Field, Notice } from '../ui/controls.tsx'
import { Modal } from '../ui/Modal.tsx'
import { asked, blockStatus, buildRows, isHeld, LENGTHS, parsePeriod, periodParams, type Period, type Row, type Span } from './calendar.ts'
import { CalendarGrid, HELD, LOOKS } from './CalendarGrid.tsx'
import { SelectField } from './fields.tsx'
import { filterParams } from './filter.ts'
import { HotelFrame } from './HotelFrame.tsx'
import { calendarQuery } from './queries.ts'

const REFRESH_MS = 60_000

export const Component = () => <HotelFrame tab="Calendar">{(id) => <Calendar hotelId={id} />}</HotelFrame>

function Calendar({ hotelId }: { hotelId: number }) {
  const [params] = useSearchParams()
  const navigate = useNavigate()
  const today = useTimed(() => serverToday())
  const period = parsePeriod(params, today)
  const [from, to] = asked(period)
  const { data, error, refetch, isPlaceholderData } = useQuery({ ...calendarQuery(hotelId, from, to), refetchInterval: REFRESH_MS, placeholderData: keepPreviousData })
  const [open, setOpen] = useState<{ span: Span; row: Row } | null>(null)

  const link = (next: Partial<Period>) => periodParams({ ...period, ...next }, today)
  const shown = `${period.from} ${period.days}`
  const days = Array.from({ length: period.days }, (_, i) => addDays(period.from, i))

  return (
    <>
      <PeriodForm key={`form ${shown}`} period={period} onChange={(next) => void navigate(link(next), { preventScrollReset: true })} />
      <nav aria-label="Days" className="my-4 flex flex-wrap gap-2">
        <Link to={link({ from: addDays(period.from, -period.days) })} preventScrollReset className={buttonClass('secondary')}>Earlier</Link>
        <Link to={link({ from: today })} preventScrollReset className={buttonClass('secondary')}>Today</Link>
        <Link to={link({ from: addDays(period.from, period.days) })} preventScrollReset className={buttonClass('secondary')}>Later</Link>
      </nav>
      <p role="status" className="mb-3 text-sm text-slate-700">
        {data && !isPlaceholderData ? `${count(data.rooms.length, 'room')}, ${formatDay(period.from)} – ${formatDay(addDays(period.from, period.days - 1))}` : error ? '' : 'Loading…'}
      </p>
      <Legend />
      <p id="calendar-help" className="mb-3 text-sm text-slate-600">
        Each square is a night. Select a colored one for details. On a keyboard, move with the arrow keys and press Enter.
      </p>
      {error && !data ? (
        <Notice title="We couldn't load the calendar" action={<Button onClick={() => void refetch()}>Try again</Button>}>
          {describe(error)}
        </Notice>
      ) : !data || isPlaceholderData ? (
        <div aria-hidden="true" className="h-96 animate-pulse rounded-2xl bg-slate-200" />
      ) : data.rooms.length === 0 ? (
        <Notice title="No rooms yet">Rooms you add will show up here.</Notice>
      ) : (
        <CalendarGrid key={`grid ${shown}`} rows={buildRows(data, period)} days={days} today={today} onOpen={(span, row) => setOpen({ span, row })} />
      )}
      {open && <Details hotelId={hotelId} {...open} firstShown={period.from} today={today} onClose={() => setOpen(null)} />}
    </>
  )
}

function PeriodForm({ period, onChange }: { period: Period; onChange: (period: Period) => void }) {
  const [from, setFrom] = useState(period.from)
  const [days, setDays] = useState(String(period.days))
  const [wrong, setWrong] = useState(false)
  function submit(event: FormEvent) {
    event.preventDefault()
    setWrong(!isDay(from))
    if (isDay(from)) onChange({ from, days: LENGTHS.find((length) => String(length) === days) ?? 30 })
  }
  return (
    <form noValidate onSubmit={submit} aria-label="Choose the days" className="grid items-start gap-4 rounded-2xl bg-white p-4 shadow-sm ring-1 ring-slate-200 sm:grid-cols-[1fr_1fr_auto]">
      <Field id="from" label="First day" type="date" value={from} error={wrong ? 'Choose a day.' : undefined} onChange={(e) => setFrom(e.target.value)} />
      <SelectField id="days" label="Show" value={days} options={LENGTHS.map((length) => [String(length), count(length, 'day')] as const)} onChange={setDays} />
      <Button type="submit" className="sm:mt-6">
        Show
      </Button>
    </form>
  )
}

const LEGEND = [
  ['Free', 'border border-slate-300 bg-white'],
  ['Awaiting payment', LOOKS.PAYMENT_PENDING],
  ['Confirmed', LOOKS.CONFIRMED],
  ['Checked in', LOOKS.CHECKED_IN],
  ['Checked out', LOOKS.CHECKED_OUT],
  ['Held for a flash sale', HELD],
  ['Out of use, can’t be booked', 'bg-slate-200 ring-1 ring-slate-300'],
] as const

const Legend = () => (
  <ul aria-label="Colors" className="mb-2 flex flex-wrap gap-x-4 gap-y-2 text-sm text-slate-700">
    {LEGEND.map(([label, look]) => (
      <li key={label} className="flex items-center gap-2">
        <span aria-hidden="true" className={`h-4 w-6 rounded ${look}`} />
        {label}
      </li>
    ))}
  </ul>
)

interface DetailsProps {
  hotelId: number
  span: Span
  row: Row
  firstShown: Day
  today: Day
  onClose: () => void
}

function Details({ hotelId, span, row, firstShown, today, onClose }: DetailsProps) {
  const dialog = useRef<HTMLDialogElement>(null)
  const { block } = span
  // A stay that goes on beyond the days shown was cut off there by the server.
  const first = addDays(firstShown, span.first)
  const leaves = addDays(firstShown, span.last + 1)
  return (
    <Modal ref={dialog} title={`Room ${row.room.roomNumber}: ${blockStatus(block)}`} onClose={onClose}>
      <dl className="mt-3 grid grid-cols-[auto_1fr] gap-x-4 gap-y-2 text-sm">
        {block.guestName !== null && (
          <>
            <dt className="text-slate-600">Guest</dt>
            <dd className="wrap-break-word"><bdi>{block.guestName}</bdi></dd>
            <dt className="text-slate-600">Booking</dt>
            <dd>#{block.reservationId}</dd>
          </>
        )}
        {block.flashSaleName !== null && (
          <>
            <dt className="text-slate-600">Flash sale</dt>
            <dd className="wrap-break-word"><bdi>{block.flashSaleName}</bdi></dd>
          </>
        )}
        <dt className="text-slate-600">From</dt>
        <dd>{span.startsBefore ? `Before ${formatDay(first)}` : formatDay(first)}</dd>
        <dt className="text-slate-600">Until</dt>
        <dd>{span.endsAfter ? `After ${formatDay(leaves)}` : formatDay(leaves)}</dd>
      </dl>
      {isHeld(block) && <p className="mt-3 text-sm text-slate-700">Nobody has bought it so far. It can&apos;t be booked any other way until the sale ends.</p>}
      <div className="mt-6 flex flex-wrap justify-end gap-3">
        <Button variant="secondary" onClick={() => dialog.current?.close()}>
          Close
        </Button>
        {isHeld(block) ? (
          <Link to={`/manage/hotels/${hotelId}/flash-sales`} className={buttonClass()}>Go to flash sales</Link>
        ) : (
          <Link to={`/manage/hotels/${hotelId}${filterParams({ from: first, to: first }, today)}`} className={buttonClass()}>Find in bookings</Link>
        )}
      </div>
    </Modal>
  )
}
