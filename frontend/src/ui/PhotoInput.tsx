import type { ChangeEvent } from 'react'
import { PHOTO_TYPES } from '../lib/photos.ts'
import { buttonClass } from './controls.tsx'

interface Props {
  id: string
  label: string
  /** The id of a text about which photos are fine. */
  note: string
  multiple?: boolean
  disabled: boolean
  onChoose: (files: File[]) => void
}

/** Looks like a button and opens the browser's file dialog. */
export function PhotoInput({ id, label, note, multiple, disabled, onChoose }: Props) {
  function choose(event: ChangeEvent<HTMLInputElement>) {
    const files = [...(event.target.files ?? [])]
    event.target.value = '' // so that choosing the same file again is noticed
    if (files.length) onChoose(files)
  }
  return (
    <div>
      <input id={id} type="file" accept={PHOTO_TYPES.join()} multiple={multiple} className="peer sr-only" onChange={choose} disabled={disabled} aria-describedby={note} />
      <label
        htmlFor={id}
        className={`${buttonClass('secondary')} cursor-pointer peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-disabled:cursor-not-allowed peer-disabled:opacity-60`}
      >
        {label}
      </label>
    </div>
  )
}
