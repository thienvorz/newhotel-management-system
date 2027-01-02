import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useEffect, useRef, useState, type FormEvent } from 'react'
import { describe } from '../api/failure.ts'
import { formatDate, formatDay } from '../lib/dates.ts'
import { GivenStars } from '../reviews/GuestRating.tsx'
import { LongText } from '../reviews/LongText.tsx'
import { refreshReviews } from '../reviews/queries.ts'
import { ReviewBody } from '../reviews/ReviewBody.tsx'
import { StarPicker } from '../reviews/StarPicker.tsx'
import { Button } from '../ui/controls.tsx'
import { Message, type Said } from '../ui/Message.tsx'
import { Modal } from '../ui/Modal.tsx'
import type { Trip } from './queries.ts'
import { deleteReview, myReviewQuery, sendReview, type Draft, type MyReview } from './review.ts'

/** The guest's review of a stay that is over: writing, changing and deleting it. */
export function TripReview({ trip, email }: { trip: Trip; email: string }) {
  const queryClient = useQueryClient()
  const query = myReviewQuery(email, trip.id)
  const { data, error, refetch } = useQuery(query)
  const [editing, setEditing] = useState(false)
  const [asking, setAsking] = useState(false)
  const [said, setSaid] = useState<Said | null>(null)

  async function update(now: MyReview, next: Said) {
    await queryClient.cancelQueries({ queryKey: query.queryKey }) // an older answer would bring back the old review
    queryClient.setQueryData(query.queryKey, now)
    setSaid(next)
    void refreshReviews(queryClient, trip.hotelId)
  }
  const remove = useMutation({
    mutationFn: () => deleteReview(trip.id),
    onSuccess: (now) => update(now, { text: 'Your review has been deleted.' }),
    onError: (failure) => setSaid({ text: describe(failure), problem: true }),
    onSettled: () => setAsking(false),
  })

  const review = data?.review
  const writing = data?.canWrite && (editing || !review)
  return (
    <section aria-labelledby="review" className="mt-6 rounded-2xl bg-white p-6 shadow-sm ring-1 ring-slate-200">
      <h2 id="review" className="mb-3 text-lg font-semibold text-navy-900">
        {writing && !review ? 'How was your stay?' : 'Your review'}
      </h2>
      <Message said={said} />
      {!data ? (
        error ? (
          <>
            <p>We couldn&apos;t load your review. {describe(error)}</p>
            <Button variant="secondary" className="mt-3" onClick={() => void refetch()}>
              Try again
            </Button>
          </>
        ) : (
          <p role="status">Loading…</p>
        )
      ) : writing ? (
        <ReviewForm
          id={trip.id}
          state={data}
          onSaved={(now) => {
            setEditing(false)
            return update(now, { text: review ? 'Your review has been changed.' : 'Thank you! Everyone can now read your review on the hotel’s page.' })
          }}
          onRefused={(now) => {
            // Once it can be written again at all, the form stays as it is and goes on from the new version.
            setEditing(now.canWrite)
            return update(now, { text: whyRefused(now), problem: true })
          }}
          onCancel={review ? () => setEditing(false) : undefined}
        />
      ) : review ? (
        <>
          <p className="text-sm text-slate-600">
            <GivenStars rating={review.rating} /> · {formatDate(review.createdAt)}
            {review.editedAt && ' · Edited'}
          </p>
          <ReviewBody comment={review.comment} reply={review.reply} repliedAt={review.repliedAt} />
          {review.hiddenReason !== null && (
            <p className="mt-4 rounded-xl bg-orange-50 p-4 text-sm wrap-break-word text-orange-950 ring-1 ring-orange-200">
              We have hidden this review, so only you and the hotel can see it. Reason: <bdi>{review.hiddenReason}</bdi>
            </p>
          )}
          <div className="mt-4 flex flex-wrap gap-3">
            {data.canWrite && (
              <Button
                variant="secondary"
                onClick={() => {
                  setSaid(null)
                  setEditing(true)
                }}
              >
                Edit review
              </Button>
            )}
            <Button variant="secondary" aria-haspopup="dialog" onClick={() => setAsking(true)}>
              Delete review
            </Button>
          </div>
          {data.canWrite && <p className="mt-3 text-sm text-slate-600">You can change it until {formatDay(data.writeUntil)}, or until the hotel replies.</p>}
        </>
      ) : (
        <p className="text-slate-700">
          {data.deleted ? 'You deleted your review. A stay can be reviewed only once.' : `This stay could be reviewed until ${formatDay(data.writeUntil)}.`}
        </p>
      )}
      {asking && <DeleteDialog busy={remove.isPending} onConfirm={() => remove.mutate()} onClose={() => setAsking(false)} />}
    </section>
  )
}

