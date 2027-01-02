import type { ComponentProps, ReactNode } from 'react'

const BUTTON = {
  primary: 'bg-orange-400 text-navy-950 hover:bg-orange-300 font-semibold',
  secondary: 'bg-white text-navy-800 ring-1 ring-inset ring-navy-200 hover:bg-navy-50 font-medium',
}

export const buttonClass = (variant: keyof typeof BUTTON = 'primary') =>
  `inline-flex min-h-11 items-center justify-center gap-2 whitespace-nowrap rounded-xl px-5 text-sm transition-colors disabled:cursor-not-allowed disabled:opacity-60 ${BUTTON[variant]}`

export function Button({ variant, className = '', type = 'button', ...props }: ComponentProps<'button'> & { variant?: keyof typeof BUTTON }) {
  return <button type={type} className={`${buttonClass(variant)} ${className}`} {...props} />
}

export const inputClass =
  'min-h-11 w-full rounded-xl border border-slate-400 bg-white px-3 text-base text-slate-900 placeholder:text-slate-500 aria-invalid:border-red-600 sm:text-sm'

interface FieldProps extends ComponentProps<'input'> {
  id: string
  label: string
  error?: string | undefined
  hint?: string
}

export function Field({ id, label, error, hint, className = '', ...props }: FieldProps) {
  const note = error ?? hint
  return (
    <div className={className}>
      <label htmlFor={id} className="mb-1 block text-sm font-medium text-slate-700">
        {label}
      </label>
      <input id={id} className={inputClass} aria-invalid={error ? true : undefined} aria-describedby={note ? `${id}-note` : undefined} {...props} />
      {note && (
        <p id={`${id}-note`} className={`mt-1 text-sm ${error ? 'text-red-700' : 'text-slate-600'}`}>
          {note}
        </p>
      )}
    </div>
  )
}

interface NoticeProps {
  title: string
  children?: ReactNode
  action?: ReactNode
  /** It is all there is on the page, so it needs the page's heading and title. */
  wholePage?: boolean
}

export function Notice({ title, children, action, wholePage = false }: NoticeProps) {
  const Heading = wholePage ? 'h1' : 'h2'
  return (
    <div className="rounded-2xl bg-white p-8 text-center shadow-sm ring-1 ring-slate-200">
      {wholePage && <title>{`${title} – StayNow`}</title>}
      <Heading className="text-lg font-semibold text-navy-900">{title}</Heading>
      {children && <div className="mx-auto mt-2 max-w-prose text-slate-600">{children}</div>}
      {action && <div className="mt-5">{action}</div>}
    </div>
  )
}

/** The class of a hotel, entered by its manager. What guests think is GuestRating. */
export function HotelClass({ stars }: { stars: number }) {
  if (stars < 1) return null
  return (
    <p className="text-sm text-slate-600">
      <span aria-hidden="true" className="mr-1.5 tracking-tight text-orange-500">
        {'★'.repeat(stars)}
      </span>
      {stars}-star hotel
    </p>
  )
}
