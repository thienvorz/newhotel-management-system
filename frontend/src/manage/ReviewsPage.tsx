import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useRef, useState, type FormEvent } from 'react'
import { ApiFailure, describe } from '../api/failure.ts'
import { formatDate, formatDay } from '../lib/dates.ts'
import { GivenStars } from '../reviews/GuestRating.tsx'
import { LongText } from '../reviews/LongText.tsx'
import { refreshReviews } from '../reviews/queries.ts'
import { RatingBars } from '../reviews/RatingBars.tsx'
import { ReviewBody } from '../reviews/ReviewBody.tsx'
import { useUser } from '../session/useUser.ts'
import { Button, Notice } from '../ui/controls.tsx'
import { Message, type Said } from '../ui/Message.tsx'
import { Modal } from '../ui/Modal.tsx'
import { ShowMore } from '../ui/ShowMore.tsx'
import { HotelFrame } from './HotelFrame.tsx'
import { hideReview, ratingQuery, reviewsQuery, sendReply, showReview, type HotelReview } from './reviews.ts'

const MAX_REASON = 500

export const Component = () => <HotelFrame tab="Reviews">{(id) => <Reviews hotelId={id} />}</HotelFrame>

function Reviews({ hotelId }: { hotelId: number }) {
  const queryClient = useQueryClient()
  const isAdmin = useUser()?.role === 'ADMIN'
  const rating = useQuery(ratingQuery(hotelId))
  const list = useInfiniteQuery(reviewsQuery(hotelId))
  const [open, setOpen] = useState<{ dialog: 'reply' | 'hide'; review: HotelReview } | null>(null)
  const [said, setSaid] = useState<Said | null>(null)
  const reviews = list.data?.pages.flatMap(({ content }) => content)

  const refresh = () => Promise.all([queryClient.invalidateQueries({ queryKey: ['manage', hotelId] }), refreshReviews(queryClient, hotelId)])
  const done = (next: Said) => {
    setOpen(null)
    setSaid(next)
    void refresh()
  }
  const show = useMutation({
    mutationFn: (review: HotelReview) => showReview(review.id),
    onSuccess: () => done({ text: 'Guests can see the review again, and it counts towards the rating.' }),
    onError: (error) => done(failed(error)),
  })

  if (!reviews) {
    return list.error ? (
      <Notice title="We couldn't load the reviews" action={<Button onClick={() => void list.refetch()}>Try again</Button>}>
        {describe(list.error)}
      </Notice>
    ) : (
      <p role="status">Loading…</p>
    )
  }
  return (
    <>
      <Message said={said} />
      {reviews.length === 0 ? (
        <Notice title="No reviews yet">Guests can write one for 90 days after they have checked out.</Notice>
      ) : (
        <div className="rounded-2xl bg-white p-5 shadow-sm ring-1 ring-slate-200">
          {rating.data && <RatingBars rating={rating.data} />}
          <ShowMore query={list} what="reviews" className="mt-5 divide-y divide-slate-200 border-t border-slate-200">
            {reviews.map((review) => (
              <ReviewRow
                key={review.id}
                review={review}
                isAdmin={isAdmin}
                busy={show.isPending}
                onReply={() => setOpen({ dialog: 'reply', review })}
                onHide={() => setOpen({ dialog: 'hide', review })}
                onShow={() => show.mutate(review)}
              />
            ))}
          </ShowMore>
        </div>
      )}
      {open?.dialog === 'reply' && <ReplyDialog hotelId={hotelId} review={open.review} onDone={done} onClose={() => setOpen(null)} />}
      {open?.dialog === 'hide' && <HideDialog review={open.review} onDone={done} onClose={() => setOpen(null)} />}
    </>
  )
}

const DELETED = 'The guest has deleted this review in the meantime.'
const failed = (error: unknown): Said => ({ text: error instanceof ApiFailure && error.status === 404 ? DELETED : describe(error), problem: true })

interface RowProps {
  review: HotelReview
  isAdmin: boolean
  busy: boolean
  onReply: () => void
  onHide: () => void
  onShow: () => void
}

function ReviewRow({ review, isAdmin, busy, onReply, onHide, onShow }: RowProps) {
  const hidden = review.hiddenReason !== null
  const about = `the review by ${review.guestName}, booking ${review.reservationId}`
  return (
    <article className="py-5">
      <h2 className="font-semibold text-navy-900">
        <bdi className="wrap-break-word">{review.guestName}</bdi>
        {hidden && <span className="ml-3 rounded-full bg-slate-200 px-3 py-1 text-xs font-semibold text-slate-800">Hidden</span>}
      </h2>
      <p className="text-sm text-slate-600">
        <GivenStars rating={review.rating} /> · {formatDate(review.createdAt)}
        {review.editedAt && ' · Edited'}
      </p>
      <p className="text-sm text-slate-600">
        Booking #{review.reservationId}: {formatDay(review.checkIn)} – {formatDay(review.checkOut)}
      </p>
      <ReviewBody comment={review.comment} reply={review.reply} repliedAt={review.repliedAt} />
      {hidden && (
        <p className="mt-3 rounded-xl bg-orange-50 p-4 text-sm wrap-break-word text-orange-950 ring-1 ring-orange-200">
          Hidden from guests by an administrator and not part of the rating. Reason: <bdi>{review.hiddenReason}</bdi>
        </p>
      )}
      <div className="mt-3 flex flex-wrap gap-3 empty:hidden">
        {!hidden && (
          <Button variant="secondary" aria-haspopup="dialog" aria-label={`${review.reply === null ? 'Reply' : 'Edit reply'} to ${about}`} onClick={onReply}>
            {review.reply === null ? 'Reply' : 'Edit reply'}
          </Button>
        )}
        {isAdmin && !hidden && (
          <Button variant="secondary" aria-haspopup="dialog" aria-label={`Hide ${about}`} onClick={onHide}>
            Hide
          </Button>
        )}
        {isAdmin && hidden && (
          <Button variant="secondary" disabled={busy} aria-label={`Show again: ${about}`} onClick={onShow}>
            Show again
          </Button>
        )}
      </div>
    </article>
  )
}

