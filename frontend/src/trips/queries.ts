import { queryOptions } from '@tanstack/react-query'
import { api, unwrap } from '../api/client.ts'

/** The email keeps one customer's bookings from ever being shown to the next. */
export const tripsQuery = (email: string) =>
  queryOptions({
    queryKey: ['trips', email],
    queryFn: ({ signal }) => unwrap(api.GET('/api/v1/reservations/me', { signal })),
    select: (trips) => trips.toSorted((a, b) => b.id - a.id),
  })
