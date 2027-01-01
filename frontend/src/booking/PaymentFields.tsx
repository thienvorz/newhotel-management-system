import { GATEWAYS } from '../lib/labels.ts'
import { count } from '../lib/text.ts'
import { inputClass } from '../ui/controls.tsx'
import type { Gateway } from './intents.ts'

interface Props {
  capacity: number
  guests: number
  gateway: Gateway
  disabled: boolean
  onGuests: (guests: number) => void
  onGateway: (gateway: Gateway) => void
}

/** How many come, and how they pay. */
export const PaymentFields = ({ capacity, guests, gateway, disabled, onGuests, onGateway }: Props) => (
  <>
    <div>
      <label htmlFor="guests" className="mb-1 block text-sm font-medium text-slate-700">
        Guests
      </label>
      <select id="guests" className={`${inputClass} max-w-48`} value={guests} disabled={disabled} onChange={(e) => onGuests(Number(e.target.value))}>
        {Array.from({ length: capacity }, (_, i) => (
          <option key={i} value={i + 1}>
            {count(i + 1, 'guest')}
          </option>
        ))}
      </select>
    </div>

    <fieldset disabled={disabled}>
      <legend className="mb-1 text-sm font-medium text-slate-700">Pay with</legend>
      <div className="grid gap-2 sm:grid-cols-3">
        {(Object.keys(GATEWAYS) as Gateway[]).map((value) => (
          <label
            key={value}
            className="flex min-h-11 cursor-pointer items-center gap-3 rounded-xl px-4 text-sm font-medium ring-1 ring-slate-300 ring-inset has-checked:bg-navy-50 has-checked:ring-2 has-checked:ring-navy-700"
          >
            <input type="radio" name="gateway" value={value} checked={gateway === value} onChange={() => onGateway(value)} className="size-4 accent-navy-700" />
            {GATEWAYS[value]}
          </label>
        ))}
      </div>
    </fieldset>
  </>
)
