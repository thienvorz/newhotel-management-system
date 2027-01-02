import { useQuery } from '@tanstack/react-query'
import { Link, useSearchParams } from 'react-router'
import { describe } from '../api/failure.ts'
import { count } from '../lib/text.ts'
import { useUser } from '../session/useUser.ts'
import { Button, buttonClass, HotelClass, Notice } from '../ui/controls.tsx'
import { HotelImage } from '../ui/HotelImage.tsx'
import { Pager } from '../ui/Pager.tsx'
import { pageOf } from './filter.ts'
import { hotelsQuery } from './queries.ts'

export function Component() {
  const user = useUser()
  const [params] = useSearchParams()
  const page = pageOf(params)
  const closed = params.get('closed') === '1'
  const { data, error, refetch, isPlaceholderData } = useQuery(hotelsQuery(page, closed))
  const first = closed ? '?closed=1' : '?'
  const title = user?.role === 'ADMIN' ? 'All hotels' : 'My hotels'
  const add = <Link to="/manage/hotels/new" className={buttonClass()}>Add a hotel</Link>

  return (
    <>
      <title>{`${title} – StayNow`}</title>
      <div className="mb-6 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-navy-900">{title}</h1>
          <p role="status" className="text-sm text-slate-700">
            {data ? count(data.totalElements, closed ? 'closed hotel' : 'hotel') : error ? '' : 'Loading…'}
          </p>
        </div>
        {add}
      </div>
      <nav aria-label="Which hotels" className="mb-4 flex gap-2">
        {([['Open', '?', !closed], ['Closed', '?closed=1', closed]] as const).map(([label, to, current]) => (
          <Link key={label} to={to} aria-current={current ? 'page' : undefined} className={`${buttonClass('secondary')} ${current ? 'bg-navy-100!' : ''}`}>
            {label}
          </Link>
        ))}
      </nav>
      {error && !data ? (
        <Notice title="We couldn't load the hotels" action={<Button onClick={() => void refetch()}>Try again</Button>}>
          {describe(error)}
        </Notice>
      ) : !data ? null : data.totalElements === 0 ? (
        closed ? <Notice title="No closed hotels" /> : <Notice title="You have no open hotels">Add one. Guests can book it as soon as it has rooms.</Notice>
      ) : data.content.length === 0 ? (
        <Notice title="There are not that many pages" action={<Link to={first} className={buttonClass()}>Go to the first page</Link>} />
      ) : (
        <ul aria-busy={isPlaceholderData} className={`grid gap-4 md:grid-cols-2 ${isPlaceholderData ? 'opacity-50' : ''}`}>
          {data.content.map((hotel) => (
            <li
              key={hotel.id}
              className="relative flex overflow-hidden rounded-2xl bg-white shadow-sm ring-1 ring-slate-200 transition-shadow focus-within:ring-2 focus-within:ring-orange-500 hover:shadow-md"
            >
              <HotelImage id={hotel.id} photo={hotel.photos[0]} sizes="200px" className="w-24 shrink-0 sm:w-32" />
              <div className="min-h-28 min-w-0 p-4">
                <h2 className="font-semibold wrap-break-word text-navy-900">
                  <Link to={`/manage/hotels/${hotel.id}`} className="outline-none after:absolute after:inset-0">
                    {hotel.name}
                  </Link>
                </h2>
                <HotelClass stars={hotel.starRating} />
                <p className="mt-1 text-sm wrap-break-word text-slate-600">{[hotel.address, hotel.city].filter(Boolean).join(', ')}</p>
              </div>
            </li>
          ))}
        </ul>
      )}
      {data && <Pager page={page} totalPages={data.content.length ? data.totalPages : 0} link={(n) => `${first}${closed ? '&' : ''}page=${n + 1}`} />}
    </>
  )
}
