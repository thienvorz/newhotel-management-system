import { useMutation } from '@tanstack/react-query'
import type { ReactNode } from 'react'
import { describe } from '../api/failure.ts'
import { Button, Notice } from '../ui/controls.tsx'
import type { Sent, sentOnce } from './sentOnce.ts'

interface Props<D extends object> {
  title: string
  drafts: ReturnType<typeof sentOnce<D>>
  draftKey: string
  onSettled: (outcome: Sent<D> | null) => void
  children: ReactNode
}

/** Something was sent and no answer came. Only the manager can say whether to send it again. */
export function Unfinished<D extends object>({ title, drafts, draftKey, onSettled, children }: Props<D>) {
  const settle = useMutation({
    mutationFn: async (what: 'check' | 'sendAgain' | 'forget') => {
      if (what !== 'forget') return drafts[what](draftKey)
      await drafts.forget(draftKey)
      return null
    },
    onSuccess: onSettled,
  })
  return (
    <Notice
      title={title}
      action={
        <div className="flex flex-wrap justify-center gap-3">
          <Button disabled={settle.isPending} onClick={() => settle.mutate('check')}>
            Look again
          </Button>
          <Button variant="secondary" disabled={settle.isPending} onClick={() => settle.mutate('sendAgain')}>
            Send it again
          </Button>
          <Button variant="secondary" disabled={settle.isPending} onClick={() => settle.mutate('forget')}>
            Forget it
          </Button>
        </div>
      }
    >
      {children}
      <p role="status" className="mt-3 text-sm font-medium">
        {settle.isPending ? 'One moment…' : settle.error ? describe(settle.error) : settle.data?.kind === 'unsure' ? 'It is still not there.' : ''}
      </p>
    </Notice>
  )
}
