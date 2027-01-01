import { useQuery } from '@tanstack/react-query'
import type { ReactNode } from 'react'
import { Link, NavLink, useParams } from 'react-router'
import { ApiFailure, describe } from '../api/failure.ts'
import { Button, buttonClass, Notice } from '../ui/controls.tsx'
import type { Hotel } from './forms.ts'
import { hotelQuery } from './queries.ts'

const tabClass = ({ isActive }: { isActive: boolean }) =>
  `inline-flex min-h-11 items-center border-b-2 px-3 text-sm font-medium ${isActive ? 'border-orange-500 text-navy-900' : 'border-transparent text-slate-600 hover:text-navy-900'}`

interface Props {
  tab: string
  /** The hotel is null if it is closed. */
  children: (id: number, hotel: Hotel | null) => ReactNode
}

/** The heading and tabs around every page about one hotel. */
export function HotelFrame({ tab, children }: Props) {
  const { id } = useParams()
  // The key starts afresh for another hotel.
  return /^\d{1,15}$/.test(id ?? '') ? <Frame key={id} id={Number(id)} tab={tab}>{children}</Frame> : <Missing />
}

const back = <Link to="/manage" className={buttonClass()}>Go to my hotels</Link>
const Missing = () => <Notice wholePage title="Hotel not found" action={back} />

function Frame({ id, tab, children }: Props & { id: number }) {
  const { data: hotel, error, refetch } = useQuery(hotelQuery(id))

  if (hotel === undefined) {
    if (!error) {
      return (
        <div role="status" className="h-40 animate-pulse rounded-3xl bg-slate-200">
          <span className="sr-only">Loading…</span>
        </div>
      )
    }
    const status = error instanceof ApiFailure ? error.status : 0
    if (status === 404) return <Missing />
    if (status === 403) return <Notice wholePage title="You don't manage this hotel" action={back} />
    return (
      <Notice wholePage title="We couldn't load this hotel" action={<Button onClick={() => void refetch()}>Try again</Button>}>
        {describe(error)}
      </Notice>
    )
  }

  const name = hotel?.name ?? `Closed hotel #${id}`
  return (
    <>
      <title>{`${tab} · ${name} – StayNow`}</title>
      <Link to="/manage" className="inline-flex min-h-11 items-center text-sm font-medium text-navy-700 hover:underline">
        ← All hotels
      </Link>
      <h1 className="text-2xl font-bold wrap-break-word text-navy-900">
        <bdi>{name}</bdi>
      </h1>
      {hotel && <p className="text-slate-600">{hotel.city}</p>}
      <nav aria-label="Hotel" className="mt-4 mb-6 flex flex-wrap border-b border-slate-300">
        <NavLink to={`/manage/hotels/${id}`} end className={tabClass}>Bookings</NavLink>
        <NavLink to={`/manage/hotels/${id}/calendar`} className={tabClass}>Calendar</NavLink>
        <NavLink to={`/manage/hotels/${id}/flash-sales`} className={tabClass}>Flash sales</NavLink>
        {hotel && <NavLink to={`/manage/hotels/${id}/rooms`} className={tabClass}>Rooms</NavLink>}
        {hotel && <NavLink to={`/manage/hotels/${id}/details`} className={tabClass}>Details</NavLink>}
      </nav>
      {!hotel && (
        <p className="mb-6 rounded-xl bg-orange-50 p-4 text-sm text-orange-950 ring-1 ring-orange-200">
          This hotel is closed and is no longer in your list. Guests who had booked can still be checked in and out here: save the address of this page, as there is no
          other way back to it.
        </p>
      )}
      {children(id, hotel)}
    </>
  )
}

/** For pages that only an open hotel has. */
export const ClosedNotice = ({ id }: { id: number }) => (
  <Notice title="Nothing can be changed any more" action={<Link to={`/manage/hotels/${id}`} className={buttonClass()}>Go to its bookings</Link>}>
    This hotel is closed.
  </Notice>
)
