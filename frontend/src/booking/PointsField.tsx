import type { UseQueryResult } from '@tanstack/react-query'
import { formatMoney, pointsValue } from '../lib/money.ts'
import { count } from '../lib/text.ts'
import type { Points } from '../points/queries.ts'
import { Button, Field } from '../ui/controls.tsx'

interface Props {
  query: UseQueryResult<Points>
  /** How many can be used for this stay. */
  most: number
  value: string
  wrong: boolean
  disabled: boolean
  onChange: (value: string) => void
}

const worth = (points: number) => `${count(points, 'point')} (${formatMoney(pointsValue(points))})`

/** How many points to pay with. A stay can be booked without them, so nothing here ever stands in the way of that. */
export function PointsField({ query: { data, error }, most, value, wrong, disabled, onChange }: Props) {
  if (!data) {
    return (
      <p className="text-sm text-slate-600" role="status">
        {error ? "We couldn't load your points. You can still book without them." : 'Loading your points…'}
      </p>
    )
  }
  if (most === 0) return <p className="text-sm text-slate-600">You have no points to use for this stay. You earn some with every stay, after check-out.</p>
  return (
    <div className="flex items-start gap-3">
      <Field
        id="points"
        label="Points to use (optional)"
        className="max-w-md flex-1"
        inputMode="numeric"
        autoComplete="off"
        maxLength={16}
        value={value}
        disabled={disabled}
        onChange={(e) => onChange(e.target.value)}
        error={wrong ? `Enter a whole number, at most ${most.toLocaleString('en-US')}.` : undefined}
        hint={`You have ${worth(data.balance)}. ${most < data.balance ? `For this stay, up to ${worth(most)}: points can pay for ${data.maxPercent}% of the price.` : 'You can use them all for this stay.'}`}
      />
      <Button variant="secondary" className="mt-6" disabled={disabled} onClick={() => onChange(String(most))}>
        Use {most.toLocaleString('en-US')}
      </Button>
    </div>
  )
}
