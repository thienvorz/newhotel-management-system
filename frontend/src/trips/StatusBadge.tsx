import { StatusPill } from '../ui/StatusPill.tsx'
import { wasNeverPaid, type Trip } from './queries.ts'

export const StatusBadge = ({ trip }: { trip: Trip }) => (wasNeverPaid(trip) ? <StatusPill status={trip.status} label="Not paid" /> : <StatusPill status={trip.status} />)
