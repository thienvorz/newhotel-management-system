import { Link } from 'react-router'
import { buttonClass } from './controls.tsx'

/** Links to the pages before and after. "page" counts from 0. */
export function Pager({ page, totalPages, link }: { page: number; totalPages: number; link: (page: number) => string }) {
  if (totalPages <= 1) return null
  return (
    <nav aria-label="Pages" className="mt-6 flex items-center justify-between gap-3">
      {page > 0 ? <Link to={link(page - 1)} rel="prev" className={buttonClass('secondary')}>Previous</Link> : <span />}
      <span className="text-sm text-slate-700">
        Page {page + 1} of {totalPages}
      </span>
      {page + 1 < totalPages ? <Link to={link(page + 1)} rel="next" className={buttonClass('secondary')}>Next</Link> : <span />}
    </nav>
  )
}
