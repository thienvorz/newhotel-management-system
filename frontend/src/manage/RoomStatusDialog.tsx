import { useMutation, useQuery } from '@tanstack/react-query'
import { useRef, useState } from 'react'
import { api, unwrap } from '../api/client.ts'
import { describe } from '../api/failure.ts'
import type { components } from '../api/schema'
import { addDays, formatDay } from '../lib/dates.ts'
import { RESERVATION_STATUS, ROOM_STATUS } from '../lib/labels.ts'
import { Button } from '../ui/controls.tsx'
import { Modal } from '../ui/Modal.tsx'
import type { Room } from './forms.ts'
import { roomCalendarQuery, TIMEOUT_MS } from './queries.ts'

type Block = components['schemas']['CalendarBlock']
type Status = Room['status']
const STATUSES = Object.entries(ROOM_STATUS) as [Status, string][]

interface Props {
  hotelId: number
  room: Room
  onDone: (text: string) => void
  onClose: () => void
}

/** The status is for the whole room, not for some days, and bookings already made are not touched. So it shows them first. */
export function RoomStatusDialog({ hotelId, room, onDone, onClose }: Props) {
  const dialog = useRef<HTMLDialogElement>(null)
  const [status, setStatus] = useState<Status>(room.status)
  const calendar = useQuery(roomCalendarQuery(hotelId))
  const save = useMutation({
    // Sending the same status twice changes nothing, so after a lost answer it can simply be sent again.
    mutationFn: () =>
      unwrap(
        api.PUT('/api/v1/hotels/{hotelId}/rooms/{roomId}/status', { params: { path: { hotelId, roomId: room.id } }, body: { status }, signal: AbortSignal.timeout(TIMEOUT_MS) }),
      ),
    onSuccess: () => onDone(`Room ${room.roomNumber} is now: ${ROOM_STATUS[status]}.`),
  })
  const closing = status !== 'AVAILABLE'
  const blocks = calendar.data?.blocks.filter(({ roomId }) => roomId === room.id)

  return (
    <Modal ref={dialog} title={`Status of room ${room.roomNumber}`} onClose={onClose}>
      <fieldset className="mt-3">
        <legend className="sr-only">Status</legend>
        {STATUSES.map(([value, label]) => (
          <label key={value} className="flex min-h-11 items-center gap-3">
            <input type="radio" name="status" value={value} checked={status === value} onChange={() => setStatus(value)} className="size-5 accent-navy-800" />
            {label}
          </label>
        ))}
      </fieldset>
      {closing && (
        <div className="mt-3 rounded-xl bg-orange-50 p-4 text-sm text-orange-950 ring-1 ring-orange-200">
          <p>The room can&apos;t be booked for any day until you make it available again. You can&apos;t choose the days.</p>
          {blocks ? <Affected blocks={blocks} /> : <p role="status" className="mt-2">{calendar.error ? "We couldn't load the bookings of this room. It may have some." : 'Looking for bookings of this room…'}</p>}
        </div>
      )}
      <p role="alert" className="mt-3 text-sm text-red-700 empty:hidden">
        {save.error && describe(save.error)}
      </p>
      <div className="mt-6 flex flex-wrap justify-end gap-3">
        <Button variant="secondary" onClick={() => dialog.current?.close()}>
          Cancel
        </Button>
        <Button disabled={save.isPending || status === room.status || (closing && calendar.isPending)} onClick={() => save.mutate()}>
          {save.isPending ? 'Saving…' : 'Change status'}
        </Button>
      </div>
    </Modal>
  )
}

function Affected({ blocks }: { blocks: Block[] }) {
  const booked = blocks.filter(({ reservationId }) => reservationId !== null)
  const held = blocks.filter(({ reservationId }) => reservationId === null)
  const days = ({ firstNight, lastNight }: Block) => `${formatDay(firstNight)} – ${formatDay(addDays(lastNight, 1))}`
  return (
    <>
      {booked.length === 0 ? (
        <p className="mt-2">Nobody has booked it in the next 12 months.</p>
      ) : (
        <>
          <p className="mt-2 font-semibold">These bookings stay as they are. Nobody is told, moved or refunded:</p>
          <ul className="mt-1 max-h-48 list-disc space-y-1 overflow-y-auto pl-5">
            {booked.map((block) => (
              <li key={block.reservationId} className="wrap-break-word">
                <bdi>{block.guestName}</bdi>, {days(block)}, #{block.reservationId}
                {block.reservationStatus && ` (${RESERVATION_STATUS[block.reservationStatus]})`}
              </li>
            ))}
          </ul>
          <p className="mt-2">They can still be checked in to this room. Moving a booking to another room is not possible here, so please contact the guests.</p>
        </>
      )}
      {held.map((block) => (
        <p key={block.flashSaleId} className="mt-2 wrap-break-word">
          It is held for the flash sale “<bdi>{block.flashSaleName}</bdi>” ({days(block)}). The sale will stop selling it, but customers will still see it counted as left.
        </p>
      ))}
    </>
  )
}
