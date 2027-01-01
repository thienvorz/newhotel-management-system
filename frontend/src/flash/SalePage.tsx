import { useQuery } from '@tanstack/react-query'
import type { ReactNode } from 'react'
import { Link, useLocation, useParams } from 'react-router'
import { ApiFailure, describe } from '../api/failure.ts'
import type { ReturnTo } from '../app/RequireRole.tsx'
import { formatDay, nightsBetween } from '../lib/dates.ts'
import { ROOM_TYPES } from '../lib/labels.ts'
import { formatMoney } from '../lib/money.ts'
import { count } from '../lib/text.ts'
import { useUser } from '../session/useUser.ts'
import { Button, buttonClass, Notice } from '../ui/controls.tsx'
import { saleQuery } from './queries.ts'
import { QueuePanel, SaleStatus } from './QueuePanel.tsx'
import { totalOf, type Sale } from './sale.ts'

export function Component() {
  const { id } = useParams()
  return /^\d{1,15}$/.test(id ?? '') ? <SalePage key={id} id={Number(id)} /> : <Missing />
}

const Missing = () => (
  <Notice wholePage title="Flash sale not found" action={<Link to="/flash-sales" className={buttonClass()}>See all flash sales</Link>}>
    This sale does not exist, or its hotel is no longer open.
  </Notice>
)

function SalePage({ id }: { id: number }) {
  const user = useUser()
  const { pathname } = useLocation()
  const sale = useQuery(saleQuery(id))

  if (!sale.data) {
    if (!sale.error) return <p role="status">Loading…</p>
    if (sale.error instanceof ApiFailure && sale.error.status === 404) return <Missing />
    return (
      <Notice wholePage title="We couldn't load this flash sale" action={<Button onClick={() => void sale.refetch()}>Try again</Button>}>
        {describe(sale.error)}
      </Notice>
    )
  }

  return (
    <>
      <title>{`${sale.data.name} – StayNow`}</title>
      <h1 className="text-2xl font-bold wrap-break-word text-navy-900">{sale.data.name}</h1>
      <p className="mt-1 mb-6 text-slate-700">
        {formatMoney(sale.data.price)} per night at{' '}
        <Link to={`/hotels/${sale.data.hotelId}`} className="font-medium text-navy-700 underline">
          {sale.data.hotelName}
        </Link>
      </p>
      <div className="grid items-start gap-6 md:grid-cols-[1fr_22rem]">
        {user?.role === 'CUSTOMER' ? (
          <QueuePanel key={user.email} email={user.email} sale={sale.data} />
        ) : (
          <SaleStatus
            sale={sale.data}
            action={
              user ? (
                <p className="text-sm text-slate-700">You are signed in as {user.email}. Only customer accounts can buy.</p>
              ) : (
                <Link to="/sign-in" state={{ path: pathname, roles: ['CUSTOMER'] } satisfies ReturnTo} className={buttonClass()}>
                  Sign in to take part
                </Link>
              )
            }
          />
        )}
        <Offer sale={sale.data} />
      </div>
    </>
  )
}

function Offer({ sale }: { sale: Sale }) {
  const nights = nightsBetween(sale.checkIn, sale.checkOut)
  return (
    <section aria-labelledby="offer" className="rounded-2xl bg-white p-5 shadow-sm ring-1 ring-slate-200">
      <h2 id="offer" className="text-lg font-semibold text-navy-900">
        What you get
      </h2>
      <dl className="mt-4 space-y-2 text-sm">
        <Row label="Room">{`${ROOM_TYPES[sale.roomType]}, sleeps ${sale.capacity}`}</Row>
        <Row label="Check-in">{formatDay(sale.checkIn)}</Row>
        <Row label="Check-out">{formatDay(sale.checkOut)}</Row>
        <Row label="Rooms on sale">{sale.rooms}</Row>
        <Row label={`${formatMoney(sale.price)} × ${count(nights, 'night')}`}>{formatMoney(totalOf(sale))}</Row>
      </dl>
      <p className="mt-4 flex items-baseline justify-between border-t border-slate-200 pt-4">
        <span className="font-semibold">Total</span>
        <span className="text-2xl font-bold text-navy-900">{formatMoney(totalOf(sale))}</span>
      </p>
      <p className="mt-4 text-sm text-slate-600">One room per customer. Free cancellation until the day before check-in, with a full refund.</p>
    </section>
  )
}

const Row = ({ label, children }: { label: string; children: ReactNode }) => (
  <div className="flex justify-between gap-4">
    <dt className="text-slate-600">{label}</dt>
    <dd className="text-right font-medium">{children}</dd>
  </div>
)
