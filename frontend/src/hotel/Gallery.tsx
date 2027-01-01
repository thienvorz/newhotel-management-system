import { useEffect, useRef, useState } from 'react'
import type { HotelPhoto } from '../lib/photos.ts'
import { Button } from '../ui/controls.tsx'
import { HotelImage } from '../ui/HotelImage.tsx'

interface Props {
  id: number
  name: string
  photos: HotelPhoto[]
}

/** Besides the cover. */
const SMALL = 5

/** The cover and a few small photos. Each opens the large view, which has all of them. */
export function Gallery({ id, name, photos }: Props) {
  const [open, setOpen] = useState<number | null>(null)
  const cover = 'h-52 w-full rounded-3xl sm:h-80'
  if (!photos.length) return <HotelImage id={id} photo={null} sizes="" className={cover} />

  const hidden = photos.length - 1 - SMALL
  const view = (i: number, label = `View photo ${i + 1} of ${photos.length}`) => ({
    type: 'button' as const,
    'aria-haspopup': 'dialog' as const,
    'aria-label': label,
    onClick: () => setOpen(i),
  })
  return (
    <section aria-label="Photos">
      <button {...view(0)} className="block w-full cursor-zoom-in rounded-3xl">
        <HotelImage id={id} photo={photos[0]} sizes="(min-width: 1152px) 1120px, 100vw" important className={cover} />
      </button>
      {photos.length > 1 && (
        <ul className="mt-2 grid grid-cols-5 gap-2">
          {photos.slice(1, 1 + SMALL).map((photo, i) => {
            const more = i === SMALL - 1 && hidden > 0
            return (
              <li key={photo.id}>
                <button {...view(i + 1, more ? `View photo ${i + 2} and ${hidden} more` : undefined)} className="relative block w-full cursor-zoom-in overflow-hidden rounded-xl">
                  <HotelImage id={id} photo={photo} sizes="(min-width: 1152px) 220px, 20vw" className="h-14 w-full sm:h-28" />
                  {more && <span className="absolute inset-0 flex items-center justify-center bg-navy-950/60 font-semibold text-white">+{hidden}</span>}
                </button>
              </li>
            )
          })}
        </ul>
      )}
      {open !== null && <LargeView id={id} name={name} photos={photos} start={open} onClose={() => setOpen(null)} />}
    </section>
  )
}

function LargeView({ id, name, photos, start, onClose }: Props & { start: number; onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null)
  const [shown, setShown] = useState(start)
  const at = Math.min(shown, photos.length - 1) // in case photos were removed meanwhile
  const count = photos.length

  useEffect(() => {
    if (!dialog.current?.open) dialog.current?.showModal()
    const step = (by: number) => setShown((now) => (Math.min(now, count - 1) + by + count) % count)
    const onKey = ({ key }: KeyboardEvent) => {
      if (key === 'ArrowLeft') step(-1)
      if (key === 'ArrowRight') step(1)
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [count])

  const label = `Photo ${at + 1} of ${count}`
  return (
    <dialog
      ref={dialog}
      aria-label={`Photos of ${name}`}
      onClose={onClose}
      className="m-auto max-h-[96dvh] w-[calc(100vw-1rem)] max-w-6xl rounded-2xl bg-navy-950 p-3 text-white backdrop:bg-black/70"
    >
      <HotelImage id={id} photo={photos[at]} sizes="(min-width: 1152px) 1128px, 100vw" alt={`${name}, photo ${at + 1}`} important className="h-[calc(96dvh-6rem)] w-full rounded-xl object-contain!" />
      <div className="mt-3 flex flex-wrap items-center justify-between gap-3">
        <p role="status" className="text-sm">
          {label}
        </p>
        <div className="flex gap-2">
          {count > 1 && (
            <>
              <Button variant="secondary" onClick={() => setShown((at - 1 + count) % count)}>
                Previous
              </Button>
              <Button variant="secondary" onClick={() => setShown((at + 1) % count)}>
                Next
              </Button>
            </>
          )}
          <Button onClick={() => dialog.current?.close()}>Close</Button>
        </div>
      </div>
    </dialog>
  )
}
