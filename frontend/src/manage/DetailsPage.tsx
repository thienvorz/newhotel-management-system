import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useState, type FormEvent } from 'react'
import { api, unwrap } from '../api/client.ts'
import { describe } from '../api/failure.ts'
import { AMENITIES } from '../lib/labels.ts'
import { Button } from '../ui/controls.tsx'
import { Message, type Said } from '../ui/Message.tsx'
import { CloseHotel } from './CloseHotel.tsx'
import { saveOver, withMyChanges } from './edits.ts'
import { hotelErrors, hotelForm, hotelRequest, tidyHotel, type Hotel, type HotelForm } from './forms.ts'
import { HotelFields } from './HotelFields.tsx'
import { ClosedNotice, HotelFrame } from './HotelFrame.tsx'
import { Photos } from './Photos.tsx'
import { readHotel, TIMEOUT_MS } from './queries.ts'
import { SomeoneElse } from './SomeoneElse.tsx'

const LABELS: Record<keyof HotelForm, string> = { name: 'Hotel name', city: 'City', address: 'Address', description: 'Description', starRating: 'Stars', amenityIds: 'Amenities' }
const show = (_: keyof HotelForm, value: string | readonly number[]) =>
  typeof value === 'string' ? value : value.map((id) => AMENITIES.get(id) ?? `#${id}`).join(', ')

export const Component = () => (
  <HotelFrame tab="Details">
    {(id, hotel) =>
      hotel ? (
        <div className="max-w-3xl space-y-6">
          <EditHotel hotel={hotel} />
          <Photos hotel={hotel} />
          <CloseHotel hotel={hotel} />
        </div>
      ) : (
        <ClosedNotice id={id} />
      )
    }
  </HotelFrame>
)

/** Keeps its own copy from when it was opened, to notice if someone else saves in the meantime. */
function EditHotel({ hotel }: { hotel: Hotel }) {
  const queryClient = useQueryClient()
  const [base, setBase] = useState(() => hotelForm(hotel))
  const [form, setForm] = useState(base)
  const [checked, setChecked] = useState(false)
  const [said, setSaid] = useState<Said | null>(null)
  const errors = checked ? hotelErrors(form) : {}

  const save = useMutation({
    mutationFn: (wanted: { base: HotelForm; form: HotelForm }) =>
      saveOver(
        wanted.base,
        tidyHotel(wanted.form),
        async () => hotelForm(await readHotel(hotel.id)),
        (body) => unwrap(api.PUT('/api/v1/hotels/{id}', { params: { path: { id: hotel.id } }, body: hotelRequest(body), signal: AbortSignal.timeout(TIMEOUT_MS) })),
      ),
    onMutate: () => setSaid(null),
    onSuccess: (result, wanted) => {
      if (result.kind === 'changed') return
      setBase(tidyHotel(wanted.form))
      setForm(tidyHotel(wanted.form))
      setSaid({ text: 'Your changes have been saved.' })
      void queryClient.invalidateQueries({ queryKey: ['manage'] })
      void queryClient.invalidateQueries({ queryKey: ['hotels', hotel.id] })
    },
  })
  const theirs = save.data?.kind === 'changed' ? save.data.theirs : null

  function submit(event: FormEvent) {
    event.preventDefault()
    setChecked(true)
    if (!Object.keys(hotelErrors(form)).length) save.mutate({ base, form })
  }

  return (
    <form noValidate onSubmit={submit} aria-label="Details" className="rounded-2xl bg-white p-5 shadow-sm ring-1 ring-slate-200">
      <Message said={said} />
      <HotelFields
        form={form}
        errors={errors}
        onChange={(next) => {
          setForm(next)
          setSaid(null)
          save.reset()
        }}
      />
      {theirs && (
        <SomeoneElse
          base={base}
          mine={tidyHotel(form)}
          theirs={theirs}
          labels={LABELS}
          show={show}
          busy={save.isPending}
          onKeepBoth={() => {
            const both = withMyChanges(base, tidyHotel(form), theirs)
            setBase(theirs)
            setForm(both)
            save.mutate({ base: theirs, form: both })
          }}
          onTakeTheirs={() => {
            setBase(theirs)
            setForm(theirs)
            save.reset()
          }}
        />
      )}
      <p role="alert" className="mt-4 text-sm text-red-700 empty:hidden">
        {save.error && describe(save.error)}
      </p>
      {!theirs && (
        <Button type="submit" disabled={save.isPending} className="mt-6">
          {save.isPending ? 'Saving…' : 'Save changes'}
        </Button>
      )}
    </form>
  )
}
