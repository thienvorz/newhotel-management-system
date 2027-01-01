import { useState } from 'react'

const SIZES = {
  small: { box: 'size-8 text-xs', px: 32, file: 96 },
  large: { box: 'size-32 text-4xl', px: 128, file: 256 },
}

/** First letters of the first and the last word. */
export function initials(name: string): string {
  const words = name.trim().split(/\s+/)
  const first = ([letter = '']: string) => letter.toUpperCase()
  return first(words[0] ?? '') + (words.length > 1 ? first(words.at(-1) ?? '') : '')
}

interface Props {
  name: string
  photoId: string | null | undefined
  size: keyof typeof SIZES
}

/** Someone's photo, or their initials if there is none or it doesn't load. Show the name next to it. */
export function Avatar({ name, photoId, size }: Props) {
  const [broken, setBroken] = useState<string>()
  const { box, px, file } = SIZES[size]
  if (photoId && photoId !== broken) {
    return (
      <img
        src={`/api/v1/images/${photoId}/${file}.jpg`}
        alt=""
        width={px}
        height={px}
        onError={() => setBroken(photoId)}
        className={`shrink-0 rounded-full bg-navy-100 object-cover ${box}`}
      />
    )
  }
  return (
    <span aria-hidden="true" className={`inline-flex shrink-0 items-center justify-center rounded-full bg-navy-100 font-semibold text-navy-900 ${box}`}>
      {initials(name)}
    </span>
  )
}
