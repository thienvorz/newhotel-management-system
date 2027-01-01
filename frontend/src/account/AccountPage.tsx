import { describe } from '../api/failure.ts'
import { useUser } from '../session/useUser.ts'
import { Button, Notice } from '../ui/controls.tsx'
import { Details } from './Details.tsx'
import { Password } from './Password.tsx'
import { Photo } from './Photo.tsx'
import { useProfile } from './queries.ts'

export function Component() {
  const user = useUser()
  return user && <Account email={user.email} />
}

function Account({ email }: { email: string }) {
  const { data: profile, error, refetch } = useProfile(email)
  if (!profile) {
    return error ? (
      <Notice wholePage title="We couldn't load your account" action={<Button onClick={() => void refetch()}>Try again</Button>}>
        {describe(error)}
      </Notice>
    ) : (
      <p role="status" className="py-16 text-center text-slate-600">
        Loading your account…
      </p>
    )
  }
  return (
    <div className="mx-auto max-w-2xl space-y-6">
      <title>Your account – StayNow</title>
      <h1 className="text-2xl font-bold text-navy-900">Your account</h1>
      <Photo email={email} profile={profile} />
      <Details email={email} profile={profile} />
      <Password email={email} />
    </div>
  )
}
