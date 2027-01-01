import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useState, type FormEvent } from 'react'
import { Link, useNavigate } from 'react-router'
import { describe } from '../api/failure.ts'
import { now } from '../flash/clock.ts'
import { formatDay } from '../lib/dates.ts'
import { ROOM_TYPES } from '../lib/labels.ts'
import { formatMoney } from '../lib/money.ts'
import { count } from '../lib/text.ts'
import { useUser } from '../session/useUser.ts'
import { Button, buttonClass, Field, Notice } from '../ui/controls.tsx'
import { StayPicker } from '../ui/StayPicker.tsx'
import { SelectField } from './fields.tsx'
import type { Room } from './forms.ts'
import { ClosedNotice, HotelFrame } from './HotelFrame.tsx'
import { formatMoment, formatUtc, readLocal, timeZoneHere } from './localTime.ts'
import { createSale, saleDrafts, saleKey, type SaleOutcome } from './newSale.ts'
import { readFreeRooms } from './queries.ts'
import { byKind, EMPTY_SALE, kindOf, mustEndBefore, saleErrors, type SaleForm } from './saleForm.ts'
import { Unfinished } from './Unfinished.tsx'

export function Component() {
  const user = useUser()
  return (
    <HotelFrame tab="Flash sales">
      {(id, hotel) => (hotel ? user && <NewSale key={user.email} email={user.email} hotelId={id} /> : <ClosedNotice id={id} />)}
    </HotelFrame>
  )
}

function NewSale({ email, hotelId }: { email: string; hotelId: number }) {
  const queryClient = useQueryClient()
  const navigate = useNavigate()
  const queryKey = ['manage', 'new-sale', email, hotelId]
  const list = `/manage/hotels/${hotelId}/flash-sales`
  // A sale whose answer never came, maybe before this page was loaded.
  const earlier = useQuery({ queryKey, queryFn: () => saleDrafts.check(saleKey(email, hotelId)), staleTime: 0, gcTime: 0, refetchOnWindowFocus: false })

  function settled(outcome: SaleOutcome | null) {
    void queryClient.invalidateQueries({ queryKey: ['manage', hotelId] })
    void queryClient.invalidateQueries({ queryKey: ['hotels', hotelId] })
    if (outcome?.kind === 'created') void navigate(list, { replace: true, state: { created: true } })
    else if (outcome?.kind !== 'gone') queryClient.setQueryData(queryKey, outcome)
  }

  if (earlier.data?.kind === 'unsure') {
    const { name, startsAt, checkIn, checkOut } = earlier.data.draft.request
    return (
      <Unfinished title="We don't know if your flash sale was created" drafts={saleDrafts} draftKey={saleKey(email, hotelId)} onSettled={settled}>
        <p className="wrap-break-word">
          The connection broke while we were creating “<bdi>{name}</bdi>”, {formatDay(checkIn)} – {formatDay(checkOut)}, opening {formatMoment(startsAt)}. We looked through all sales of this
          hotel and it is not there so far.
        </p>
        <p className="mt-2">You can safely send it again: the same rooms can&apos;t be put on sale twice.</p>
      </Unfinished>
    )
  }
  if (earlier.data?.kind === 'created') {
    return (
      <Notice title="Your flash sale has been created" action={<Link to={list} className={buttonClass()}>Go to flash sales</Link>}>
        The answer got lost on the way, but the sale is there. There is no need to create it again.
      </Notice>
    )
  }
  if (earlier.data === undefined) {
    return earlier.error ? (
      <Notice title="We couldn't check your last flash sale" action={<Button onClick={() => void earlier.refetch()}>Try again</Button>}>
        {describe(earlier.error)}
      </Notice>
    ) : (
      <p role="status">Loading…</p>
    )
  }
  return <NewSaleForm email={email} hotelId={hotelId} onSettled={settled} />
}

const kindLabel = (room: Room) => `${ROOM_TYPES[room.roomType]}, sleeps ${room.capacity}`
const numbers = (rooms: readonly Room[]) => rooms.map(({ roomNumber }) => roomNumber).join(', ')

