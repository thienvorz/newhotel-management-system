import { Link } from 'react-router'
import type { components } from '../api/schema'
import { AMENITIES } from '../lib/labels.ts'
import { formatMoney } from '../lib/money.ts'
import { count } from '../lib/text.ts'
import { GuestRating } from '../reviews/GuestRating.tsx'
import { HotelClass } from '../ui/controls.tsx'
import { HotelImage } from '../ui/HotelImage.tsx'

export function HotelCard({ hotel, stay }: { hotel: components['schemas']['HotelSearchResult']; stay: string }) {
  return (
    <article className="relative flex flex-col overflow-hidden rounded-2xl bg-white shadow-sm ring-1 ring-slate-200 transition-shadow focus-within:ring-2 focus-within:ring-orange-500 hover:shadow-md sm:flex-row">
      <HotelImage id={hotel.id} photo={hotel.coverPhoto} sizes="(min-width: 640px) 300px, 100vw" className="h-40 w-full shrink-0 sm:h-auto sm:min-h-44 sm:w-56" />
      <div className="flex min-w-0 flex-1 flex-col gap-3 p-4 sm:flex-row sm:justify-between">
        <div className="min-w-0">
          <h2 className="text-lg font-semibold wrap-break-word text-navy-900">
            {/* The link covers the whole card, yet screen readers hear only the name. */}
            <Link to={`/hotels/${hotel.id}${stay}`} className="outline-none after:absolute after:inset-0">
              {hotel.name}
            </Link>
          </h2>
          <HotelClass stars={hotel.starRating} />
          <div className="mt-1">
            <GuestRating average={hotel.guestRating} reviews={hotel.reviews} />
          </div>
          <p className="mt-1 text-sm text-slate-600">{[hotel.address, hotel.city].filter(Boolean).join(', ')}</p>
          <ul aria-label="Amenities" className="mt-3 flex flex-wrap gap-1.5">
            {hotel.amenityIds.map((id) => AMENITIES.has(id) && (
              <li key={id} className="rounded-md bg-navy-50 px-2 py-0.5 text-xs text-navy-800">
                {AMENITIES.get(id)}
              </li>
            ))}
          </ul>
        </div>
        <div className="shrink-0 sm:self-end sm:text-right">
          <p className="text-sm text-slate-600">From</p>
          <p className="text-xl font-bold text-navy-900">{formatMoney(hotel.fromPrice)}</p>
          <p className="text-sm text-slate-600">per night</p>
          <p className="mt-1 text-sm font-medium text-orange-800">{count(hotel.availableRooms, 'room')} available</p>
        </div>
      </div>
    </article>
  )
}
