import { useMutation } from '@tanstack/react-query'
import { useRef, useState, type FormEvent } from 'react'
import { describe, isAnswer } from '../api/failure.ts'
import { ROOM_TYPES } from '../lib/labels.ts'
import { Button, Field } from '../ui/controls.tsx'
import { Modal } from '../ui/Modal.tsx'
import { withMyChanges, type Versioned } from './edits.ts'
import { SelectField, TextField } from './fields.tsx'
import { EMPTY_ROOM, roomErrors, tidyRoom, type Room, type RoomForm } from './forms.ts'
import { addRoom, updateRoom, versionedRoom } from './saveRoom.ts'
import { SomeoneElse } from './SomeoneElse.tsx'

const LABELS: Record<keyof RoomForm, string> = { roomNumber: 'Room number', roomType: 'Type', capacity: 'Sleeps', price: 'Price per night', features: 'Features' }
const TYPES = Object.entries(ROOM_TYPES) as [Room['roomType'], string][]

interface Props {
  hotelId: number
  /** Null to add one. */
  room: Room | null
  onDone: (text: string) => void
  onClose: () => void
}

export function RoomDialog({ hotelId, room, onDone, onClose }: Props) {
  const dialog = useRef<HTMLDialogElement>(null)
  const [base, setBase] = useState<Versioned<RoomForm>>(room ? versionedRoom(room) : { form: EMPTY_ROOM, version: 0 })
  const [form, setForm] = useState(base.form)
  const [checked, setChecked] = useState(false)
  const [sentBefore, setSentBefore] = useState(false)
  const errors = checked ? roomErrors(form) : {}
  const set = (patch: Partial<RoomForm>) => {
    setForm({ ...form, ...patch })
    save.reset()
  }

  const save = useMutation({
    mutationFn: (wanted: { base: Versioned<RoomForm>; form: RoomForm }) =>
      room ? updateRoom(hotelId, room.id, wanted.base, tidyRoom(wanted.form)) : addRoom(hotelId, tidyRoom(wanted.form), sentBefore),
    onSuccess: (result) => result.kind === 'saved' && onDone(`Room ${form.roomNumber.trim()} has been ${room ? 'changed' : 'added'}.`),
    onError: (error) => setSentBefore(!isAnswer(error)),
  })
  const theirs = save.data?.kind === 'changed' ? save.data.theirs : null

  function submit(event: FormEvent) {
    event.preventDefault()
    setChecked(true)
    if (!Object.keys(roomErrors(form)).length) save.mutate({ base, form })
  }

  return (
    <Modal ref={dialog} title={room ? `Edit room ${room.roomNumber}` : 'Add a room'} onClose={onClose}>
      <form noValidate onSubmit={submit} className="mt-4">
        <div className="grid gap-4 sm:grid-cols-2">
          <Field
            id="roomNumber"
            label={LABELS.roomNumber}
            maxLength={32}
            value={form.roomNumber}
            error={errors.roomNumber ?? (save.data?.kind === 'number-taken' ? 'This hotel already has a room with this number.' : undefined)}
            onChange={(e) => set({ roomNumber: e.target.value })}
          />
          <SelectField id="roomType" label={LABELS.roomType} value={form.roomType} options={TYPES} onChange={(roomType) => set({ roomType })} />
          <Field id="capacity" label={LABELS.capacity} inputMode="numeric" value={form.capacity} error={errors.capacity} onChange={(e) => set({ capacity: e.target.value })} />
          <Field id="price" label={`${LABELS.price}, USD`} inputMode="decimal" value={form.price} error={errors.price} onChange={(e) => set({ price: e.target.value })} />
          <div className="sm:col-span-2">
            <TextField id="features" label={LABELS.features} rows={2} maxLength={2000} value={form.features} onChange={(e) => set({ features: e.target.value })} />
          </div>
        </div>
        {room && <p className="mt-3 text-sm text-slate-600">Bookings already made keep their price, but the guests get the room as you change it here.</p>}
        {theirs && (
          <SomeoneElse
            base={base.form}
            mine={tidyRoom(form)}
            theirs={theirs.form}
            labels={LABELS}
            show={(field, value) => (field === 'roomType' ? ROOM_TYPES[value as Room['roomType']] : value)}
            busy={save.isPending}
            onKeepBoth={() => {
              const both = withMyChanges(base.form, tidyRoom(form), theirs.form)
              setBase(theirs)
              setForm(both)
              save.mutate({ base: theirs, form: both })
            }}
            onTakeTheirs={() => {
              setBase(theirs)
              setForm(theirs.form)
              save.reset()
            }}
          />
        )}
        <p role="alert" className="mt-3 text-sm text-red-700 empty:hidden">
          {save.error && describe(save.error)}
        </p>
        <div className="mt-6 flex flex-wrap justify-end gap-3">
          <Button variant="secondary" onClick={() => dialog.current?.close()}>
            Cancel
          </Button>
          {!theirs && (
            <Button type="submit" disabled={save.isPending}>
              {save.isPending ? 'Saving…' : room ? 'Save room' : 'Add room'}
            </Button>
          )}
        </div>
      </form>
    </Modal>
  )
}
