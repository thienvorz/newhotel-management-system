import { useQuery } from '@tanstack/react-query'
import { Link, useSearchParams } from 'react-router'
import { describe } from '../api/failure.ts'
import { formatDay, nightsBetween } from '../lib/dates.ts'
import { ROOM_TYPES } from '../lib/labels.ts'
import { formatMoney } from '../lib/money.ts'
import { count } from '../lib/text.ts'
import { Button, buttonClass, Notice } from '../ui/controls.tsx'
import { formatLeft, secondsUntil, useTimed } from './clock.ts'
import { salesQuery } from './queries.ts'
import { phaseOf, totalOf, type Sale } from './sale.ts'

const REFRESH_MS = 20_000

export function Component() {
  const [params] = useSearchParams()
  const page = Math.max(0, Math.min(Math.trunc(Number(params.get('page') ?? 1)) || 1, 10_000) - 1)
  const list = useQuery({ ...salesQuery(page), refetchInterval: REFRESH_MS })
  const sales = list.data?.sales ?? []
  // Plain text, so that the page renders again only when a sale opens or ends.
  const open = useTimed((now) => sales.filter((sale) => phaseOf(sale, now) === 'open').map(({ id }) => id).join()).split(',')
  const over = useTimed((now) => sales.filter((sale) => phaseOf(sale, now) === 'over').map(({ id }) => id).join()).split(',')
  const openNow = sales.filter(({ id }) => open.includes(String(id)))
  const comingUp = sales.filter(({ id }) => !open.includes(String(id)) && !over.includes(String(id)))

  return (
    <>
      <title>Flash sales – StayNow</title>
      <h1 className="text-2xl font-bold text-navy-900">Flash sales</h1>
      <p className="mt-2 mb-6 max-w-prose text-slate-700">
        A few rooms at a special price, for a short time. You wait in a fair queue, and when it is your turn a room is kept for you while you book.
      </p>
      {list.error && !list.data ? (
        <Notice title="We couldn't load the flash sales" action={<Button onClick={() => void list.refetch()}>Try again</Button>}>
          {describe(list.error)}
        </Notice>
      ) : !list.data ? (
        <p role="status">Loading…</p>
      ) : openNow.length + comingUp.length === 0 ? (
        <Notice title="No flash sales right now" action={<Link to="/hotels" className={buttonClass()}>Find a room</Link>}>
          Please come back later. Rooms at their usual price are always here.
        </Notice>
      ) : (
        <div className="space-y-8">
          <Group title="Open now" sales={openNow} open />
          <Group title="Coming up" sales={comingUp} />
        </div>
      )}
      {list.data && list.data.totalPages > 1 && (
        <nav aria-label="Pages" className="mt-6 flex items-center justify-between gap-3">
          {page > 0 ? <Link to={`?page=${page}`} rel="prev" className={buttonClass('secondary')}>Previous</Link> : <span />}
          <span className="text-sm text-slate-700">
            Page {page + 1} of {list.data.totalPages}
          </span>
          {page + 1 < list.data.totalPages ? <Link to={`?page=${page + 2}`} rel="next" className={buttonClass('secondary')}>Next</Link> : <span />}
        </nav>
      )}
    </>
  )
}

function Group({ title, sales, open = false }: { title: string; sales: Sale[]; open?: boolean }) {
  if (sales.length === 0) return null
  return (
    <section>
      <h2 className="mb-3 text-lg font-semibold text-navy-900">{title}</h2>
      <ul className="grid gap-4 md:grid-cols-2">
        {sales.map((sale) => (
          <li key={sale.id}>
            <SaleCard sale={sale} open={open} />
          </li>
        ))}
      </ul>
    </section>
  )
}

function SaleCard({ sale, open }: { sale: Sale; open: boolean }) {
  const left = useTimed((now) => formatLeft(secondsUntil(open ? sale.closes : sale.opens, now)))
  const nights = nightsBetween(sale.checkIn, sale.checkOut)
  return (
    <article className="relative flex h-full flex-col gap-4 rounded-2xl bg-white p-5 shadow-sm ring-1 ring-slate-200 transition-shadow focus-within:ring-2 focus-within:ring-orange-500 hover:shadow-md">
      <div className="flex items-start justify-between gap-4">
        <div className="min-w-0">
          <h3 className="text-lg font-semibold wrap-break-word text-navy-900">
            <Link to={`/flash-sales/${sale.id}`} className="outline-none after:absolute after:inset-0">
              {sale.name}
            </Link>
          </h3>
          <p className="text-sm wrap-break-word text-slate-700">{sale.hotelName}</p>
          <p className="mt-2 text-sm text-slate-600">
            {ROOM_TYPES[sale.roomType]}, sleeps {sale.capacity}
            <br />
            {formatDay(sale.checkIn)} – {formatDay(sale.checkOut)}
          </p>
        </div>
        <div className="shrink-0 text-right">
          <p className="text-xl font-bold text-navy-900">{formatMoney(sale.price)}</p>
          <p className="text-sm text-slate-600">per night</p>
          {nights > 1 && (
            <p className="mt-1 text-sm font-medium">
              {count(nights, 'night')}: {formatMoney(totalOf(sale))}
            </p>
          )}
        </div>
      </div>
      <div className="mt-auto flex flex-wrap justify-between gap-x-4 gap-y-1 border-t border-slate-200 pt-3 text-sm font-medium">
        <p className="text-orange-800">{!open ? count(sale.rooms, 'room') : sale.roomsLeft > 0 ? `${sale.roomsLeft} of ${count(sale.rooms, 'room')} left` : 'All rooms are taken for now'}</p>
        <p className="text-slate-700">
          {open ? 'Ends in' : 'Opens in'} <span className="tabular-nums">{left}</span>
        </p>
      </div>
    </article>
  )
}
