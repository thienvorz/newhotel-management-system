import { queryOptions, useQuery } from '@tanstack/react-query'
import { Link } from 'react-router'
import { api, unwrap } from '../api/client.ts'
import { describe } from '../api/failure.ts'
import { formatMoney } from '../lib/money.ts'
import { count } from '../lib/text.ts'
import { Button, Notice } from '../ui/controls.tsx'

const dashboardQuery = queryOptions({
  queryKey: ['manage', 'dashboard'],
  queryFn: ({ signal }) => unwrap(api.GET('/api/v1/admin/dashboard', { signal })),
})
const whole = new Intl.NumberFormat('en-US')
const percent = new Intl.NumberFormat('en-US', { style: 'percent', maximumFractionDigits: 1 })

export function Component() {
  const { data, error, refetch, isFetching } = useQuery(dashboardQuery)
  return (
    <>
      <title>Dashboard – StayNow</title>
      <div className="mb-6 flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-bold text-navy-900">Dashboard</h1>
        <Button variant="secondary" disabled={isFetching} onClick={() => void refetch()}>
          Refresh
        </Button>
      </div>
      {error && !data ? (
        <Notice title="We couldn't load the figures" action={<Button onClick={() => void refetch()}>Try again</Button>}>
          {describe(error)}
        </Notice>
      ) : !data ? (
        <p role="status">Loading…</p>
      ) : (
        <>
          <dl className="grid grid-cols-1 gap-4 min-[420px]:grid-cols-2 lg:grid-cols-3">
            <Figure label="Revenue" value={formatMoney(data.totalRevenue)} note="All payments received, without those refunded" />
            <Figure label="Current bookings" value={whole.format(data.activeReservations)} note="Paid or checked in, not over yet" />
            <Figure label="Rooms taken tonight" value={percent.format(data.occupancyRate)} note="Held for a flash sale counts as taken" />
            <Figure label="Cancelled" value={percent.format(data.cancellationRate)} note="Of all bookings ever, never paid included" />
            <Figure label="Hotels" value={whole.format(data.totalHotels)} note="Closed ones not counted" />
            <Figure label="Rooms" value={whole.format(data.totalRooms)} note="In open hotels, whatever their status" />
          </dl>
          <section aria-labelledby="top" className="mt-8">
            <h2 id="top" className="mb-3 text-lg font-semibold text-navy-900">
              Most booked hotels
            </h2>
            {data.mostBookedHotels.length === 0 ? (
              <Notice title="No bookings yet" />
            ) : (
              <ol className="divide-y divide-slate-200 rounded-2xl bg-white shadow-sm ring-1 ring-slate-200">
                {data.mostBookedHotels.map((hotel, i) => (
                  <li key={hotel.hotelId} className="flex items-center gap-4 px-4">
                    <span aria-hidden="true" className="w-5 text-right text-sm text-slate-600">
                      {i + 1}
                    </span>
                    <Link to={`/manage/hotels/${hotel.hotelId}`} className="flex min-h-12 min-w-0 flex-1 items-center font-medium text-navy-800 hover:underline">
                      <bdi className="min-w-0 wrap-break-word">{hotel.name}</bdi>
                    </Link>
                    <span className="text-sm whitespace-nowrap text-slate-700">{count(hotel.bookings, 'booking')}</span>
                  </li>
                ))}
              </ol>
            )}
          </section>
        </>
      )}
    </>
  )
}

const Figure = ({ label, value, note }: { label: string; value: string; note: string }) => (
  <div className="flex flex-col rounded-2xl bg-white p-5 shadow-sm ring-1 ring-slate-200">
    <dt className="text-sm font-medium text-slate-700">{label}</dt>
    <dd className="mt-1 text-3xl font-bold wrap-break-word text-navy-900">{value}</dd>
    <dd className="mt-1 text-sm text-slate-600">{note}</dd>
  </div>
)
