import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { api, unwrap } from '../api/client.ts'
import type { components } from '../api/schema'
import { photoUpload } from '../lib/photos.ts'

export type Profile = components['schemas']['MyProfile']

const TIMEOUT_MS = 20_000

/** With the email, so that an answer arriving after someone else signed in isn't taken for theirs. */
const key = (email: string) => ['me', email]

export const useProfile = (email: string) =>
  useQuery({
    queryKey: key(email),
    queryFn: ({ signal }) => unwrap(api.GET('/api/v1/me', { signal })),
    staleTime: 5 * 60_000,
  })

function useChange<T>(email: string, change: (input: T) => Promise<Profile>) {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: change,
    onSuccess: (profile) => queryClient.setQueryData(key(email), profile),
    // Without an answer the change may have been made.
    onError: () => queryClient.invalidateQueries({ queryKey: key(email) }),
  })
}

export const useSaveDetails = (email: string) =>
  useChange(email, (body: { fullName: string; phone: string }) => unwrap(api.PUT('/api/v1/me', { body, signal: AbortSignal.timeout(TIMEOUT_MS) })))

/** Uploads a photo, or removes the current one if given null. */
export const useSavePhoto = (email: string) =>
  useChange(email, (file: File | null) =>
    unwrap(file ? api.PUT('/api/v1/me/photo', photoUpload(file)) : api.DELETE('/api/v1/me/photo', { signal: AbortSignal.timeout(TIMEOUT_MS) })),
  )
