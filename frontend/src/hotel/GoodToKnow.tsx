import type { components } from '../api/schema'
import { formatTime } from '../lib/dates.ts'

/** What the manager entered about staying here. Shows nothing that is missing. */
export function GoodToKnow({ hotel }: { hotel: components['schemas']['HotelResponse'] }) {
  const { checkInTime, checkOutTime, phone, houseRules } = hotel
  const facts = [
    ['Check-in', checkInTime && `From ${formatTime(checkInTime)}`],
    ['Check-out', checkOutTime && `Until ${formatTime(checkOutTime)}`],
    ['Phone', phone && <a href={`tel:${phone.replace(/[^+\d]/g, '')}`} className="font-medium text-navy-700 underline">{phone}</a>],
  ] as const
  if (!houseRules && !facts.some(([, value]) => value)) return null
  return (
    <section aria-labelledby="good-to-know" className="mt-8 rounded-2xl bg-white p-5 shadow-sm ring-1 ring-slate-200">
      <h2 id="good-to-know" className="text-xl font-semibold text-navy-900">
        Good to know
      </h2>
      <dl className="mt-3 flex flex-wrap gap-x-10 gap-y-3">
        {facts.map(([term, value]) => value && (
          <div key={term}>
            <dt className="text-sm text-slate-600">{term}</dt>
            <dd>{value}</dd>
          </div>
        ))}
      </dl>
      {houseRules && (
        <>
          <h3 className="mt-4 text-sm text-slate-600">House rules</h3>
          <p className="max-w-prose wrap-break-word whitespace-pre-line">{houseRules}</p>
        </>
      )}
    </section>
  )
}
