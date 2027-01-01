import { useState } from 'react'
import type { HotelPhoto } from '../lib/photos.ts'

const COLORS = ['from-navy-700 to-navy-900', 'from-sky-700 to-navy-900', 'from-orange-600 to-navy-900', 'from-teal-700 to-navy-900']
const address = (photo: HotelPhoto, width: number) => `/api/v1/images/${photo.id}/${width}.jpg`

interface Props {
  /** Of the hotel; chooses the color of the drawing. */
  id: number
  photo: HotelPhoto | null | undefined
  /** How wide it is shown, as in the "sizes" attribute. The browser picks a file by it before it knows the layout. */
  sizes: string
  alt?: string
  /** It is what the page is about, so it is not put off until the visitor scrolls. */
  important?: boolean
  className?: string
}

/** A hotel's photo, or a drawing if there is none or it doesn't load. */
export function HotelImage({ id, photo, sizes, alt = '', important = false, className = '' }: Props) {
  const [broken, setBroken] = useState<string>()
  if (photo && photo.id !== broken) {
    return (
      <img
        key={photo.id} // or the last photo stays until the next has loaded
        // "src" comes last: Safari starts loading it as soon as it is set.
        sizes={sizes}
        srcSet={photo.widths.map((width) => `${address(photo, width)} ${width}w`).join(', ')}
        src={address(photo, photo.width)}
        alt={alt}
        loading={important ? 'eager' : 'lazy'}
        fetchPriority={important ? 'high' : 'auto'}
        decoding="async"
        onError={() => setBroken(photo.id)}
        className={`object-cover ${className}`}
      />
    )
  }
  return (
    <div
      {...(alt ? { role: 'img', 'aria-label': `${alt}, which could not be loaded` } : { 'aria-hidden': true })}
      className={`flex items-end justify-center overflow-hidden bg-linear-to-br ${COLORS[id % COLORS.length]} ${className}`}
    >
      <svg viewBox="0 0 200 110" className="h-4/5 max-w-full" fill="white">
        <path opacity=".18" d="M0 110V62h34v48zM166 110V50h34v60z" />
        <path opacity=".3" d="M40 110V40h40v70zM124 110V34h38v76z" />
        <path opacity=".85" d="M74 110V14h56v96h-20V90H94v20z" />
        <path fill="#0b2347" opacity=".55" d="M84 26h10v10H84zm26 0h10v10h-10zM84 46h10v10H84zm26 0h10v10h-10zM84 66h10v10H84zm26 0h10v10h-10z" />
      </svg>
    </div>
  )
}
