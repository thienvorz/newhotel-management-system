import { lazy, Suspense, useId, useRef, useState } from 'react'
import { firstCheckIn, formatDay, MAX_NIGHTS, nightsBetween, type Day } from '../lib/dates.ts'
import { count } from '../lib/text.ts'
import { Button, inputClass } from './controls.tsx'

// The calendar is only loaded when someone opens it.
const loadCalendar = () => import('./StayCalendar.tsx')
const StayCalendar = lazy(loadCalendar)

export interface Stay {
  checkIn: Day
  checkOut: Day
}

interface Props {
  value: Stay | null
  onChange: (stay: Stay | null) => void
}

export function StayPicker({ value, onChange }: Props) {
  const dialog = useRef<HTMLDialogElement>(null)
  const id = useId()
  const [open, setOpen] = useState(false)

  return (
    <div>
      <span id={`${id}-label`} className="mb-1 block text-sm font-medium text-slate-700">
        Check-in – check-out
      </span>
      <button
        type="button"
        id={`${id}-button`}
        aria-haspopup="dialog"
        aria-labelledby={`${id}-label ${id}-button`}
        className={`${inputClass} text-left`}
        onPointerEnter={() => void loadCalendar()}
        onClick={() => {
          setOpen(true)
          dialog.current?.showModal()
        }}
      >
        {value ? `${formatDay(value.checkIn)} – ${formatDay(value.checkOut)}` : <span className="text-slate-600">Choose dates</span>}
      </button>
      <dialog
        ref={dialog}
        aria-label="Choose your dates"
        onClose={() => setOpen(false)}
        className="m-auto w-fit max-w-[calc(100vw-1rem)] rounded-2xl bg-white p-4 shadow-xl sm:p-6"
      >
        {open && (
          <Suspense fallback={<p className="p-8 text-center text-slate-600">Loading the calendar…</p>}>
            <StayCalendar value={value} firstDay={firstCheckIn()} onChange={onChange} />
          </Suspense>
        )}
        <div className="mt-4 flex items-center justify-between gap-3">
          <p aria-live="polite" className="text-sm text-slate-600">
            {value ? count(nightsBetween(value.checkIn, value.checkOut), 'night') : `Up to ${MAX_NIGHTS} nights`}
          </p>
          <div className="flex gap-2">
            <Button variant="secondary" onClick={() => onChange(null)} disabled={!value}>
              Clear dates
            </Button>
            <Button onClick={() => dialog.current?.close()}>Done</Button>
          </div>
        </div>
      </dialog>
    </div>
  )
}
