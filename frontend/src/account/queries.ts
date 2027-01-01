import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { api, unwrap } from '../api/client.ts'
import type { components } from '../api/schema'

export type Profile = components['schemas']['MyProfile']

const TIMEOUT_MS = 20_000
const UPLOAD_TIMEOUT_MS = 120_000 // 10 MB on a slow phone connection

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
  useChange(email, (file: File | null) => {
    if (!file) return unwrap(api.DELETE('/api/v1/me/photo', { signal: AbortSignal.timeout(TIMEOUT_MS) }))
    const form = new FormData()
    form.append('file', file)
    return unwrap(
      api.PUT('/api/v1/me/photo', {
        body: { file: file.name }, // what the types ask for; the form below is what is sent
        bodySerializer: () => form,
        signal: AbortSignal.timeout(UPLOAD_TIMEOUT_MS),
      }),
    )
  })
