import { QueryClient } from '@tanstack/react-query'
import { ApiFailure } from '../api/failure.ts'
import { currentUser, onSessionChange } from '../session/session.ts'

export const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      // Asking again doesn't help if the request itself was refused.
      retry: (failures, error) => failures < 2 && !(error instanceof ApiFailure && error.status < 500),
    },
  },
})

// Nothing one user has loaded may be shown to the next. Listeners run only when the user changes.
let email = currentUser()?.email
onSessionChange(() => {
  const next = currentUser()?.email
  if (email !== undefined && email !== next) queryClient.clear()
  email = next
})
