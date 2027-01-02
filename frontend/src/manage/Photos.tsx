import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useLayoutEffect, useRef, useState } from 'react'
import { api, unwrap } from '../api/client.ts'
import { describe, isAnswer } from '../api/failure.ts'
import type { components } from '../api/schema'
import { photoUpload, type HotelPhoto } from '../lib/photos.ts'
import { count } from '../lib/text.ts'
import { Button } from '../ui/controls.tsx'
import { HotelImage } from '../ui/HotelImage.tsx'
import { Message, type Said } from '../ui/Message.tsx'
import { Modal } from '../ui/Modal.tsx'
import { PhotoInput } from '../ui/PhotoInput.tsx'
import type { Hotel } from './forms.ts'
import { hotelQuery, isMissing, readHotel, refreshHotel, TIMEOUT_MS } from './queries.ts'
import { MAX_PHOTOS, uploadAll, type Refused } from './uploads.ts'

type Move = 'earlier' | 'later' | 'cover'

export function Photos({ hotel }: { hotel: Hotel }) {
  const queryClient = useQueryClient()
  const { id, photos } = hotel
  const [said, setSaid] = useState<Said | null>(null)
  const [refused, setRefused] = useState<Refused[]>([])
  const [progress, setProgress] = useState<string>()
  const [removing, setRemoving] = useState<HotelPhoto | null>(null)
  const [moved, setMoved] = useState('')
  const list = useRef<HTMLUListElement>(null)
  /** The order chosen last, while orders are being saved. More clicks may come in meanwhile, and none may get lost. */
  const wanted = useRef<HotelPhoto[] | null>(null)
  const [chosen, setChosen] = useState<HotelPhoto[]>([])
  const focusOn = useRef<{ photo: string; move: Move } | null>(null)

  /** Shows the photos as the server has them now. Answers may arrive in another order than they were sent. */
  const keep = ({ version, photos }: components['schemas']['HotelPhotosResponse']) =>
    queryClient.setQueryData(hotelQuery(id).queryKey, (now) => (now && version > now.photosVersion ? { ...now, photos, photosVersion: version } : now))

  /** After a change whose outcome we don't know. */
  async function reload() {
    const now = await readHotel(id)
    keep({ photos: now.photos, version: now.photosVersion })
    return now
  }

  /** What we know now, which may be newer than what is on the screen. */
  const latest = () => queryClient.getQueryData(hotelQuery(id).queryKey) ?? hotel

  const path = { hotelId: id }
  const upload = useMutation({
    mutationFn: (files: File[]) =>
      uploadAll(
        files,
        MAX_PHOTOS - photos.length,
        async (file) => keep(await unwrap(api.POST('/api/v1/hotels/{hotelId}/photos', { params: { path }, ...photoUpload(file) }))),
        (n) => setProgress(files.length > 1 ? `Uploading photo ${n} of ${files.length}…` : 'Uploading…'),
      ),
    onSuccess: (failed, files) => {
      const added = files.length - failed.length
      setRefused(failed)
      setSaid(added ? { text: `${count(added, 'photo')} added.` } : null)
    },
    onSettled: () => {
      setProgress(undefined)
      void refreshHotel(queryClient, id)
    },
  })

  /** Saves one order and returns the version to go on with, or null if someone else changed the photos. */
  async function saveOrder(version: number, photoIds: string[]) {
    try {
      const saved = await unwrap(api.PUT('/api/v1/hotels/{hotelId}/photos/order', { params: { path }, body: { version, photoIds }, signal: AbortSignal.timeout(TIMEOUT_MS) }))
      keep(saved)
      return saved.version
    } catch (error) {
      if (isAnswer(error) && error.status !== 409) throw error
      const now = await reload()
      if (now.photos.map((photo) => photo.id).join() === photoIds.join()) return now.photosVersion
      if (isAnswer(error)) return null
      throw error
    }
  }

  const reorder = useMutation({
    mutationFn: async () => {
      try {
        let version: number | null = latest().photosVersion
        for (let saved; version !== null && wanted.current && wanted.current !== saved; ) {
          saved = wanted.current
          version = await saveOrder(
            version,
            saved.map((photo) => photo.id),
          )
        }
        return version === null ? 'changed' : 'done'
      } finally {
        wanted.current = null
      }
    },
    onSuccess: (result) => {
      if (result === 'changed') setSaid({ text: 'Someone else changed the photos in the meantime. This is how they are now; please make your change again.', problem: true })
      void refreshHotel(queryClient, id)
    },
    onError: (error) => setSaid({ text: describe(error), problem: true }),
  })

  const remove = useMutation({
    mutationFn: async (photo: HotelPhoto) => {
      try {
        keep(await unwrap(api.DELETE('/api/v1/hotels/{hotelId}/photos/{photoId}', { params: { path: { ...path, photoId: photo.id } }, signal: AbortSignal.timeout(TIMEOUT_MS) })))
      } catch (error) {
        if (isAnswer(error) && !isMissing(error)) throw error
        // Already removed by someone else, or by a request whose answer was lost.
        if ((await reload()).photos.some(({ id }) => id === photo.id)) throw error
      }
    },
    onSuccess: () => {
      setRemoving(null)
      setSaid({ text: 'The photo has been removed.' })
      void refreshHotel(queryClient, id)
    },
  })

  const busy = upload.isPending || reorder.isPending || remove.isPending
  const shown = reorder.isPending ? chosen : photos // at once, without waiting for the answer

  function start() {
    setSaid(null)
    setRefused([])
    setMoved('')
  }

  function move(photo: HotelPhoto, kind: Move) {
    const before = wanted.current ?? latest().photos
    const from = before.findIndex(({ id }) => id === photo.id)
    const to = kind === 'cover' ? 0 : kind === 'earlier' ? from - 1 : from + 1
    if (from < 0 || to < 0 || to >= before.length) return
    start()
    focusOn.current = { photo: photo.id, move: kind }
    setMoved(to === 0 ? 'This photo is the cover now.' : `This photo is now number ${to + 1} of ${before.length}.`)
    const after = before.toSpliced(from, 1).toSpliced(to, 0, photo)
    const saving = wanted.current !== null
    wanted.current = after
    setChosen(after)
    if (!saving) reorder.mutate()
  }

  // Moving an element in the page takes the focus from the button in it, and some buttons are gone after the move.
  const order = shown.map((photo) => photo.id).join()
  useLayoutEffect(() => {
    if (!focusOn.current) return
    const { photo, move } = focusOn.current
    focusOn.current = null
    const buttons = [...(list.current?.querySelectorAll<HTMLButtonElement>(`[data-photo="${photo}"] button:not(:disabled)`) ?? [])]
    ;(buttons.find((button) => button.dataset.move === move) ?? buttons[0])?.focus()
  }, [order])

  return (
    <section aria-labelledby="photos" className="rounded-2xl bg-white p-5 shadow-sm ring-1 ring-slate-200">
      <h2 id="photos" className="text-lg font-semibold text-navy-900">
        Photos
      </h2>
      <p id="photos-note" className="mt-1 mb-4 text-sm text-slate-600">
        {photos.length} of {MAX_PHOTOS}. The first one is the cover, which guests see in the search. JPEG, PNG or WebP, up to 10 MB each. Changes here are saved at once.
      </p>
      <Message said={said} />
      {refused.length > 0 && (
        <div role="alert" className="mb-4 rounded-xl bg-red-50 p-4 text-sm text-red-900 ring-1 ring-red-200">
          <p className="font-semibold">Not added:</p>
          <ul className="mt-1 list-disc space-y-1 pl-5">
            {refused.map(({ name, why }, i) => (
              <li key={i} className="wrap-anywhere">
                <bdi className="font-medium">{name}</bdi>: {why}
              </li>
            ))}
          </ul>
        </div>
      )}
      <p role="status" className="sr-only">
        {moved}
      </p>
      {shown.length === 0 ? (
        <p className="text-sm text-slate-600">No photos yet.</p>
      ) : (
        <ul ref={list} aria-busy={busy} className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {shown.map((photo, i) => (
            <li key={photo.id} data-photo={photo.id} className="overflow-hidden rounded-xl ring-1 ring-slate-200">
              <div className="relative">
                <HotelImage id={id} photo={photo} sizes="(min-width: 640px) 320px, 100vw" alt={`Photo ${i + 1}`} className="h-36 w-full" />
                {i === 0 && <span className="absolute top-2 left-2 rounded-full bg-navy-900 px-3 py-1 text-xs font-semibold text-white">Cover</span>}
              </div>
              <div className="flex flex-wrap gap-2 p-2">
                <MoveButton move="earlier" label={`Move photo ${i + 1} earlier`} disabled={upload.isPending || i === 0} onClick={() => move(photo, 'earlier')}>
                  ←
                </MoveButton>
                <MoveButton move="later" label={`Move photo ${i + 1} later`} disabled={upload.isPending || i === shown.length - 1} onClick={() => move(photo, 'later')}>
                  →
                </MoveButton>
                {i > 0 && (
                  <MoveButton move="cover" label={`Make cover: photo ${i + 1}`} disabled={upload.isPending} onClick={() => move(photo, 'cover')}>
                    Make cover
                  </MoveButton>
                )}
                <Button
                  variant="secondary"
                  className="px-3!"
                  aria-haspopup="dialog"
                  aria-label={`Remove photo ${i + 1}`}
                  onClick={() => {
                    start()
                    remove.reset()
                    setRemoving(photo)
                  }}
                >
                  Remove
                </Button>
              </div>
            </li>
          ))}
        </ul>
      )}
      <div className="mt-4">
        <PhotoInput
          id="photo"
          label={progress ?? 'Add photos'}
          note="photos-note"
          multiple
          disabled={busy || photos.length >= MAX_PHOTOS}
          onChoose={(files) => {
            start()
            upload.mutate(files)
          }}
        />
        <p role="status" className="sr-only">
          {progress}
        </p>
      </div>
      {removing && <RemoveDialog hotelId={id} photo={removing} busy={remove.isPending} waiting={reorder.isPending} error={remove.error} onRemove={() => remove.mutate(removing)} onClose={() => setRemoving(null)} />}
    </section>
  )
}

