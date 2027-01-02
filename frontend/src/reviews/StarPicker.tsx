import { useState } from 'react'
import { count } from '../lib/text.ts'

const MEANING = ['Terrible', 'Poor', 'Okay', 'Good', 'Excellent']

interface Props {
  /** Null until one is chosen: a default would be sent by people who only meant to write. */
  value: number | null
  error?: string | undefined
  onChange: (rating: number) => void
}

/**
 * Five radio buttons that look like stars. The browser does the rest: one stop for Tab, arrow keys
 * to choose, and screen readers say "4 stars, Good, 4 of 5".
 */
export function StarPicker({ value, error, onChange }: Props) {
  const [pointed, setPointed] = useState<number | null>(null)
  const lit = pointed ?? value ?? 0
  return (
    <fieldset aria-describedby={error ? 'rating-note' : undefined}>
      <legend className="text-sm font-medium text-slate-700">Your rating</legend>
      <div className="flex flex-wrap items-center gap-x-3">
        <div className="flex" onPointerLeave={() => setPointed(null)}>
          {MEANING.map((meaning, i) => {
            const rating = i + 1
            return (
              <label
                key={rating}
                onPointerEnter={(e) => e.pointerType === 'mouse' && setPointed(rating)}
                className="relative flex size-11 cursor-pointer items-center justify-center rounded-lg has-focus-visible:outline-2 has-focus-visible:outline-orange-500"
              >
                <input
                  type="radio"
                  name="rating"
                  value={rating}
                  required
                  checked={value === rating}
                  onChange={() => onChange(rating)}
                  className="absolute inset-0 size-full cursor-pointer opacity-0"
                />
                <span aria-hidden="true" className={`text-3xl leading-none ${rating <= lit ? 'text-navy-700' : 'text-slate-300'}`}>
                  ★
                </span>
                <span className="sr-only">
                  {count(rating, 'star')}, {meaning}
                </span>
              </label>
            )
          })}
        </div>
        <span aria-hidden="true" className="text-sm font-medium text-navy-900">
          {MEANING[lit - 1]}
        </span>
      </div>
      {error && (
        <p id="rating-note" className="mt-1 text-sm text-red-700">
          {error}
        </p>
      )}
    </fieldset>
  )
}
