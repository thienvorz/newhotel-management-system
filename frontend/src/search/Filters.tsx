import { useEffect, useEffectEvent, useState } from 'react'
import { AMENITIES, ROOM_TYPES } from '../lib/labels.ts'
import { Field, inputClass } from '../ui/controls.tsx'
import { GUEST_RATINGS, type Criteria } from './criteria.ts'

type Change = (patch: Partial<Criteria>, options?: { replace: boolean }) => void

const TYPING_MS = 400

/** Searches once the typing pauses, not on every digit. */
function PriceField({ id, label, value, onCommit }: { id: string; label: string; value: number | undefined; onCommit: (value: number | undefined) => void }) {
  const [text, setText] = useState(value === undefined ? '' : String(value))
  const [shown, setShown] = useState(value)
  if (value !== shown) {
    // Changed from outside, by "clear filters" or the back button.
    setShown(value)
    if (value !== parse(text)) setText(value === undefined ? '' : String(value))
  }
  const commit = useEffectEvent((next: number | undefined) => {
    if (next !== value) onCommit(next)
  })
  useEffect(() => {
    const timer = setTimeout(() => commit(parse(text)), TYPING_MS)
    return () => clearTimeout(timer)
  }, [text])
  return <Field id={id} label={label} type="number" inputMode="decimal" min={0} step="any" value={text} onChange={(e) => setText(e.target.value)} />
}

function parse(text: string): number | undefined {
  const value = Number(text)
  return text.trim() !== '' && Number.isFinite(value) && value >= 0 ? value : undefined
}

/** "idPrefix" because the filters are on the page twice: beside the results, and in the dialog for phones. */
export function Filters({ criteria, onChange, idPrefix }: { criteria: Criteria; onChange: Change; idPrefix: string }) {
  const chosen = criteria.amenityIds ?? []
  const legend = 'mb-2 text-sm font-semibold text-navy-900'
  return (
    <div className="space-y-6">
      <fieldset>
        <legend className={legend}>Price per night (USD)</legend>
        <div className="grid grid-cols-2 gap-3">
          <PriceField id={`${idPrefix}-min`} label="Min" value={criteria.minPrice} onCommit={(minPrice) => onChange({ minPrice }, { replace: true })} />
          <PriceField id={`${idPrefix}-max`} label="Max" value={criteria.maxPrice} onCommit={(maxPrice) => onChange({ maxPrice }, { replace: true })} />
        </div>
      </fieldset>
      <div>
        <label htmlFor={`${idPrefix}-rating`} className={`block ${legend}`}>
          Guest rating
        </label>
        <select
          id={`${idPrefix}-rating`}
          className={inputClass}
          value={criteria.minGuestRating ?? ''}
          onChange={(e) => onChange({ minGuestRating: Number(e.target.value) || undefined })}
        >
          <option value="">Any</option>
          {GUEST_RATINGS.map((rating) => (
            <option key={rating} value={rating}>
              {rating.toFixed(1)} or more
            </option>
          ))}
        </select>
      </div>
      <div>
        <label htmlFor={`${idPrefix}-stars`} className={`block ${legend}`}>
          Hotel class
        </label>
        <select
          id={`${idPrefix}-stars`}
          className={inputClass}
          value={criteria.starRating ?? ''}
          onChange={(e) => onChange({ starRating: Number(e.target.value) || undefined })}
        >
          <option value="">Any</option>
          {[5, 4, 3, 2].map((n) => (
            <option key={n} value={n}>
              {n === 5 ? '5 stars' : `${n} stars or more`}
            </option>
          ))}
        </select>
      </div>
      <div>
        <label htmlFor={`${idPrefix}-type`} className={`block ${legend}`}>
          Room type
        </label>
        <select
          id={`${idPrefix}-type`}
          className={inputClass}
          value={criteria.roomType ?? ''}
          onChange={(e) => onChange({ roomType: (e.target.value || undefined) as Criteria['roomType'] })}
        >
          <option value="">Any</option>
          {Object.entries(ROOM_TYPES).map(([type, label]) => (
            <option key={type} value={type}>
              {label}
            </option>
          ))}
        </select>
      </div>
      <fieldset>
        <legend className={legend}>Amenities</legend>
        {[...AMENITIES].map(([id, label]) => (
          <label key={id} className="flex min-h-11 items-center gap-3 text-sm lg:min-h-9">
            <input
              type="checkbox"
              className="size-5 accent-navy-800"
              checked={chosen.includes(id)}
              onChange={(e) => onChange({ amenityIds: e.target.checked ? [...chosen, id].sort() : chosen.filter((x) => x !== id) })}
            />
            {label}
          </label>
        ))}
      </fieldset>
    </div>
  )
}
