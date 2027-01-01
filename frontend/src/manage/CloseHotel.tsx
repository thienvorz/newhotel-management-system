import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useRef, useState } from 'react'
import { useNavigate } from 'react-router'
import { api, unwrap } from '../api/client.ts'
import { describe, isAnswer } from '../api/failure.ts'
import { count } from '../lib/text.ts'
import { Button, Field } from '../ui/controls.tsx'
import { Modal } from '../ui/Modal.tsx'
import type { Hotel } from './forms.ts'
import { isMissing, ongoingQuery, readHotel, TIMEOUT_MS } from './queries.ts'

export function CloseHotel({ hotel }: { hotel: Hotel }) {
  const [open, setOpen] = useState(false)
  return (
    <section aria-labelledby="close" className="rounded-2xl bg-white p-5 shadow-sm ring-1 ring-slate-200">
      <h2 id="close" className="text-lg font-semibold text-navy-900">
        Close this hotel
      </h2>
      <p className="mt-1 mb-4 text-sm text-slate-700">It disappears from the site for good. Hotels can&apos;t be opened again.</p>
      <Button variant="secondary" aria-haspopup="dialog" onClick={() => setOpen(true)}>
        Close hotel…
      </Button>
      {open && <CloseDialog hotel={hotel} onClose={() => setOpen(false)} />}
    </section>
  )
}

/** Closing twice answers "not found", and so does a hotel whose closing went through without us hearing of it. */
async function closeHotel(id: number) {
  try {
    await unwrap(api.DELETE('/api/v1/hotels/{id}', { params: { path: { id } }, signal: AbortSignal.timeout(TIMEOUT_MS) }))
  } catch (error) {
    if (isMissing(error)) return
    if (isAnswer(error)) throw error
    const gone = await readHotel(id).then(() => false, isMissing)
    if (!gone) throw error
  }
}

const sameName = (typed: string, name: string) => typed.normalize().trim().replace(/\s+/g, ' ').toLowerCase() === name.normalize().trim().replace(/\s+/g, ' ').toLowerCase()

function CloseDialog({ hotel, onClose }: { hotel: Hotel; onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null)
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const [typed, setTyped] = useState('')
  const ongoing = useQuery(ongoingQuery(hotel.id))
  const close = useMutation({
    mutationFn: () => closeHotel(hotel.id),
    onSuccess: async () => {
      queryClient.removeQueries({ queryKey: ['hotels', hotel.id] })
      // Its bookings are the only page left.
      await navigate(`/manage/hotels/${hotel.id}`)
      void queryClient.invalidateQueries({ queryKey: ['manage'] })
    },
  })
  const { inHouse = 0, confirmed = 0, unpaid = 0, sales = 0 } = ongoing.data ?? {}
  const bookings = inHouse + confirmed + unpaid
  const needsName = bookings + sales > 0

  return (
    <Modal ref={dialog} title="Close this hotel for good?" onClose={onClose}>
      <p className="mt-2 wrap-break-word text-slate-700">
        “<bdi>{hotel.name}</bdi>” can no longer be found or booked, nor changed. This can&apos;t be undone.
      </p>
      {ongoing.data ? (
        <div className={`mt-3 rounded-xl p-4 text-sm ring-1 ${needsName ? 'bg-orange-50 text-orange-950 ring-orange-200' : 'bg-slate-50 ring-slate-200'}`}>
          {bookings === 0 ? (
            <p>It has no bookings in the next 12 months.</p>
          ) : (
            <>
              <p className="font-semibold">{count(bookings, 'booking')} will go on as if nothing had happened:</p>
              <ul className="mt-1 list-disc space-y-1 pl-5">
                {inHouse > 0 && <li>{count(inHouse, 'guest')} checked in right now</li>}
                {confirmed > 0 && <li>{confirmed} paid and confirmed, in the next 12 months</li>}
                {unpaid > 0 && <li>{unpaid} being paid, which will still be confirmed</li>}
              </ul>
              <p className="mt-2">They are not cancelled or refunded, and nobody is told. You can still check guests in and out.</p>
            </>
          )}
          {sales > 0 && (
            <p className="mt-2">
              <span className="font-semibold">{count(sales, 'flash sale')} will stop selling at once.</span> Customers in the queue wait in vain, and those whose turn it is get an
              error. Rooms already bought stay bought.
            </p>
          )}
          <p className="mt-2">The hotel leaves your list. Its bookings stay at the address you will see next: save it.</p>
        </div>
      ) : ongoing.error ? (
        <p role="alert" className="mt-3 text-sm text-red-700">
          We couldn&apos;t find out what is going on in this hotel. {describe(ongoing.error)}{' '}
          <button type="button" className="font-medium underline" onClick={() => void ongoing.refetch()}>
            Try again
          </button>
        </p>
      ) : (
        <p role="status" className="mt-3 text-sm text-slate-600">
          Looking for bookings and flash sales…
        </p>
      )}
      {needsName && <Field id="confirm-name" label="Type the hotel's name to go on" autoComplete="off" value={typed} onChange={(e) => setTyped(e.target.value)} className="mt-4" />}
      <p role="alert" className="mt-3 text-sm text-red-700 empty:hidden">
        {close.error && describe(close.error)}
      </p>
      <div className="mt-6 flex flex-wrap justify-end gap-3">
        <Button variant="secondary" onClick={() => dialog.current?.close()}>
          Keep it open
        </Button>
        <Button disabled={!ongoing.data || close.isPending || (needsName && !sameName(typed, hotel.name))} onClick={() => close.mutate()}>
          {close.isPending ? 'Closing…' : 'Close for good'}
        </Button>
      </div>
    </Modal>
  )
}
