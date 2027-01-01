import { useState } from 'react'
import { explainUpload, photoProblem } from '../lib/photos.ts'
import { Avatar } from '../ui/Avatar.tsx'
import { Button } from '../ui/controls.tsx'
import { Message, type Said } from '../ui/Message.tsx'
import { PhotoInput } from '../ui/PhotoInput.tsx'
import { useSavePhoto, type Profile } from './queries.ts'
import { Section } from './Section.tsx'

export function Photo({ email, profile }: { email: string; profile: Profile }) {
  const [said, setSaid] = useState<Said | null>(null)
  const save = useSavePhoto(email)

  function send(file: File | null) {
    setSaid(null)
    save.mutate(file, {
      onSuccess: () => setSaid({ text: file ? 'Your photo has been saved.' : 'Your photo has been removed.' }),
      onError: (error) => setSaid({ text: explainUpload(error), problem: true }),
    })
  }

  function choose(file: File) {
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
            <PhotoInput
              id="photo"
              label={save.isPending ? 'Saving…' : profile.photoId ? 'Choose another photo' : 'Choose a photo'}
              note="photo-note"
              disabled={save.isPending}
              onChoose={([file]) => file && choose(file)}
            />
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
