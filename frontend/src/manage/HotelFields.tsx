import { formatTime } from '../lib/dates.ts'
import { AMENITIES } from '../lib/labels.ts'
import { count } from '../lib/text.ts'
import { Field } from '../ui/controls.tsx'
import { SelectField, TextField } from './fields.tsx'
import type { Errors, HotelForm } from './forms.ts'

const STARS = ['0', '1', '2', '3', '4', '5'].map((n) => [n, n === '0' ? 'No class' : count(Number(n), 'star')] as const)

const HALF_HOURS = Array.from({ length: 48 }, (_, i) => `${String(Math.floor(i / 2)).padStart(2, '0')}:${i % 2 ? '30' : '00'}`)
/** The API takes any minute, so the one that is set may not be among the half hours. */
const times = (current: string) =>
  [['', 'Not given'] as const, ...[...new Set(current ? [...HALF_HOURS, current] : HALF_HOURS)].sort().map((time) => [time, formatTime(time)] as const)]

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
      <SelectField id="stars" label="Hotel class" value={form.starRating} options={STARS} onChange={(starRating) => set({ starRating })} />
      <Field id="phone" label="Phone number" type="tel" maxLength={32} value={form.phone} error={errors.phone} hint="Shown to everyone who visits the site." onChange={(e) => set({ phone: e.target.value })} />
      <SelectField id="checkInTime" label="Check-in from" value={form.checkInTime} options={times(form.checkInTime)} onChange={(checkInTime) => set({ checkInTime })} />
      <SelectField id="checkOutTime" label="Check-out until" value={form.checkOutTime} options={times(form.checkOutTime)} onChange={(checkOutTime) => set({ checkOutTime })} />
      <div className="sm:col-span-2">
        <TextField id="description" label="Description" maxLength={5000} value={form.description} onChange={(e) => set({ description: e.target.value })} />
      </div>
      <div className="sm:col-span-2">
        <TextField id="houseRules" label="House rules" maxLength={5000} value={form.houseRules} onChange={(e) => set({ houseRules: e.target.value })} />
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
