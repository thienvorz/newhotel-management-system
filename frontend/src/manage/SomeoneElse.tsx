import { Button } from '../ui/controls.tsx'
import { changedFields, type Form } from './edits.ts'

interface Props<T> {
  /** What both versions started from. */
  base: T
  mine: T
  theirs: T
  labels: Record<keyof T, string>
  show: <K extends keyof T>(field: K, value: T[K]) => string
  busy: boolean
  onKeepBoth: () => void
  onTakeTheirs: () => void
}

/** Someone else saved while this form was open. Nothing is overwritten before the manager has seen what. */
export function SomeoneElse<T extends Form<T>>({ base, mine, theirs, labels, show, busy, onKeepBoth, onTakeTheirs }: Props<T>) {
  const myFields = changedFields(base, mine)
  return (
    <div role="alert" className="mt-4 rounded-xl bg-orange-50 p-4 text-sm ring-1 ring-orange-200">
      <p className="font-semibold text-orange-950">Someone else changed this while you were editing. Nothing of yours has been saved yet.</p>
      <ul className="mt-2 space-y-2">
        {changedFields(base, theirs).map((field) => (
          <li key={String(field)} className="wrap-break-word">
            <span className="font-medium">{labels[field]}:</span> was “{show(field, base[field])}”, is now “{show(field, theirs[field])}”
            {myFields.includes(field) && <>. You entered “{show(field, mine[field])}”, which would replace it</>}
          </li>
        ))}
      </ul>
      <div className="mt-4 flex flex-wrap gap-3">
        <Button disabled={busy} onClick={onKeepBoth}>
          Save my changes on top
        </Button>
        <Button variant="secondary" disabled={busy} onClick={onTakeTheirs}>
          Drop my changes
        </Button>
      </div>
    </div>
  )
}
