import { useQuery } from '@tanstack/react-query'
import { Link, useParams, useSearchParams } from 'react-router'
import { ApiFailure, describe } from '../api/failure.ts'
import type { components } from '../api/schema'
import { nightsBetween } from '../lib/dates.ts'
import { AMENITIES, ROOM_TYPES } from '../lib/labels.ts'
import { formatMoney, stayTotal } from '../lib/money.ts'
import { count } from '../lib/text.ts'
import { HotelReviews } from '../reviews/HotelReviews.tsx'
import { GuestRating } from '../reviews/GuestRating.tsx'
import { ratingQuery } from '../reviews/queries.ts'
import { parseCriteria, toParams } from '../search/criteria.ts'
import { useUser } from '../session/useUser.ts'
import { Button, buttonClass, HotelClass, Notice } from '../ui/controls.tsx'
import { StayPicker, type Stay } from '../ui/StayPicker.tsx'
import { Gallery } from './Gallery.tsx'
import { GoodToKnow } from './GoodToKnow.tsx'
import { hotelQuery, roomsQuery } from './queries.ts'

export function Component() {
  const { id } = useParams()
  // The key starts afresh for another hotel, instead of showing the last one's rooms while loading.
  return /^\d{1,15}$/.test(id ?? '') ? <HotelPage key={id} id={Number(id)} /> : <Missing />
}

const Missing = () => (
  <Notice wholePage title="Hotel not found" action={<Link to="/hotels" className={buttonClass()}>Find another hotel</Link>}>
    This hotel does not exist or is no longer open.
  </Notice>
)

function HotelPage({ id }: { id: number }) {
  const [params, setParams] = useSearchParams()
  const { checkIn, checkOut, guests } = parseCriteria(params)
  const stay = checkIn && checkOut ? { checkIn, checkOut } : null
  const hotel = useQuery(hotelQuery(id))
  const rooms = useQuery(roomsQuery(id, stay))
  const rating = useQuery(ratingQuery(id))

  if (hotel.error && !hotel.data) {
    if (hotel.error instanceof ApiFailure && hotel.error.status === 404) return <Missing />
    return (
      <Notice wholePage title="We couldn't load this hotel" action={<Button onClick={() => void hotel.refetch()}>Try again</Button>}>
        {describe(hotel.error)}
      </Notice>
    )
  }
  if (!hotel.data) {
    return (
      <div role="status" className="h-80 animate-pulse rounded-3xl bg-slate-200">
        <span className="sr-only">Loading…</span>
      </div>
    )
  }

  const { name, city, address, description, starRating, photos, amenityIds } = hotel.data
  const setStay = (next: Stay | null) =>
    setParams(toParams({ ...next, guests, sort: 'starRating,desc', page: 0 }), { replace: true, preventScrollReset: true })

  return (
    <>
      <title>{`${name} – StayNow`}</title>
      <Gallery id={id} name={name} photos={photos} />
      <div className="mt-6">
        <h1 className="text-2xl font-bold wrap-break-word text-navy-900 sm:text-3xl">{name}</h1>
        <HotelClass stars={starRating} />
        {rating.data && (
          <div className="mt-1 flex flex-wrap items-center gap-x-3">
            <GuestRating {...rating.data} />
            {rating.data.reviews > 0 && <a href="#reviews" className="text-sm font-medium text-navy-700 underline">Read them</a>}
          </div>
        )}
        <p className="mt-1 text-slate-600">{[address, city].filter(Boolean).join(', ')}</p>
        {description && <p className="mt-4 max-w-prose whitespace-pre-line">{description}</p>}
        <ul aria-label="Amenities" className="mt-4 flex flex-wrap gap-2">
          {amenityIds.map((amenity) => AMENITIES.has(amenity) && (
            <li key={amenity} className="rounded-lg bg-navy-50 px-3 py-1 text-sm text-navy-800">
              {AMENITIES.get(amenity)}
            </li>
          ))}
        </ul>
      </div>
      <GoodToKnow hotel={hotel.data} />

      <section className="mt-8">
        <h2 className="text-xl font-semibold text-navy-900">{stay ? 'Available rooms' : 'Rooms'}</h2>
        <div className="mt-3 max-w-md">
          <StayPicker value={stay} onChange={setStay} />
        </div>
        {!stay && <p className="mt-2 text-sm text-slate-600">Choose dates to see which rooms are free and the total price.</p>}
        <div className="mt-4">
          {rooms.error && !rooms.data ? (
            <Notice title="We couldn't load the rooms" action={<Button onClick={() => void rooms.refetch()}>Try again</Button>}>
              {describe(rooms.error)}
            </Notice>
          ) : !rooms.data ? (
            <p role="status">Loading rooms…</p>
          ) : rooms.data.length === 0 ? (
            <Notice title={stay ? 'No rooms left on these dates' : 'This hotel has no rooms on sale'}>{stay && 'Try other dates.'}</Notice>
          ) : (
            <ul aria-busy={rooms.isPlaceholderData} className={`grid gap-4 md:grid-cols-2 ${rooms.isPlaceholderData ? 'opacity-50' : ''}`}>
              {rooms.data.map((room) => (
                <li key={room.id}>
                  <RoomCard hotelId={id} room={room} stay={stay} guests={guests} />
                </li>
              ))}
            </ul>
          )}
        </div>
      </section>
      <HotelReviews hotelId={id} />
    </>
  )
}

interface RoomCardProps {
  hotelId: number
  room: components['schemas']['RoomResponse']
  stay: Stay | null
  guests: number | undefined
}

function RoomCard({ hotelId, room, stay, guests }: RoomCardProps) {
  const user = useUser()
  const nights = stay && nightsBetween(stay.checkIn, stay.checkOut)
  const tooSmall = guests !== undefined && guests > room.capacity
  const name = `${ROOM_TYPES[room.roomType]} · Room ${room.roomNumber}`
  const canBook = stay && !tooSmall && (!user || user.role === 'CUSTOMER') // visitors are asked to sign in
  return (
    <article className="flex h-full justify-between gap-4 rounded-2xl bg-white p-4 shadow-sm ring-1 ring-slate-200">
      <div className="min-w-0">
        <h3 className="font-semibold text-navy-900">{name}</h3>
        <p className={`text-sm ${tooSmall ? 'font-medium text-red-700' : 'text-slate-600'}`}>
          Sleeps {room.capacity}{tooSmall && `, too small for ${count(guests, 'guest')}`}
        </p>
        {room.features && <p className="mt-2 text-sm wrap-break-word">{room.features}</p>}
      </div>
      <div className="shrink-0 text-right">
        <p className="text-lg font-bold text-navy-900">{formatMoney(room.price)}</p>
        <p className="text-sm text-slate-600">per night</p>
        {nights && (
          <p className="mt-1 text-sm font-medium">
            {count(nights, 'night')}: {formatMoney(stayTotal(room.price, nights))}
          </p>
        )}
        {canBook && (
          <Link
            to={`/hotels/${hotelId}/rooms/${room.id}/book?${toParams({ ...stay, guests, sort: 'starRating,desc', page: 0 })}`}
            aria-label={`Book ${name}`}
            className={`${buttonClass()} mt-3`}
          >
            Book
          </Link>
        )}
      </div>
    </article>
  )
}