interface DialogProps {
  review: HotelReview
  onDone: (said: Said) => void
  onClose: () => void
}

function ReplyDialog({ hotelId, review: opened, onDone, onClose }: DialogProps & { hotelId: number }) {
  const dialog = useRef<HTMLDialogElement>(null)
  const [review, setReview] = useState(opened)
  const [text, setText] = useState(opened.reply ?? '')
  const [checked, setChecked] = useState(false)
  const [changed, setChanged] = useState(false)
  const send = useMutation({
    mutationFn: () => sendReply(hotelId, review, text),
    onSuccess: (result) => {
      if (result.kind === 'saved') return onDone({ text: 'Your reply has been saved. Guests can see it on the hotel’s page.' })
      if (!result.now) return onDone({ text: DELETED, problem: true })
      if (result.now.hiddenReason !== null) return onDone({ text: 'This review has been hidden by an administrator, so it can’t be answered.', problem: true })
      // Shows what there is now, and keeps what was typed.
      setReview(result.now)
      setChanged(true)
    },
  })
  const error = checked && !text.trim() ? 'Write a reply.' : undefined

  function submit(event: FormEvent) {
    event.preventDefault()
    setChecked(true)
    if (text.trim()) send.mutate()
  }
  return (
    <Modal ref={dialog} title={opened.reply === null ? 'Reply to this review' : 'Edit your reply'} onClose={onClose}>
      <p role="alert" className="mt-3 rounded-xl bg-orange-50 p-4 text-sm text-orange-950 ring-1 ring-orange-200 empty:hidden">
        {changed && 'The review or its reply has changed since you opened it. This is how it looks now. Please read it, then save again if your reply still fits.'}
      </p>
      <div className="mt-3 rounded-xl bg-slate-50 p-3 text-sm ring-1 ring-slate-200" role="group" aria-label="The review">
        <GivenStars rating={review.rating} />
        <ReviewBody comment={review.comment} reply={changed ? review.reply : null} repliedAt={review.repliedAt} />
      </div>
      <form noValidate onSubmit={submit} className="mt-4">
        <LongText id="reply" label="Your reply" value={text} error={error} onChange={setText} />
        <p className="mt-1 text-sm text-slate-600">Everyone can read it. The guest can no longer change the review after that.</p>
        <p role="alert" className="mt-3 text-sm text-red-700 empty:hidden">
          {send.error && describe(send.error)}
        </p>
        <div className="mt-6 flex flex-wrap justify-end gap-3">
          <Button variant="secondary" onClick={() => dialog.current?.close()}>
            Cancel
          </Button>
          <Button type="submit" disabled={send.isPending}>
            {send.isPending ? 'Saving…' : 'Save reply'}
          </Button>
        </div>
      </form>
    </Modal>
  )
}

function HideDialog({ review, onDone, onClose }: DialogProps) {
  const dialog = useRef<HTMLDialogElement>(null)
  const [reason, setReason] = useState('')
  const [checked, setChecked] = useState(false)
  const hide = useMutation({
    mutationFn: () => hideReview(review.id, reason),
    onSuccess: () => onDone({ text: 'The review is hidden from guests and no longer counts towards the rating.' }),
    onError: (error) => error instanceof ApiFailure && error.status === 404 && onDone(failed(error)),
  })

  function submit(event: FormEvent) {
    event.preventDefault()
    setChecked(true)
    if (reason.trim()) hide.mutate()
  }
  return (
    <Modal ref={dialog} title="Hide this review?" onClose={onClose}>
      <p className="mt-2 text-slate-700">
        Guests no longer see the review by <bdi>{review.guestName}</bdi> or the reply to it, and it no longer counts. You can show it again at any time.
      </p>
      <form noValidate onSubmit={submit} className="mt-4">
        <LongText id="reason" label="Reason" maxLength={MAX_REASON} value={reason} error={checked && !reason.trim() ? 'Give a reason.' : undefined} onChange={setReason} />
        <p className="mt-1 text-sm text-slate-600">The guest and the hotel can read it.</p>
        <p role="alert" className="mt-3 text-sm text-red-700 empty:hidden">
          {hide.error && describe(hide.error)}
        </p>
        <div className="mt-6 flex flex-wrap justify-end gap-3">
          <Button variant="secondary" onClick={() => dialog.current?.close()}>
            Cancel
          </Button>
          <Button type="submit" disabled={hide.isPending}>
            {hide.isPending ? 'Hiding…' : 'Hide review'}
          </Button>
        </div>
      </form>
    </Modal>
  )
}
