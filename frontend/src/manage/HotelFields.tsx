import { AMENITIES } from '../lib/labels.ts'
import { count } from '../lib/text.ts'
import { Field } from '../ui/controls.tsx'
import { SelectField, TextField } from './fields.tsx'
import type { Errors, HotelForm } from './forms.ts'

const STARS = ['0', '1', '2', '3', '4', '5'].map((n) => [n, n === '0' ? 'No rating' : count(Number(n), 'star')] as const)

interface Props {
  form: HotelForm
  errors: Errors<HotelForm>
  onChange: (form: HotelForm) => void
}

export function HotelFields({ form, errors, onChange }: Props) {
  const set = (patch: Partial<HotelForm>) => onChange({ ...form, ...patch })
  return (
    <div className="grid gap-4 sm:grid-cols-2">
      <Field id="name" label="Hotel name" maxLength={255} value={form.name} error={errors.name} onChange={(e) => set({ name: e.target.value })} className="sm:col-span-2" />
      <Field id="city" label="City" maxLength={128} value={form.city} error={errors.city} hint="Guests find the hotel by this exact name." onChange={(e) => set({ city: e.target.value })} />
      <Field id="address" label="Address" maxLength={512} value={form.address} onChange={(e) => set({ address: e.target.value })} />
      <SelectField id="stars" label="Stars" value={form.starRating} options={STARS} onChange={(starRating) => set({ starRating })} />
      <div className="sm:col-span-2">
        <TextField id="description" label="Description" maxLength={5000} value={form.description} onChange={(e) => set({ description: e.target.value })} />
      </div>
      <fieldset className="sm:col-span-2">
        <legend className="mb-1 text-sm font-medium text-slate-700">Amenities</legend>
        <div className="flex flex-wrap gap-x-5">
          {[...AMENITIES].map(([id, label]) => (
            <label key={id} className="flex min-h-11 items-center gap-2 text-sm">
              <input
                type="checkbox"
                className="size-5 accent-navy-800"
                checked={form.amenityIds.includes(id)}
                onChange={(e) => set({ amenityIds: e.target.checked ? [...form.amenityIds, id] : form.amenityIds.filter((other) => other !== id) })}
              />
              {label}
            </label>
          ))}
        </div>
      </fieldset>
    </div>
  )
}
