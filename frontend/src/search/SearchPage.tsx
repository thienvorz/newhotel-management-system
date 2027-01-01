import { useQuery } from '@tanstack/react-query'
import { startTransition, useOptimistic, useRef, useState } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router'
import { describe } from '../api/failure.ts'
import { count } from '../lib/text.ts'
import { Button, buttonClass, inputClass, Notice } from '../ui/controls.tsx'
import { parseCriteria, SORTS, toParams, type Criteria, type Sort } from './criteria.ts'
import { Filters } from './Filters.tsx'
import { HotelCard } from './HotelCard.tsx'
import { searchQuery } from './queries.ts'
import { SearchForm } from './SearchForm.tsx'

/** Off only in the build that measures what it is worth, see docs/measurements. */
const PREFETCH = import.meta.env.VITE_PREFETCH !== 'off'

const savesData = () => (navigator as { connection?: { saveData?: boolean } }).connection?.saveData === true

export function Component() {
  const [params] = useSearchParams()
  const navigate = useNavigate()
  // The router updates the address a moment later. Until then, show and build on what was just
  // chosen: a checkbox would otherwise jump back, and the second of two quick clicks undo the first.
  const [criteria, choose] = useOptimistic(parseCriteria(params))
  const filters = useRef<HTMLDialogElement>(null)
  const [filtersOpen, setFiltersOpen] = useState(false)

  const results = useQuery(searchQuery(criteria))
  const { data, error, isPlaceholderData } = results

  // A second observer rather than prefetchQuery: when the filters change it lets go of the next
  // page, which aborts the request. Going to that page keeps it, as the first observer takes over.
  useQuery({
    ...searchQuery({ ...criteria, page: criteria.page + 1 }),
    enabled: PREFETCH && data !== undefined && !isPlaceholderData && !data.last && !savesData(),
    notifyOnChangeProps: [],
  })

  function change(patch: Partial<Criteria>, options?: { replace: boolean }) {
    const next = { ...criteria, page: 0, ...patch }
    startTransition(async () => {
      choose(next)
      await navigate(`?${toParams(next)}`, { replace: options?.replace ?? false, preventScrollReset: true })
    })
  }
  function openFilters() {
    setFiltersOpen(true)
    filters.current?.showModal()
  }
  const clear = () => change({ minPrice: undefined, maxPrice: undefined, starRating: undefined, amenityIds: undefined, roomType: undefined })

  const pageLink = (page: number) => `?${toParams({ ...criteria, page })}`
  const { city, checkIn, checkOut, guests } = criteria
  const stay = toParams({ checkIn, checkOut, guests, sort: 'starRating,desc', page: 0 }).toString()
  const active = [criteria.minPrice, criteria.maxPrice, criteria.starRating, criteria.roomType].filter((x) => x !== undefined).length + (criteria.amenityIds?.length ?? 0)

  return (
    <>
      <title>{`${city ? `Hotels in ${city}` : 'Find a hotel'} – StayNow`}</title>
      <h1 className="mb-4 text-2xl font-bold text-navy-900">{city ? `Hotels in ${city}` : 'Find a hotel'}</h1>
      <SearchForm key={[city, checkIn, checkOut, guests].join()} initial={criteria} onSearch={change} />

      <div className="mt-6 grid gap-6 lg:grid-cols-[16rem_1fr]">
        <aside aria-label="Filters" className="hidden self-start rounded-2xl bg-white p-5 shadow-sm ring-1 ring-slate-200 lg:block">
          <Filters criteria={criteria} onChange={change} idPrefix="side" />
        </aside>

        <section aria-label="Results" className="min-w-0">
          <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
            <p role="status" className="text-sm text-slate-700">
              {data ? `${count(data.totalElements, 'hotel')} found` : error ? '' : 'Searching…'}
            </p>
            <div className="flex gap-2">
              <Button variant="secondary" className="lg:hidden" onClick={openFilters}>
                Filters{active > 0 && ` (${active})`}
              </Button>
              <select aria-label="Sort by" className={`${inputClass} w-auto`} value={criteria.sort} onChange={(e) => change({ sort: e.target.value as Sort })}>
                {Object.entries(SORTS).map(([sort, label]) => (
                  <option key={sort} value={sort}>
                    {label}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {error && !data ? (
            <Notice title="We couldn't load the results" action={<Button onClick={() => void results.refetch()}>Try again</Button>}>
              {describe(error)}
            </Notice>
          ) : !data ? (
            <ul aria-hidden="true" className="space-y-4">
              {[1, 2, 3].map((n) => (
                <li key={n} className="h-44 animate-pulse rounded-2xl bg-slate-200" />
              ))}
            </ul>
          ) : data.content.length === 0 ? (
            <Notice
              title="No hotels match your search"
              action={
                data.totalElements > 0 ? (
                  <Link to={pageLink(0)} className={buttonClass()}>
                    Go to the first page
                  </Link>
                ) : (
                  active > 0 && <Button onClick={clear}>Clear filters</Button>
                )
              }
            >
              Try other dates, another city or fewer filters. City names must be spelled in full.
            </Notice>
          ) : (
            <ul aria-busy={isPlaceholderData} className={`space-y-4 transition-opacity ${isPlaceholderData ? 'opacity-50' : ''}`}>
              {data.content.map((hotel) => (
                <li key={hotel.id}>
                  <HotelCard hotel={hotel} stay={stay && `?${stay}`} />
                </li>
              ))}
            </ul>
          )}

          {data && data.totalPages > 1 && data.content.length > 0 && (
            <nav aria-label="Pages" className="mt-6 flex items-center justify-between gap-3">
              {criteria.page > 0 ? (
                <Link to={pageLink(criteria.page - 1)} rel="prev" className={buttonClass('secondary')}>
                  Previous
                </Link>
              ) : (
                <span />
              )}
              <span className="text-sm text-slate-700">
                Page {criteria.page + 1} of {data.totalPages}
              </span>
              {criteria.page + 1 < data.totalPages ? (
                <Link to={pageLink(criteria.page + 1)} rel="next" className={buttonClass('secondary')}>
                  Next
                </Link>
              ) : (
                <span />
              )}
            </nav>
          )}
        </section>
      </div>

      <dialog
        ref={filters}
        aria-label="Filters"
        onClose={() => setFiltersOpen(false)}
        className="m-auto max-h-[90dvh] w-[calc(100vw-2rem)] max-w-md overflow-y-auto rounded-2xl bg-white p-5 shadow-xl"
      >
        {filtersOpen && <Filters criteria={criteria} onChange={change} idPrefix="dialog" />}
        <div className="sticky bottom-0 mt-6 flex justify-between gap-3 bg-white pt-3">
          <Button variant="secondary" onClick={clear} disabled={active === 0}>
            Clear filters
          </Button>
          <Button onClick={() => filters.current?.close()}>Show results</Button>
        </div>
      </dialog>
    </>
  )
}
