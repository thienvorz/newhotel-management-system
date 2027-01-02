import type { Ref } from 'react'
import { inputClass } from '../ui/controls.tsx'
import { MAX_TEXT } from './queries.ts'

interface Props {
  id: string
  label: string
  value: string
  error?: string | undefined
  maxLength?: number
  ref?: Ref<HTMLTextAreaElement>
  onChange: (value: string) => void
}

/** A text box that says how much room is left. */
export function LongText({ id, label, value, error, maxLength = MAX_TEXT, ref, onChange }: Props) {
  return (
    <div>
      <label htmlFor={id} className="mb-1 block text-sm font-medium text-slate-700">
        {label}
      </label>
      <textarea
        ref={ref}
        id={id}
        rows={5}
        dir="auto"
        required
        maxLength={maxLength}
        value={value}
        aria-invalid={error ? true : undefined}
        aria-describedby={error ? `${id}-error ${id}-room` : `${id}-room`}
        onChange={(e) => onChange(e.target.value)}
        className={`${inputClass} py-2`}
      />
      <p id={`${id}-room`} className="mt-1 text-sm text-slate-600">
        {value.length.toLocaleString('en-US')} of {maxLength.toLocaleString('en-US')} characters
      </p>
      {error && (
        <p id={`${id}-error`} className="mt-1 text-sm text-red-700">
          {error}
        </p>
      )}
    </div>
  )
}
