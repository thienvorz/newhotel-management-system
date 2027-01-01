import { useState, type FormEvent } from 'react'
import { ApiFailure, describe } from '../api/failure.ts'
import { changePassword } from '../session/session.ts'
import { Button, Field } from '../ui/controls.tsx'
import { Message, type Said } from '../ui/Message.tsx'
import { Section } from './Section.tsx'
import { checkPasswords, type PasswordErrors } from './validate.ts'

const EMPTY = { currentPassword: '', newPassword: '', repeated: '' }

export function Password({ email }: { email: string }) {
  const [form, setForm] = useState(EMPTY)
  const [errors, setErrors] = useState<PasswordErrors>({})
  const [said, setSaid] = useState<Said | null>(null)
  const [busy, setBusy] = useState(false)

  async function submit(event: FormEvent) {
    event.preventDefault()
    const found = checkPasswords(form)
    setErrors(found)
    setSaid(null)
    if (Object.keys(found).length) return
    setBusy(true)
    try {
      await changePassword({ currentPassword: form.currentPassword, newPassword: form.newPassword })
      setForm(EMPTY)
      setSaid({ text: 'Your password has been changed. Your other devices have been signed out.' })
    } catch (error) {
      if (error instanceof ApiFailure && error.status === 422) setErrors({ currentPassword: 'This is not your current password.' })
      else setSaid({ text: describe(error), problem: true })
    } finally {
      setBusy(false)
    }
  }

  const field = (name: keyof typeof EMPTY) => ({
    id: name,
    type: 'password',
    required: true,
    value: form[name],
    error: errors[name],
    onChange: (e: { target: { value: string } }) => setForm({ ...form, [name]: e.target.value }),
  })

  return (
    <Section title="Password">
      <Message said={said} />
      <form noValidate onSubmit={(event) => void submit(event)} className="space-y-4">
        {/* Tells password managers which account the new password belongs to. */}
        <input type="text" autoComplete="username" value={email} readOnly hidden />
        <Field label="Current password" autoComplete="current-password" {...field('currentPassword')} />
        <Field label="New password" autoComplete="new-password" hint="At least 8 characters." {...field('newPassword')} />
        <Field label="Repeat new password" autoComplete="new-password" {...field('repeated')} />
        <Button type="submit" disabled={busy}>
          {busy ? 'Changing…' : 'Change password'}
        </Button>
      </form>
    </Section>
  )
}
