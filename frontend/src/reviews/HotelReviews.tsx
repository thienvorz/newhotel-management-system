import { useInfiniteQuery, useQuery } from '@tanstack/react-query'
import { describe } from '../api/failure.ts'
import { Button } from '../ui/controls.tsx'
import { ShowMore } from '../ui/ShowMore.tsx'
import { GivenStars } from './GuestRating.tsx'
import { formatDate } from '../lib/dates.ts'
import { ratingQuery, reviewsQuery, type Review } from './queries.ts'
import { RatingBars } from './RatingBars.tsx'
import { ReviewBody } from './ReviewBody.tsx'

/** Everything guests have written about a hotel, for anyone to read. */
export function HotelReviews({ hotelId }: { hotelId: number }) {
  const rating = useQuery(ratingQuery(hotelId))
  const list = useInfiniteQuery(reviewsQuery(hotelId))
  const reviews = list.data?.pages.flatMap(({ content }) => content)

  return (
    <section aria-labelledby="reviews" className="mt-10 scroll-mt-4">
      <h2 id="reviews" className="text-xl font-semibold text-navy-900">
        Guest reviews
      </h2>
      {!reviews ? (
        list.error ? (
          <div className="mt-3">
            <p>We couldn&apos;t load the reviews. {describe(list.error)}</p>
            <Button variant="secondary" className="mt-3" onClick={() => void list.refetch()}>
              Try again
            </Button>
          </div>
        ) : (
          <p role="status" className="mt-3">Loading reviews…</p>
        )
      ) : reviews.length === 0 ? (
        <p className="mt-3 text-slate-600">No reviews yet. Guests can write one after their stay.</p>
      ) : (
        <div className="mt-3 rounded-2xl bg-white p-5 shadow-sm ring-1 ring-slate-200">
          {rating.data && <RatingBars rating={rating.data} />}
          <ShowMore query={list} what="reviews" className="mt-5 divide-y divide-slate-200 border-t border-slate-200">
            {reviews.map((review) => (
              <ReviewItem key={review.id} review={review} />
            ))}
          </ShowMore>
        </div>
      )}
    </section>
  )
}

const ReviewItem = ({ review }: { review: Review }) => (
  <article className="py-5">
    <h3 className="font-semibold text-navy-900">
      <bdi className="wrap-break-word">{review.guest}</bdi>
    </h3>
    <p className="text-sm text-slate-600">
      <GivenStars rating={review.rating} /> · {formatDate(review.createdAt)}
      {review.editedAt && ' · Edited'}
    </p>
    <ReviewBody comment={review.comment} reply={review.reply} repliedAt={review.repliedAt} />
  </article>
)
