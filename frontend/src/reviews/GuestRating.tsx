import { count } from '../lib/text.ts'

/** What guests think, as a number: stars next to a hotel's name are its class. */
export function GuestRating({ average, reviews }: { average: number | null; reviews: number }) {
  if (average === null) return <p className="text-sm text-slate-600">No reviews yet</p>
  return (
    <p className="text-sm text-slate-700">
      <span className="sr-only">Guest rating </span>
      <span className="mr-2 inline-block rounded-md bg-navy-800 px-2 py-0.5 font-bold text-white">{average.toFixed(1)}</span>
      <span className="sr-only">out of 5, </span>
      {count(reviews, 'review')}
    </p>
  )
}

/** What one guest gave. */
export const GivenStars = ({ rating }: { rating: number }) => (
  <span role="img" aria-label={`Rated ${rating} out of 5`} className="tracking-tight text-navy-700">
    {'★'.repeat(rating)}
    <span className="text-slate-300">{'★'.repeat(5 - rating)}</span>
  </span>
)