function whyRefused({ canWrite, deleted, review }: MyReview): string {
  if (canWrite) return 'This review has been written or changed somewhere else, perhaps in another tab. Save again to replace it with what you have here.'
  if (deleted) return 'This review was deleted, perhaps in another tab. A stay can be reviewed only once.'
  if (review?.hiddenReason) return 'We have hidden this review in the meantime, so it can’t be changed.'
  if (review?.reply) return 'The hotel has replied in the meantime, so your review can’t be changed any more.'
  return 'This stay can no longer be reviewed.'
}

interface FormProps {
  id: number
  state: MyReview
  onSaved: (now: MyReview) => Promise<void>
  onRefused: (now: MyReview) => Promise<void>
  onCancel: (() => void) | undefined
}

function ReviewForm({ id, state, onSaved, onRefused, onCancel }: FormProps) {
  const form = useRef<HTMLFormElement>(null)
  const [rating, setRating] = useState(state.review?.rating ?? null)
  const [comment, setComment] = useState(state.review?.comment ?? '')
  // Of the review the form was filled from. The query may bring a newer one while it is open.
  const [version, setVersion] = useState(state.review?.version ?? null)
  const [checked, setChecked] = useState(false)
  const errors = {
    rating: rating === null ? 'Choose 1 to 5 stars.' : undefined,
    comment: comment.trim() ? undefined : 'Write a few words about your stay.',
  }
  const send = useMutation({
    mutationFn: (draft: Draft) => sendReview(id, draft, version),
    onSuccess: ({ kind, now }) => {
      if (kind === 'saved') return onSaved(now)
      setVersion(now.review?.version ?? null)
      return onRefused(now)
    },
  })

  // The button that opened the form is gone. A new review's form was there from the start, and must not take the focus.
  const opened = useRef(onCancel !== undefined)
  useEffect(() => {
    if (opened.current) form.current?.querySelector<HTMLElement>('input:checked')?.focus()
  }, [])

  function submit(event: FormEvent) {
    event.preventDefault()
    setChecked(true)
    if (rating === null || errors.comment) {
      form.current?.querySelector<HTMLElement>(rating === null ? 'input' : 'textarea')?.focus()
      return
    }
    send.mutate({ rating, comment })
  }

  return (
    <form ref={form} noValidate onSubmit={submit} className="max-w-prose space-y-4">
      <StarPicker value={rating} error={checked ? errors.rating : undefined} onChange={setRating} />
      <LongText id="comment" label="Your review" value={comment} error={checked ? errors.comment : undefined} onChange={setComment} />
      <p className="text-sm text-slate-600">
        Everyone can read it, with your first name and the first letter of your last name. You can write or change it until {formatDay(state.writeUntil)}, and not after the hotel has replied.
      </p>
      <p role="alert" className="text-sm text-red-700 empty:hidden">
        {send.error && `${describe(send.error)} Sending it again does no harm.`}
      </p>
      <div className="flex flex-wrap gap-3">
        <Button type="submit" disabled={send.isPending}>
          {send.isPending ? 'Sending…' : state.review ? 'Save changes' : 'Send review'}
        </Button>
        {onCancel && (
          <Button variant="secondary" disabled={send.isPending} onClick={onCancel}>
            Cancel
          </Button>
        )}
      </div>
    </form>
  )
}

function DeleteDialog({ busy, onConfirm, onClose }: { busy: boolean; onConfirm: () => void; onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null)
  return (
    <Modal ref={dialog} title="Delete your review?" onClose={onClose}>
      <p className="mt-2 text-slate-700">It disappears for everyone, together with the hotel’s reply. You can’t undo this or write another review for this stay.</p>
      <div className="mt-6 flex flex-wrap justify-end gap-3">
        <Button variant="secondary" onClick={() => dialog.current?.close()}>
          Keep it
        </Button>
        <Button disabled={busy} onClick={onConfirm}>
          {busy ? 'Deleting…' : 'Yes, delete it'}
        </Button>
      </div>
    </Modal>
  )
}
