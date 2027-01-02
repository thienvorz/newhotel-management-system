import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useRef } from 'react'
import { api, unwrap } from '../api/client.ts'
import { ApiFailure, describe } from '../api/failure.ts'
import { formatMoney } from '../lib/money.ts'
import { refreshPoints } from '../points/queries.ts'
import { Button } from '../ui/controls.tsx'
import { pointsReturned, tripQuery, type Trip } from './queries.ts'

const TIMEOUT_MS = 15_000

/** Cancels only after a second, explicit yes: it can't be undone, and someone else may take the room. */
export function CancelBooking({ trip, email }: { trip: Trip; email: string }) {
  const dialog = useRef<HTMLDialogElement>(null)
  const queryClient = useQueryClient()
  const query = tripQuery(email, trip.id)

  const cancel = useMutation({
    mutationFn: async () => {
      try {
        return await unwrap(
          api.POST('/api/v1/reservations/{id}/cancel', { params: { path: { id: trip.id } }, signal: AbortSignal.timeout(TIMEOUT_MS) }),
        )
      } catch (error) {
        // It may have worked without us hearing of it, or been done in another tab: then the server refuses a second time.
        await queryClient.cancelQueries({ queryKey: query.queryKey })
        const now = await queryClient.fetchQuery({ ...query, retry: false }).catch(() => null)
        if (now?.status === 'CANCELLED') return now
        throw error
      }
    },
    onSuccess: async (cancelled) => {
      dialog.current?.close()
      // A request sent before the cancellation would bring back the old status.
      await queryClient.cancelQueries({ queryKey: query.queryKey })
      queryClient.setQueryData(query.queryKey, cancelled)
      void queryClient.invalidateQueries({ queryKey: ['hotels', trip.hotelId, 'rooms'] })
      void refreshPoints(queryClient, email)
    },
  })

  return (
    <>
      <Button
        variant="secondary"
        aria-haspopup="dialog"
        onClick={() => {
          cancel.reset()
          dialog.current?.showModal()
        }}
      >
        Cancel booking
      </Button>
      <dialog
        ref={dialog}
        aria-labelledby="cancel-title"
        className="m-auto w-[calc(100vw-2rem)] max-w-md rounded-2xl bg-white p-6 shadow-xl"
      >
        <h2 id="cancel-title" className="text-lg font-semibold text-navy-900">
          Cancel this booking?
        </h2>
        <p className="mt-2 text-slate-700">
          {trip.status === 'CONFIRMED'
            ? `${formatMoney(trip.amountDue)} will be refunded in full.`
            : 'It has not been paid yet. If the payment still goes through, it will be refunded in full.'}
          {pointsReturned(trip)}{' '}
          The room will be offered to others, so this can't be undone.
        </p>
        <p role="alert" className="mt-3 text-sm text-red-700 empty:hidden">
          {cancel.error &&
            (cancel.error instanceof ApiFailure && cancel.error.status === 409
              ? 'This booking can no longer be cancelled.'
              : describe(cancel.error))}
        </p>
        <div className="mt-6 flex flex-wrap justify-end gap-3">
          <Button variant="secondary" onClick={() => dialog.current?.close()}>
            Keep booking
          </Button>
          <Button disabled={cancel.isPending} onClick={() => cancel.mutate()}>
            {cancel.isPending ? 'Cancelling…' : 'Yes, cancel it'}
          </Button>
        </div>
      </dialog>
    </>
  )
}
