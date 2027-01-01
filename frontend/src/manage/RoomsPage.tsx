import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import { useLocation } from 'react-router'
import { describe } from '../api/failure.ts'
import { ROOM_STATUS, ROOM_TYPES } from '../lib/labels.ts'
import { formatMoney } from '../lib/money.ts'
import { count } from '../lib/text.ts'
import { Button, Notice } from '../ui/controls.tsx'
import { Message, type Said } from '../ui/Message.tsx'
import type { Room } from './forms.ts'
import { ClosedNotice, HotelFrame } from './HotelFrame.tsx'
import { roomsQuery } from './queries.ts'
import { RoomDialog } from './RoomDialog.tsx'
import { RoomStatusDialog } from './RoomStatusDialog.tsx'

export const Component = () => (
  <HotelFrame tab="Rooms">{(id, hotel) => (hotel ? <Rooms hotelId={id} /> : <ClosedNotice id={id} />)}</HotelFrame>
)

type Open = { what: 'add' } | { what: 'edit' | 'status'; room: Room }

function Rooms({ hotelId }: { hotelId: number }) {
  const queryClient = useQueryClient()
  const { state } = useLocation() as { state: { created?: boolean } | null }
  const { data, error, refetch } = useQuery(roomsQuery(hotelId))
  const [open, setOpen] = useState<Open | null>(null)
  const [said, setSaid] = useState<Said | null>(state?.created ? { text: 'The hotel has been added. Now add its rooms, so that guests can book.' } : null)

  function done(text: string) {
    setOpen(null)
    setSaid({ text })
    void queryClient.invalidateQueries({ queryKey: ['manage', hotelId] })
    void queryClient.invalidateQueries({ queryKey: ['hotels', hotelId] })
  }

  return (
    <>
      <Message said={said} />
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <p role="status" className="text-sm text-slate-700">
          {data ? count(data.length, 'room') : error ? '' : 'Loading…'}
        </p>
        <Button aria-haspopup="dialog" onClick={() => setOpen({ what: 'add' })}>
          Add a room
        </Button>
      </div>
      {error && !data ? (
        <Notice title="We couldn't load the rooms" action={<Button onClick={() => void refetch()}>Try again</Button>}>
          {describe(error)}
        </Notice>
      ) : data?.length === 0 ? (
        <Notice title="No rooms yet">Guests can&apos;t find this hotel until it has a room.</Notice>
      ) : (
        <ul className="grid gap-3 md:grid-cols-2">
          {data?.map((room) => (
            <li key={room.id} className="flex flex-col justify-between gap-3 rounded-2xl bg-white p-4 shadow-sm ring-1 ring-slate-200">
              <div className="flex justify-between gap-4">
                <div className="min-w-0">
                  <h2 className="font-semibold wrap-break-word text-navy-900">Room {room.roomNumber}</h2>
                  <p className="text-sm text-slate-600">
                    {ROOM_TYPES[room.roomType]}, sleeps {room.capacity}
                  </p>
                  {room.features && <p className="mt-1 text-sm wrap-break-word">{room.features}</p>}
                </div>
                <div className="shrink-0 text-right">
                  <p className="font-bold text-navy-900">{formatMoney(room.price)}</p>
                  <p className="text-sm text-slate-600">per night</p>
                </div>
              </div>
              <div className="flex flex-wrap items-center justify-between gap-3">
                <span className={`rounded-full px-3 py-1 text-xs font-semibold ${room.status === 'AVAILABLE' ? 'bg-green-100 text-green-900' : 'bg-orange-100 text-orange-900'}`}>
                  {ROOM_STATUS[room.status]}
                </span>
                <div className="flex gap-2">
                  <Button variant="secondary" aria-haspopup="dialog" aria-label={`Change status of room ${room.roomNumber}`} onClick={() => setOpen({ what: 'status', room })}>
                    Change status
                  </Button>
                  <Button variant="secondary" aria-haspopup="dialog" aria-label={`Edit room ${room.roomNumber}`} onClick={() => setOpen({ what: 'edit', room })}>
                    Edit
                  </Button>
                </div>
              </div>
            </li>
          ))}
        </ul>
      )}
      {open?.what === 'status' ? (
        <RoomStatusDialog hotelId={hotelId} room={open.room} onDone={done} onClose={() => setOpen(null)} />
      ) : (
        open && <RoomDialog hotelId={hotelId} room={open.what === 'edit' ? open.room : null} onDone={done} onClose={() => setOpen(null)} />
      )}
    </>
  )
}
