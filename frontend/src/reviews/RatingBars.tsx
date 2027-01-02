import { count } from '../lib/text.ts'
import type { Rating } from './queries.ts'

/** The average and how many gave each rating. */
export function RatingBars({ rating }: { rating: Rating }) {
  if (rating.average === null) return null
  return (
    <div className="flex flex-wrap items-center gap-x-10 gap-y-4">
      <p className="text-center">
        <span className="sr-only">Guest rating </span>
        <span className="block text-4xl font-bold text-navy-900">{rating.average.toFixed(1)}</span>
        <span className="block text-sm text-slate-600">out of 5</span>
        <span className="mt-1 block text-sm font-medium">{count(rating.reviews, 'review')}</span>
      </p>
      <ul aria-label="Reviews by rating" className="min-w-56 flex-1 basis-56 space-y-1 text-sm sm:max-w-md">
        {rating.counts.map(({ rating: stars, reviews }) => (
          <li key={stars} className="flex items-center gap-3">
            <span className="w-14 shrink-0">{count(stars, 'star')}</span>
            <span className="sr-only">: </span>
            <span aria-hidden="true" className="h-2.5 flex-1 overflow-hidden rounded-full bg-slate-200">
              <span className="block h-full rounded-full bg-navy-700" style={{ width: `${(100 * reviews) / rating.reviews}%` }} />
            </span>
            <span className="w-10 shrink-0 text-right tabular-nums">{reviews.toLocaleString('en-US')}</span>
          </li>
        ))}
      </ul>
    </div>
  )
}
