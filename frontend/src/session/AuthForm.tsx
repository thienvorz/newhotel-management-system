import { useState, type FormEvent, type ReactNode } from 'react'
import { Navigate, useLocation } from 'react-router'
import { ApiFailure, describe } from '../api/failure.ts'
import type { ReturnTo } from '../app/RequireRole.tsx'
import { HOME } from '../app/roles.ts'
import { Button, Field } from '../ui/controls.tsx'
import type { User } from './user.ts'
import { useUser } from './useUser.ts'
import type { Errors } from './validate.ts'

interface Values {
  email: string
  password: string
  fullName: string
}

interface Props {
  title: string
  submitLabel: string
  withName?: boolean
  check: (values: Values) => Errors
  submit: (values: Values) => Promise<User>
  explain: (error: ApiFailure) => string | undefined
  footer: ReactNode
}

export function AuthForm({ title, submitLabel, withName = false, check, submit, explain, footer }: Props) {
  const user = useUser()
  const location = useLocation()
  const [errors, setErrors] = useState<Errors>({})
  const [problem, setProblem] = useState<string>()
  const [busy, setBusy] = useState(false)

  // Also when signed in from another tab. The state is set only by RequireRole, so it is always a page of this app.
  if (user) {
    const wanted = location.state as ReturnTo | null
    return <Navigate to={wanted?.roles.includes(user.role) ? wanted.path : HOME[user.role]} replace />
  }

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = event.currentTarget
    const data = new FormData(form)
    const text = (name: string) => {
      const value = data.get(name)
      return typeof value === 'string' ? value : ''
    }
    const values = { email: text('email').trim(), password: text('password'), fullName: text('fullName').trim() }

    const found = check(values)
    setErrors(found)
    setProblem(undefined)
    const first = Object.keys(found)[0]
    if (first) {
      form.querySelector<HTMLInputElement>(`[name=${first}]`)?.focus()
      return
    }
    setBusy(true)
    try {
      await submit(values)
    } catch (error) {
      setProblem((error instanceof ApiFailure && explain(error)) || describe(error))
      setBusy(false)
    }
  }

  return (
    <div className="mx-auto max-w-md rounded-2xl bg-white p-6 shadow-sm ring-1 ring-slate-200 sm:p-8">
      <title>{`${title} – StayNow`}</title>
      <h1 className="text-2xl font-bold text-navy-900">{title}</h1>
      <form noValidate onSubmit={(event) => void onSubmit(event)} className="mt-6 space-y-4">
        {withName && <Field id="fullName" name="fullName" label="Full name" autoComplete="name" maxLength={255} required error={errors.fullName} />}
        <Field id="email" name="email" type="email" label="Email" autoComplete="email" maxLength={255} required error={errors.email} />
        <Field
          id="password"
          name="password"
          type="password"
          label="Password"
          autoComplete={withName ? 'new-password' : 'current-password'}
          required
          error={errors.password}
          {...(withName && { hint: 'At least 8 characters.' })}
        />
        <p role="alert" className="text-sm text-red-700 empty:hidden">
          {problem}
        </p>
        <Button type="submit" className="w-full" disabled={busy}>
          {busy ? 'Sending…' : submitLabel}
        </Button>
      </form>
      <p className="mt-6 text-center text-sm text-slate-600">{footer}</p>
    </div>
  )
}
