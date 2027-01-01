import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useState, type FormEvent } from 'react'
import { Link, useNavigate } from 'react-router'
import { describe } from '../api/failure.ts'
import { useUser } from '../session/useUser.ts'
import { Button, buttonClass, Notice } from '../ui/controls.tsx'
import { EMPTY_HOTEL, hotelErrors, tidyHotel, type HotelForm } from './forms.ts'
import { HotelFields } from './HotelFields.tsx'
import { checkDraft, createHotel, forgetDraft, sendAgain, type Draft, type Outcome } from './newHotel.ts'

export function Component() {
  const user = useUser()
  return (
    <>
      <title>Add a hotel – StayNow</title>
      <h1 className="mb-6 text-2xl font-bold text-navy-900">Add a hotel</h1>
      {user && <NewHotel key={user.email} email={user.email} />}
    </>
  )
}

function NewHotel({ email }: { email: string }) {
  const queryClient = useQueryClient()
  const navigate = useNavigate()
  // A hotel whose answer never came, maybe before this page was loaded.
  const earlier = useQuery({ queryKey: ['manage', 'new-hotel', email], queryFn: () => checkDraft(email), staleTime: 0, gcTime: 0, refetchOnWindowFocus: false })

  function settled(outcome: Outcome | null) {
    void queryClient.invalidateQueries({ queryKey: ['manage', 'hotels'] })
    if (outcome?.kind === 'created') void navigate(`/manage/hotels/${outcome.id}/rooms`, { replace: true, state: { created: true } })
    else if (outcome?.kind !== 'exists') queryClient.setQueryData(['manage', 'new-hotel', email], outcome)
  }

  if (earlier.data?.kind === 'unsure') return <Unfinished email={email} draft={earlier.data.draft} onSettled={settled} />
  if (earlier.data?.kind === 'created') {
    return (
      <Notice title="Your hotel has been created" action={<Link to={`/manage/hotels/${earlier.data.id}/rooms`} className={buttonClass()}>Add its rooms</Link>}>
        The answer got lost on the way, but the hotel is there. There is no need to add it again.
      </Notice>
    )
  }
  if (earlier.data === undefined) {
    return earlier.error ? (
      <Notice title="We couldn't check your last hotel" action={<Button onClick={() => void earlier.refetch()}>Try again</Button>}>
        {describe(earlier.error)}
      </Notice>
    ) : (
      <p role="status">Loading…</p>
    )
  }
  return <NewHotelForm email={email} onSettled={settled} />
}

function NewHotelForm({ email, onSettled }: { email: string; onSettled: (outcome: Outcome | null) => void }) {
  const [form, setForm] = useState<HotelForm>(EMPTY_HOTEL)
  const [checked, setChecked] = useState(false)
  const errors = checked ? hotelErrors(form) : {}
  const create = useMutation({ mutationFn: (evenIfAlike: boolean) => createHotel(email, tidyHotel(form), evenIfAlike), onSuccess: onSettled })
  const alike = create.data?.kind === 'exists' ? create.data.hotel : null

  function submit(event: FormEvent) {
    event.preventDefault()
    setChecked(true)
    if (!Object.keys(hotelErrors(form)).length) create.mutate(false)
  }

  return (
    <form noValidate onSubmit={submit} className="max-w-3xl rounded-2xl bg-white p-5 shadow-sm ring-1 ring-slate-200">
      <HotelFields
        form={form}
        errors={errors}
        onChange={(next) => {
          setForm(next)
          if (alike) create.reset()
        }}
      />
      {alike && (
        <div role="alert" className="mt-4 rounded-xl bg-orange-50 p-4 text-sm ring-1 ring-orange-200">
          <p>There is already a hotel with this name and address. Nothing has been added.</p>
          <div className="mt-3 flex flex-wrap gap-3">
            <Link to={`/manage/hotels/${alike.id}`} className={buttonClass('secondary')}>
              Open that hotel
            </Link>
            <Button variant="secondary" disabled={create.isPending} onClick={() => create.mutate(true)}>
              Add another one anyway
            </Button>
          </div>
        </div>
      )}
      <p role="alert" className="mt-4 text-sm text-red-700 empty:hidden">
        {create.error && describe(create.error)}
      </p>
      <div className="mt-6 flex flex-wrap gap-3">
        <Button type="submit" disabled={create.isPending}>
          {create.isPending ? 'Adding…' : 'Add hotel'}
        </Button>
        <Link to="/manage" className={buttonClass('secondary')}>
          Cancel
        </Link>
      </div>
    </form>
  )
}

function Unfinished({ email, draft, onSettled }: { email: string; draft: Draft; onSettled: (outcome: Outcome | null) => void }) {
  const settle = useMutation({
    mutationFn: async (what: 'look' | 'send' | 'forget') => {
      if (what === 'forget') return forgetDraft(email).then(() => null)
      return what === 'look' ? checkDraft(email) : sendAgain(email)
    },
    onSuccess: onSettled,
  })
  return (
    <Notice
      title="We don't know if your hotel was added"
      action={
        <div className="flex flex-wrap justify-center gap-3">
          <Button disabled={settle.isPending} onClick={() => settle.mutate('look')}>
            Look again
          </Button>
          <Button variant="secondary" disabled={settle.isPending} onClick={() => settle.mutate('send')}>
            Send it again
          </Button>
          <Button variant="secondary" disabled={settle.isPending} onClick={() => settle.mutate('forget')}>
            Forget it
          </Button>
        </div>
      }
    >
      <p className="wrap-break-word">
        The connection broke while we were adding “<bdi>{draft.form.name}</bdi>” in {draft.form.city}. We looked through all your hotels and it is not there so far.
      </p>
      <p className="mt-2">If you send it again although it was only slow, you will have it twice.</p>
      <p role="status" className="mt-3 text-sm font-medium">
        {settle.isPending ? 'One moment…' : settle.error ? describe(settle.error) : settle.data?.kind === 'unsure' ? 'It is still not there.' : ''}
      </p>
    </Notice>
  )
}
