import type { components } from '../api/schema'
import { RESERVATION_STATUS } from '../lib/labels.ts'

type Status = components['schemas']['ReservationResponse']['status']

const COLORS: Partial<Record<Status, string>> = {
  PAYMENT_PENDING: 'bg-orange-100 text-orange-900',
  CONFIRMED: 'bg-green-100 text-green-900',
  CHECKED_IN: 'bg-green-100 text-green-900',
}

export const StatusPill = ({ status, label = RESERVATION_STATUS[status] }: { status: Status; label?: string }) => (
  <span className={`rounded-full px-3 py-1 text-xs font-semibold whitespace-nowrap ${COLORS[status] ?? 'bg-slate-200 text-slate-800'}`}>{label}</span>
)
