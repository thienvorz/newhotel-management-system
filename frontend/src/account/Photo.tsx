import { useState, type ChangeEvent } from 'react'
import { ApiFailure, describe } from '../api/failure.ts'
import { Avatar } from '../ui/Avatar.tsx'
import { Button, buttonClass } from '../ui/controls.tsx'
import { Message, type Said } from '../ui/Message.tsx'
import { useSavePhoto, type Profile } from './queries.ts'
import { Section } from './Section.tsx'
import { PHOTO_TYPES, photoProblem, TOO_LARGE } from './validate.ts'

function explain(error: Error): string {
  if (error instanceof ApiFailure && error.status === 413) return TOO_LARGE
  if (error instanceof ApiFailure && error.status === 400) return "We can't read this photo. Please choose another JPEG, PNG or WebP photo with at most 50 megapixels."
  return describe(error)
}

export function Photo({ email, profile }: { email: string; profile: Profile }) {
  const [said, setSaid] = useState<Said | null>(null)
  const save = useSavePhoto(email)

  function send(file: File | null) {
    setSaid(null)
    save.mutate(file, {
      onSuccess: () => setSaid({ text: file ? 'Your photo has been saved.' : 'Your photo has been removed.' }),
      onError: (error) => setSaid({ text: explain(error), problem: true }),
    })
  }

  function choose(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0]
    event.target.value = '' // so that choosing the same file again is noticed
    if (!file) return
    const problem = photoProblem(file)
    if (problem) setSaid({ text: problem, problem: true })
    else send(file)
  }

  return (
    <Section title="Photo">
      <Message said={said} />
      <div className="flex flex-wrap items-center gap-6">
        <Avatar name={profile.fullName} photoId={profile.photoId} size="large" />
        <div className="flex-1 basis-64 space-y-3">
          <div className="flex flex-wrap gap-3">
            <div>
              <input id="photo" type="file" accept={PHOTO_TYPES.join()} className="peer sr-only" onChange={choose} disabled={save.isPending} aria-describedby="photo-note" />
              <label
                htmlFor="photo"
                className={`${buttonClass('secondary')} cursor-pointer peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-disabled:cursor-not-allowed peer-disabled:opacity-60`}
              >
                {save.isPending ? 'Saving…' : profile.photoId ? 'Choose another photo' : 'Choose a photo'}
              </label>
            </div>
            {profile.photoId && (
              <Button variant="secondary" disabled={save.isPending} onClick={() => send(null)}>
                Remove photo
              </Button>
            )}
          </div>
          <p id="photo-note" className="text-sm text-slate-600">
            JPEG, PNG or WebP, up to 10 MB. We keep only the picture, not where or when it was taken.
          </p>
        </div>
      </div>
    </Section>
  )
}
