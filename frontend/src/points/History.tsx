import type { ReactNode } from 'react'
import { formatDate } from '../lib/dates.ts'
import type { Entry } from './queries.ts'

const TYPES: Record<Entry['type'], string> = {
  EARNED: 'Earned with a stay',
  SPENT: 'Used for a booking',
  RETURNED: 'Returned, the booking was cancelled',
  ADJUSTED: 'Changed by our team',
}

const signed = new Intl.NumberFormat('en-US', { signDisplay: 'always' })

/** One change of the balance. "booking" turns the booking's number into a link, for those who can open it. */
export const HistoryEntry = ({ entry, booking, children }: { entry: Entry; booking?: (id: number) => ReactNode; children?: ReactNode }) => (
  <div className="flex items-start justify-between gap-4 py-4">
    <div className="min-w-0">
      <p className="font-medium text-navy-900">{TYPES[entry.type]}</p>
      {entry.reason && <p className="text-sm wrap-anywhere whitespace-pre-line text-slate-700">{entry.reason}</p>}
      <p className="text-sm text-slate-600">
        {formatDate(entry.createdAt)}
        {entry.reservationId !== null && <> · {booking ? booking(entry.reservationId) : `Booking #${entry.reservationId}`}</>}
      </p>
      {children}
    </div>
    <p className={`font-semibold whitespace-nowrap tabular-nums ${entry.points > 0 ? 'text-green-800' : 'text-slate-900'}`}>
      {signed.format(entry.points).replace('-', '−')}
    </p>
  </div>
)
