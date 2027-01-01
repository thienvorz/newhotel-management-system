import { Link, useLocation } from 'react-router'
import { AuthForm } from './AuthForm.tsx'
import { register } from './session.ts'
import { checkRegistration } from './validate.ts'

export function Component() {
  const { state } = useLocation() as { state: unknown }
  return (
    <AuthForm
      title="Register"
      submitLabel="Create account"
      withName
      check={checkRegistration}
      submit={register}
      explain={(error) => (error.status === 409 ? 'This email is already registered.' : undefined)}
      footer={
        <>
          Already have an account?{' '}
          <Link to="/sign-in" state={state} className="font-medium text-navy-700 underline">
            Sign in
          </Link>
        </>
      }
    />
  )
}