interface MoveButtonProps {
  move: Move
  label: string
  disabled?: boolean
  onClick: () => void
  children: string
}

const MoveButton = ({ move, label, ...props }: MoveButtonProps) => <Button variant="secondary" className="px-3!" data-move={move} aria-label={label} {...props} />

interface RemoveDialogProps {
  hotelId: number
  photo: HotelPhoto
  busy: boolean
  /** The order is still being saved. */
  waiting: boolean
  error: Error | null
  onRemove: () => void
  onClose: () => void
}

function RemoveDialog({ hotelId, photo, busy, waiting, error, onRemove, onClose }: RemoveDialogProps) {
  const dialog = useRef<HTMLDialogElement>(null)
  return (
    <Modal ref={dialog} title="Remove this photo?" onClose={onClose}>
      <HotelImage id={hotelId} photo={photo} sizes="460px" className="mt-3 h-48 w-full rounded-xl" />
      <p className="mt-3 text-slate-700">To get it back, you would have to upload it again.</p>
      <p role="alert" className="mt-3 text-sm text-red-700 empty:hidden">
        {error && describe(error)}
      </p>
      <div className="mt-6 flex flex-wrap justify-end gap-3">
        <Button variant="secondary" onClick={() => dialog.current?.close()}>
          Keep it
        </Button>
        <Button disabled={busy || waiting} onClick={onRemove}>
          {busy ? 'Removing…' : 'Remove photo'}
        </Button>
      </div>
    </Modal>
  )
}
