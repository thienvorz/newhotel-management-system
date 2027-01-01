import type { ComponentProps } from 'react'
import { inputClass } from '../ui/controls.tsx'

const Label = ({ id, children }: { id: string; children: string }) => (
  <label htmlFor={id} className="mb-1 block text-sm font-medium text-slate-700">
    {children}
  </label>
)

interface SelectProps<T extends string> {
  id: string
  label: string
  value: T
  options: readonly (readonly [T, string])[]
  onChange: (value: T) => void
}

export function SelectField<T extends string>({ id, label, value, options, onChange }: SelectProps<T>) {
  return (
    <div>
      <Label id={id}>{label}</Label>
      <select id={id} className={inputClass} value={value} onChange={(e) => onChange(e.target.value as T)}>
        {options.map(([option, text]) => (
          <option key={option} value={option}>
            {text}
          </option>
        ))}
      </select>
    </div>
  )
}

export function TextField({ id, label, ...props }: ComponentProps<'textarea'> & { id: string; label: string }) {
  return (
    <div>
      <Label id={id}>{label}</Label>
      <textarea id={id} rows={4} className={`${inputClass} py-2`} {...props} />
    </div>
  )
}
