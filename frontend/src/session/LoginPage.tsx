import { Link, useLocation } from 'react-router'
import { AuthForm } from './AuthForm.tsx'
import { login } from './session.ts'
import { checkLogin } from './validate.ts'

export function Component() {
  const { state } = useLocation() as { state: unknown }
  return (
    <AuthForm
      title="Sign in"
      submitLabel="Sign in"
      check={checkLogin}
      submit={({ email, password }) => login({ email, password })}
      explain={(error) => (error.status === 401 ? 'Wrong email or password.' : undefined)}
      footer={
        <>
          No account yet?{' '}
          <Link to="/register" state={state} className="font-medium text-navy-700 underline">
            Register
          </Link>
        </>
      }
    />
  )
}