function NewSaleForm({ email, hotelId, onSettled }: { email: string; hotelId: number; onSettled: (outcome: SaleOutcome | null) => void }) {
  const [form, setForm] = useState<SaleForm>(EMPTY_SALE)
  const [kind, setKind] = useState('')
  const [checkedAt, setCheckedAt] = useState<number>()
  const [lost, setLost] = useState<readonly Room[]>([])
  const { stay } = form
  const free = useQuery({
    queryKey: ['manage', hotelId, 'free', stay],
    queryFn: ({ signal }) => readFreeRooms(hotelId, stay!, signal),
    enabled: stay !== null,
  })
  const create = useMutation({
    mutationFn: (wanted: SaleForm) => createSale(email, hotelId, wanted),
    onSuccess: (outcome) => {
      if (outcome.kind === 'gone') {
        setLost(outcome.rooms)
        setForm((old) => ({ ...old, rooms: old.rooms.filter(({ id }) => !outcome.rooms.some((room) => room.id === id)) }))
        void free.refetch()
      }
      onSettled(outcome)
    },
  })

  const kinds = byKind(free.data?.rooms ?? [])
  const shownKind = kinds.has(kind) ? kind : ([...kinds.keys()][0] ?? '')
  const rooms = kinds.get(shownKind) ?? []
  const errors = checkedAt === undefined ? {} : saleErrors(form, checkedAt)
  const set = (patch: Partial<SaleForm>) => {
    setForm({ ...form, ...patch })
    setLost([])
    create.reset()
  }

  function submit(event: FormEvent) {
    event.preventDefault()
    const serverNow = free.data ? now() + free.data.offset : Date.now()
    setCheckedAt(serverNow)
    setLost([])
    if (!Object.keys(saleErrors(form, serverNow)).length) create.mutate(form)
  }

  const hint = (text: string) => {
    const time = readLocal(text)
    if (time.kind === 'twice') return `The clocks go back, so this time comes twice. The first is used: ${formatUtc(time.ms)}.`
    return time.kind === 'ok' ? formatUtc(time.ms) : `Your time, ${timeZoneHere()}`
  }

  return (
    <form noValidate onSubmit={submit} aria-label="New flash sale" className="max-w-3xl space-y-5 rounded-2xl bg-white p-5 shadow-sm ring-1 ring-slate-200">
      <h2 className="text-lg font-semibold text-navy-900">New flash sale</h2>
      <Field id="sale-name" label="Name" maxLength={128} value={form.name} error={errors.name} onChange={(e) => set({ name: e.target.value })} />
      <div className="max-w-md">
        <StayPicker value={stay} onChange={(next) => set({ stay: next, rooms: [] })} />
        <p role="alert" className="mt-1 text-sm text-red-700 empty:hidden">{errors.stay}</p>
      </div>

      <fieldset>
        <legend className="text-sm font-medium text-slate-700">Rooms</legend>
        {!stay ? (
          <p className="mt-1 text-sm text-slate-600">Choose the nights first, to see which rooms are free on all of them.</p>
        ) : free.error && !free.data ? (
          <p role="alert" className="mt-1 text-sm text-red-700">
            {describe(free.error)}{' '}
            <button type="button" className="font-medium underline" onClick={() => void free.refetch()}>Try again</button>
          </p>
        ) : !free.data ? (
          <p role="status" className="mt-1 text-sm text-slate-600">Looking for free rooms…</p>
        ) : rooms.length === 0 ? (
          <p role="status" className="mt-1 text-sm text-slate-600">No room is free on all these nights. Choose others.</p>
        ) : (
          <div className="mt-2 space-y-3">
            <div className="max-w-md">
              <SelectField
                id="kind"
                label="Type"
                value={shownKind}
                options={[...kinds].map(([key, [first, ...more]]) => [key, first ? `${kindLabel(first)}: ${more.length + 1} free` : key] as const)}
                onChange={(next) => {
                  setKind(next)
                  set({ rooms: [] })
                }}
              />
              <p className="mt-1 text-sm text-slate-600">Customers can&apos;t choose their room, so all must be of one type.</p>
            </div>
            <Button variant="secondary" onClick={() => set({ rooms: form.rooms.length === rooms.length ? [] : rooms })}>
              {form.rooms.length === rooms.length ? 'Choose none' : `Choose all ${rooms.length}`}
            </Button>
            <ul className="grid max-h-72 gap-x-4 overflow-y-auto sm:grid-cols-2">
              {rooms.map((room) => (
                <li key={room.id}>
                  <label className="flex min-h-11 items-center gap-3 text-sm">
                    <input
                      type="checkbox"
                      className="size-5 accent-navy-800"
                      checked={form.rooms.some(({ id }) => id === room.id)}
                      onChange={(e) => set({ rooms: e.target.checked ? [...form.rooms.filter((other) => kindOf(other) === shownKind), room] : form.rooms.filter(({ id }) => id !== room.id) })}
                    />
                    Room {room.roomNumber}, usually {formatMoney(room.price)}
                  </label>
                </li>
              ))}
            </ul>
          </div>
        )}
        <p role="alert" className="mt-1 text-sm text-red-700 empty:hidden">{errors.rooms}</p>
        {lost.length > 0 && (
          <p role="alert" className="mt-2 rounded-xl bg-orange-50 p-3 text-sm text-orange-950 ring-1 ring-orange-200">
            Nothing has been created. {lost.length === 1 ? 'This room was' : 'These rooms were'} booked, changed or taken out of use in the meantime and {lost.length === 1 ? 'is' : 'are'} no longer
            chosen: {numbers(lost)}.
          </p>
        )}
      </fieldset>

      <div className="grid gap-4 sm:grid-cols-2">
        <Field id="sale-price" label="Price per night, USD" inputMode="decimal" value={form.price} error={errors.price} hint="Below the usual price of every room chosen." onChange={(e) => set({ price: e.target.value })} className="sm:col-span-2 sm:max-w-xs" />
        <Field id="starts" label="Opens" type="datetime-local" value={form.startsAt} error={errors.startsAt} hint={hint(form.startsAt)} onChange={(e) => set({ startsAt: e.target.value })} />
        <Field id="ends" label="Ends" type="datetime-local" value={form.endsAt} error={errors.endsAt} hint={hint(form.endsAt)} onChange={(e) => set({ endsAt: e.target.value })} />
      </div>
      {stay && <p className="text-sm text-slate-600">It has to end before {formatMoment(mustEndBefore(stay.checkIn))} your time, when the check-in day begins in UTC.</p>}
      <p className="rounded-xl bg-navy-50 p-4 text-sm text-navy-900">
        The rooms are held as soon as you create the sale, not only when it opens. Until it ends, nobody can book them any other way for these nights.
      </p>
      <p role="alert" className="text-sm text-red-700 empty:hidden">
        {create.error && describe(create.error)}
      </p>
      <div className="flex flex-wrap gap-3">
        <Button type="submit" disabled={create.isPending}>
          {create.isPending ? 'Creating…' : form.rooms.length ? `Put ${count(form.rooms.length, 'room')} on sale` : 'Create flash sale'}
        </Button>
        <Link to={`/manage/hotels/${hotelId}/flash-sales`} className={buttonClass('secondary')}>Cancel</Link>
      </div>
    </form>
  )
}
