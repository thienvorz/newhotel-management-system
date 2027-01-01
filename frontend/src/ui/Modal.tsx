import { useEffect, useId, type ReactNode, type RefObject } from 'react'

interface Props {
  ref: RefObject<HTMLDialogElement | null>
  title: string
  children: ReactNode
  /** Also called when Esc is pressed. Remove the component then. */
  onClose: () => void
}

/** A dialog that is open for as long as it is rendered. Close it with ref.current.close(), so that the focus goes back to where it was. */
export function Modal({ ref, title, children, onClose }: Props) {
  const id = useId()
  useEffect(() => {
    if (!ref.current?.open) ref.current?.showModal()
  }, [ref])
  return (
    <dialog ref={ref} aria-labelledby={id} onClose={onClose} className="m-auto max-h-[90dvh] w-[calc(100vw-2rem)] max-w-lg overflow-y-auto rounded-2xl bg-white p-6 shadow-xl">
      <h2 id={id} className="text-lg font-semibold wrap-break-word text-navy-900">
        {title}
      </h2>
      {children}
    </dialog>
  )
}
