import { Children, useEffect, useRef, type ReactNode } from 'react'
import { describe } from '../api/failure.ts'
import { Button } from './controls.tsx'

interface Props {
  query: { hasNextPage: boolean; isFetchingNextPage: boolean; isFetchNextPageError: boolean; error: Error | null; fetchNextPage: () => unknown }
  /** What the list is of, as in "Show more reviews". */
  what: string
  children: ReactNode
  className?: string
}

/** A list with a button for the next part. The focus goes to the first new entry, as the button moves away or disappears. */
export function ShowMore({ query, what, children, className }: Props) {
  const list = useRef<HTMLUListElement>(null)
  const focusFrom = useRef<number | null>(null)
  const entries = Children.toArray(children)
  useEffect(() => {
    if (focusFrom.current === null || entries.length <= focusFrom.current) return
    ;(list.current?.children[focusFrom.current] as HTMLElement | undefined)?.focus()
    focusFrom.current = null
  }, [entries.length])

  return (
    <>
      <ul ref={list} className={className}>
        {entries.map((entry, i) => (
          <li key={(entry as { key?: string }).key ?? i} tabIndex={-1}>
            {entry}
          </li>
        ))}
      </ul>
      <p role="alert" className="text-sm text-red-700 empty:hidden">
        {query.isFetchNextPageError && describe(query.error)}
      </p>
      {query.hasNextPage && (
        <Button
          variant="secondary"
          className="mt-4"
          disabled={query.isFetchingNextPage}
          onClick={() => {
            focusFrom.current = entries.length
            void query.fetchNextPage()
          }}
        >
          {query.isFetchingNextPage ? 'Loading…' : `Show more ${what}`}
        </Button>
      )}
    </>
  )
}
