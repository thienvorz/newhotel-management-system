import { useEffect, useRef } from 'react'

export interface Said {
  text: string
  problem?: boolean
}

/** What came of an action. Takes the focus, as the button that was pressed is often gone afterwards. */
export function Message({ said }: { said: Said | null }) {
  const ref = useRef<HTMLParagraphElement>(null)
  useEffect(() => {
    if (said) ref.current?.focus()
  }, [said])
  if (!said) return null
  return (
    <p
      ref={ref}
      tabIndex={-1}
      role={said.problem ? 'alert' : 'status'}
      className={`mb-4 rounded-xl p-4 text-sm wrap-break-word ring-1 ${said.problem ? 'bg-red-50 text-red-900 ring-red-200' : 'bg-green-50 text-green-900 ring-green-200'}`}
    >
      {said.text}
    </p>
  )
}
