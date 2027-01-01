import { useState, type FormEvent } from 'react'
import { describe } from '../api/failure.ts'
import { Button, Field } from '../ui/controls.tsx'
import { Message, type Said } from '../ui/Message.tsx'
import { useSaveDetails, type Profile } from './queries.ts'
import { Section } from './Section.tsx'
import { checkDetails } from './validate.ts'

export function Details({ email, profile }: { email: string; profile: Profile }) {
  const [form, setForm] = useState({ fullName: profile.fullName, phone: profile.phone ?? '' })
  const [checked, setChecked] = useState(false)
  const [said, setSaid] = useState<Said | null>(null)
  const save = useSaveDetails(email)
  const errors = checked ? checkDetails(form) : {}

  function submit(event: FormEvent) {
    event.preventDefault()
    setChecked(true)
    setSaid(null)
    if (Object.keys(checkDetails(form)).length) return
    save.mutate(form, {
      onSuccess: (saved) => {
        setForm({ fullName: saved.fullName, phone: saved.phone ?? '' })
        setSaid({ text: 'Your changes have been saved.' })
      },
      onError: (error) => setSaid({ text: describe(error), problem: true }),
    })
  }

  return (
    <Section title="Details">
      <Message said={said} />
      <form noValidate onSubmit={submit} className="space-y-4">
        <div>
          <p className="text-sm font-medium text-slate-700">Email</p>
          <p className="mt-1 wrap-anywhere text-slate-900">{email}</p>
        </div>
        <Field
          id="fullName"
          label="Full name"
          autoComplete="name"
          maxLength={255}
          required
          value={form.fullName}
          onChange={(e) => setForm({ ...form, fullName: e.target.value })}
          error={errors.fullName}
        />
        <Field
          id="phone"
          label="Phone number (optional)"
          type="tel"
          autoComplete="tel"
          maxLength={32}
          value={form.phone}
          onChange={(e) => setForm({ ...form, phone: e.target.value })}
          error={errors.phone}
        />
        <Button type="submit" disabled={save.isPending}>
          {save.isPending ? 'Saving…' : 'Save changes'}
        </Button>
      </form>
    </Section>
  )
}
