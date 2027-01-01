import { useQuery } from '@tanstack/react-query'
import { useState, type FormEvent } from 'react'
import { Button, Field } from '../ui/controls.tsx'
import { StayPicker, type Stay } from '../ui/StayPicker.tsx'
import type { Criteria } from './criteria.ts'
import { citiesQuery } from './queries.ts'

type Main = Pick<Criteria, 'city' | 'checkIn' | 'checkOut' | 'guests'>

/** Where, when and how many. Give it a key that changes with "initial", as it keeps its own copy while typing. */
export function SearchForm({ initial, onSearch }: { initial: Main; onSearch: (main: Main) => void }) {
  const [city, setCity] = useState(initial.city ?? '')
  const [guests, setGuests] = useState(String(initial.guests ?? 2))
  const [stay, setStay] = useState<Stay | null>(
    initial.checkIn && initial.checkOut ? { checkIn: initial.checkIn, checkOut: initial.checkOut } : null,
  )
  const cities = useQuery(citiesQuery)

  function submit(event: FormEvent) {
    event.preventDefault()
    onSearch({ city: city.trim() || undefined, guests: Number(guests), checkIn: stay?.checkIn, checkOut: stay?.checkOut })
  }

  return (
    <form
      role="search"
      aria-label="Find a hotel"
      onSubmit={submit}
      className="grid items-end gap-4 rounded-2xl bg-white p-4 shadow-md ring-1 ring-slate-200 sm:p-5 md:grid-cols-[1.2fr_1.6fr_0.6fr_auto]"
    >
      <Field id="city" label="City" list="cities" value={city} maxLength={128} autoComplete="off" placeholder="Any" onChange={(e) => setCity(e.target.value)} />
      <datalist id="cities">
        {cities.data?.map((name) => <option key={name} value={name} />)}
      </datalist>
      <StayPicker value={stay} onChange={setStay} />
      <Field id="guests" label="Guests" type="number" min={1} max={20} required value={guests} onChange={(e) => setGuests(e.target.value)} />
      <Button type="submit">Search</Button>
    </form>
  )
}
