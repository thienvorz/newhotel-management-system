import { useState } from 'react'

const COLORS = ['from-navy-700 to-navy-900', 'from-sky-700 to-navy-900', 'from-orange-600 to-navy-900', 'from-teal-700 to-navy-900']

/** The hotel's photo, or a drawing if it has none or it doesn't load. */
export function HotelImage({ id, url, className = '' }: { id: number; url: string | undefined; className?: string }) {
  const [broken, setBroken] = useState<string>()
  if (url && url !== broken) {
    return <img src={url} alt="" loading="lazy" decoding="async" onError={() => setBroken(url)} className={`object-cover ${className}`} />
  }
  return (
    <div aria-hidden="true" className={`flex items-end justify-center overflow-hidden bg-linear-to-br ${COLORS[id % COLORS.length]} ${className}`}>
      <svg viewBox="0 0 200 110" className="h-4/5 max-w-full" fill="white">
        <path opacity=".18" d="M0 110V62h34v48zM166 110V50h34v60z" />
        <path opacity=".3" d="M40 110V40h40v70zM124 110V34h38v76z" />
        <path opacity=".85" d="M74 110V14h56v96h-20V90H94v20z" />
        <path fill="#0b2347" opacity=".55" d="M84 26h10v10H84zm26 0h10v10h-10zM84 46h10v10H84zm26 0h10v10h-10zM84 66h10v10H84zm26 0h10v10h-10z" />
      </svg>
    </div>
  )
}
