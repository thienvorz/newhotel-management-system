import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useState, type FormEvent } from 'react'
import { api, unwrap } from '../api/client.ts'
import { describe } from '../api/failure.ts'
import { Button, Field } from '../ui/controls.tsx'
import { Message, type Said } from '../ui/Message.tsx'
import { photoUrl, type Hotel } from './forms.ts'
import { TIMEOUT_MS } from './queries.ts'

const frame = 'h-28 w-full rounded-xl bg-slate-200 object-cover'

/** The API can add a photo but not remove one, so a link is tried out first. */
export function Photos({ hotel }: { hotel: Hotel }) {
  const queryClient = useQueryClient()
  const [link, setLink] = useState('')
  const [problem, setProblem] = useState<string>()
  const [preview, setPreview] = useState<{ url: string; loaded: boolean } | null>(null)
  const [said, setSaid] = useState<Said | null>(null)

  const add = useMutation({
    // The backend keeps a set: the same link sent twice is there once.
    mutationFn: (url: string) => unwrap(api.POST('/api/v1/hotels/{id}/images', { params: { path: { id: hotel.id }, query: { url } }, signal: AbortSignal.timeout(TIMEOUT_MS) })),
    onSuccess: () => {
      setLink('')
      setPreview(null)
      setSaid({ text: 'The photo has been added.' })
      void queryClient.invalidateQueries({ queryKey: ['manage'] })
      void queryClient.invalidateQueries({ queryKey: ['hotels', hotel.id] })
    },
  })

  function submit(event: FormEvent) {
    event.preventDefault()
    setSaid(null)
    add.reset()
    const url = photoUrl(link)
    const wrong = !url ? 'Enter an address that starts with https://' : hotel.imageUrls.includes(url) ? 'This photo is already there.' : undefined
    setProblem(wrong)
    setPreview(url && !wrong ? { url, loaded: false } : null)
  }

  return (
    <section aria-labelledby="photos" className="rounded-2xl bg-white p-5 shadow-sm ring-1 ring-slate-200">
      <h2 id="photos" className="mb-3 text-lg font-semibold text-navy-900">
        Photos
      </h2>
      <Message said={said} />
      {hotel.imageUrls.length === 0 ? (
        <p className="text-sm text-slate-600">No photos yet.</p>
      ) : (
        <ul className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          {hotel.imageUrls.map((url, i) => (
            <li key={url}>
              <img src={url} alt={`The hotel, number ${i + 1}`} loading="lazy" decoding="async" className={frame} />
            </li>
          ))}
        </ul>
      )}
      <form noValidate onSubmit={submit} className="mt-4">
        <Field
          id="photo"
          label="Link to a photo"
          type="url"
          placeholder="https://"
          value={link}
          error={problem}
          hint="A photo can't be removed again, so you see it first."
          onChange={(e) => {
            setLink(e.target.value)
            setPreview(null)
            setProblem(undefined)
          }}
        />
        {!preview && (
          <Button type="submit" variant="secondary" className="mt-3">
            Show preview
          </Button>
        )}
      </form>
      {preview && (
        <div className="mt-4">
          <img
            src={preview.url}
            alt="Preview"
            referrerPolicy="no-referrer"
            className={`${frame} max-w-xs`}
            onLoad={() => setPreview({ ...preview, loaded: true })}
            onError={() => {
              setPreview(null)
              setProblem('There is no photo at this address, or its site does not let others show it.')
            }}
          />
          <p role="status" className="mt-2 text-sm text-slate-600">
            {preview.loaded ? 'Guests will see this photo.' : 'Loading the photo…'}
          </p>
          <p role="alert" className="mt-2 text-sm text-red-700 empty:hidden">
            {add.error && describe(add.error)}
          </p>
          <Button className="mt-3" disabled={!preview.loaded || add.isPending} onClick={() => add.mutate(preview.url)}>
            {add.isPending ? 'Adding…' : 'Add photo'}
          </Button>
        </div>
      )}
    </section>
  )
}
