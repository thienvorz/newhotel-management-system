import { useState } from 'react'
import { DayPicker, type DateRange } from 'react-day-picker'
import 'react-day-picker/style.css'
import { dayOf, isStay, localDate, MAX_NIGHTS, type Day } from '../lib/dates.ts'
import type { Stay } from './StayPicker.tsx'
import './StayCalendar.css'

const longDate = new Intl.DateTimeFormat('en-US', { dateStyle: 'full' })

interface Props {
  value: Stay | null
  firstDay: Day
  onChange: (stay: Stay | null) => void
}

export default function StayCalendar({ value, firstDay, onChange }: Props) {
  // Holds the first click until there is a second one; only whole stays are reported.
  const [half, setHalf] = useState<Date>()
  const wide = window.matchMedia('(min-width: 768px)').matches
  const selected: DateRange | undefined = half
    ? { from: half, to: undefined }
    : value
      ? { from: localDate(value.checkIn), to: localDate(value.checkOut) }
      : undefined

  function pick(day: Date) {
    const stay = half && { checkIn: dayOf(half), checkOut: dayOf(day) }
    if (stay && isStay(stay.checkIn, stay.checkOut)) {
      setHalf(undefined)
      onChange(stay)
    } else {
      setHalf(day) // first click, or a day before it or too far after: start over from here
    }
  }

  return (
    <>
      <DayPicker
        mode="range"
        selected={selected}
        // By default "February 1st", which does not contain the "1" on the button as a word. People
        // who control the page by voice say what they see.
        labels={{
          labelDayButton: (day, { today, selected: chosen }) => `${today ? 'Today, ' : ''}${longDate.format(day)}${chosen ? ', selected' : ''}`,
        }}
        onSelect={(_, day) => pick(day)}
        numberOfMonths={wide ? 2 : 1}
        defaultMonth={selected?.from ?? localDate(firstDay)}
        startMonth={localDate(firstDay)}
        disabled={{ before: localDate(firstDay) }}
      />
      <p className="mt-2 text-sm text-slate-600">
        {half ? `Choose your check-out day, within ${MAX_NIGHTS} nights.` : 'Choose your check-in day.'}
      </p>
    </>
  )
}
