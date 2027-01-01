import { RESERVATION_STATUS } from '../lib/labels.ts'
import { wasNeverPaid, type Trip } from './queries.ts'

const COLORS: Partial<Record<Trip['status'], string>> = {
  PAYMENT_PENDING: 'bg-orange-100 text-orange-900',
  CONFIRMED: 'bg-green-100 text-green-900',
  CHECKED_IN: 'bg-green-100 text-green-900',
}

export const StatusBadge = ({ trip }: { trip: Trip }) => (
  <span className={`rounded-full px-3 py-1 text-xs font-semibold whitespace-nowrap ${COLORS[trip.status] ?? 'bg-slate-200 text-slate-800'}`}>
    {wasNeverPaid(trip) ? 'Not paid' : RESERVATION_STATUS[trip.status]}
  </span>
)
