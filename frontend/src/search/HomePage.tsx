import { useQuery } from '@tanstack/react-query'
import type { ComponentProps } from 'react'
import { Link, useNavigate } from 'react-router'
import { citiesQuery } from './queries.ts'
import { SearchForm } from './SearchForm.tsx'
import { toParams } from './criteria.ts'

const pathTo = (main: Parameters<ComponentProps<typeof SearchForm>['onSearch']>[0]) =>
  `/hotels?${toParams({ ...main, sort: 'starRating,desc', page: 0 })}`

export function Component() {
  const navigate = useNavigate()
  const cities = useQuery(citiesQuery)
  return (
    <>
      <title>StayNow – Hotel booking</title>
      <section className="rounded-3xl bg-linear-to-br from-navy-900 to-navy-700 px-5 pt-10 pb-24 text-white sm:px-10 sm:pt-14">
        <h1 className="max-w-xl text-3xl font-bold text-balance sm:text-4xl">Find a place to stay for your next trip</h1>
        <p className="mt-3 max-w-xl text-navy-100">We only show hotels with a free room on every night of your stay.</p>
      </section>
      <div className="-mt-16 px-3 sm:px-8">
        <SearchForm initial={{}} onSearch={(main) => void navigate(pathTo(main))} />
      </div>
      {cities.data && cities.data.length > 0 && (
        <section className="mt-10">
          <h2 className="text-xl font-semibold text-navy-900">Destinations with rooms</h2>
          <ul className="mt-4 flex flex-wrap gap-3">
            {cities.data.slice(0, 12).map((city) => (
              <li key={city}>
                <Link to={pathTo({ city })} className="inline-flex min-h-11 items-center rounded-full bg-white px-5 font-medium text-navy-800 shadow-sm ring-1 ring-navy-200 hover:bg-navy-50">
                  {city}
                </Link>
              </li>
            ))}
          </ul>
        </section>
      )}
    </>
  )
}
