import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useRef, useState } from 'react'
import { api, unwrap } from '../api/client.ts'
import { describe, isAnswer } from '../api/failure.ts'
import { count } from '../lib/text.ts'
import { Button } from '../ui/controls.tsx'
import { Modal } from '../ui/Modal.tsx'
import type { Hotel } from './forms.ts'
import { hotelQuery, ongoingQuery, readHotel, refreshHotel, TIMEOUT_MS } from './queries.ts'

export function ReopenHotel({ hotel, onReopened }: { hotel: Hotel; onReopened: () => void }) {
  const [open, setOpen] = useState(false)
  return (
    <>
      <Button variant="secondary" aria-haspopup="dialog" onClick={() => setOpen(true)}>
        Open hotel again…
      </Button>
      {open && <ReopenDialog hotel={hotel} onReopened={onReopened} onClose={() => setOpen(false)} />}
    </>
  )
}

async function reopen(id: number): Promise<Hotel> {
  try {
    return await unwrap(api.POST('/api/v1/manager/hotels/{hotelId}/reopen', { params: { path: { hotelId: id } }, signal: AbortSignal.timeout(TIMEOUT_MS) }))
  } catch (error) {
    if (isAnswer(error)) throw error
    const now = await readHotel(id)
    if (!now.active) throw error
    return now
  }
}

function ReopenDialog({ hotel, onReopened, onClose }: { hotel: Hotel; onReopened: () => void; onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null)
  const queryClient = useQueryClient()
  const ongoing = useQuery(ongoingQuery(hotel.id))
  const save = useMutation({
    mutationFn: () => reopen(hotel.id),
    onSuccess: (now) => {
      queryClient.setQueryData(hotelQuery(hotel.id).queryKey, now)
      void refreshHotel(queryClient, hotel.id)
      onReopened()
    },
  })
  const sales = ongoing.data?.sales ?? 0

  return (
    <Modal ref={dialog} title="Open this hotel again?" onClose={onClose}>
      <p className="mt-2 wrap-break-word text-slate-700">
        Guests can find and book “<bdi>{hotel.name}</bdi>” right away, with the rooms and prices it had. Check those afterwards: they can&apos;t be changed while it is closed.
      </p>
      {sales > 0 && (
        <p className="mt-3 rounded-xl bg-orange-50 p-4 text-sm text-orange-950 ring-1 ring-orange-200">
          <span className="font-semibold">{count(sales, 'flash sale')} that {sales === 1 ? 'is' : 'are'} not over will sell again at the sale price.</span> To prevent that, end{' '}
          {sales === 1 ? 'it' : 'them'} first, under “Flash sales”.
        </p>
      )}
      <p role="alert" className="mt-3 text-sm text-red-700 empty:hidden">
        {save.error ? describe(save.error) : ongoing.error && `We couldn't find out if it has flash sales. ${describe(ongoing.error)}`}
      </p>
      <div className="mt-6 flex flex-wrap justify-end gap-3">
        <Button variant="secondary" onClick={() => dialog.current?.close()}>
          Keep it closed
        </Button>
        {ongoing.error && !ongoing.data ? (
          <Button onClick={() => void ongoing.refetch()}>Try again</Button>
        ) : (
          <Button disabled={!ongoing.data || save.isPending} onClick={() => save.mutate()}>
            {save.isPending ? 'Opening…' : 'Open hotel'}
          </Button>
        )}
      </div>
    </Modal>
  )
}
