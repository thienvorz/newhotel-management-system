import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useState, type FormEvent } from 'react'
import { useSearchParams } from 'react-router'
import { ApiFailure, describe, isAnswer } from '../api/failure.ts'
import type { components } from '../api/schema'
import { newKey } from '../lib/key.ts'
import { formatMoney, pointsValue } from '../lib/money.ts'
import { count } from '../lib/text.ts'
import { HistoryEntry } from '../points/History.tsx'
import { TIERS } from '../points/queries.ts'
import { Button, Field, inputClass, Notice } from '../ui/controls.tsx'
import { Message, type Said } from '../ui/Message.tsx'
import { ShowMore } from '../ui/ShowMore.tsx'
import { adjust, customerHistoryQuery, customerQuery, MAX_ADJUSTMENT, MAX_REASON, type Adjustment } from './points.ts'

type Customer = components['schemas']['CustomerPointsResponse']

const card = 'rounded-2xl bg-white p-5 shadow-sm ring-1 ring-slate-200 sm:p-6'

export function Component() {
  const [params, setParams] = useSearchParams()
  const email = params.get('email')?.trim() ?? ''
  const customer = useQuery({ ...customerQuery(email), enabled: email !== '' })

  function search(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const wanted = new FormData(event.currentTarget).get('email') as string
    if (wanted.trim() === email) void customer.refetch()
    else setParams({ email: wanted.trim() })
  }

  return (
    <>
      <title>Customer points – StayNow</title>
      <h1 className="mb-6 text-2xl font-bold text-navy-900">Customer points</h1>
      <form key={email} onSubmit={search} role="search" className={`${card} mb-6 flex flex-wrap items-end gap-3`}>
        <Field id="email" name="email" label="Customer's email" type="email" required maxLength={255} autoComplete="off" defaultValue={email} className="min-w-0 flex-1 basis-64" />
        <Button type="submit">Find</Button>
      </form>
      {customer.data ? (
        <CustomerPoints key={customer.data.customerId} customer={customer.data} search={email} />
      ) : customer.error ? (
        customer.error instanceof ApiFailure && customer.error.status === 404 ? (
          <Notice title="No customer has this email">Check the spelling. Managers and admins have no points.</Notice>
        ) : (
          <Notice title="We couldn't load this customer" action={<Button onClick={() => void customer.refetch()}>Try again</Button>}>
            {describe(customer.error)}
          </Notice>
        )
      ) : (
        email && <p role="status">Loading…</p>
      )}
    </>
  )
}

function CustomerPoints({ customer, search }: { customer: Customer; search: string }) {
  const { fullName, email, points } = customer
  return (
    <div className="grid items-start gap-6 lg:grid-cols-[1fr_24rem]">
      <div className="space-y-6">
        <section aria-labelledby="customer" className={card}>
          <h2 id="customer" className="text-lg font-semibold wrap-break-word text-navy-900">
            <bdi>{fullName}</bdi>
          </h2>
          <p className="text-sm break-all text-slate-600">{email}</p>
          <p className="mt-4 text-3xl font-bold text-navy-900 tabular-nums">{count(points.balance, 'point')}</p>
          <p className="text-sm text-slate-700">
            Worth {formatMoney(pointsValue(points.balance))} · {TIERS[points.tier]}, {formatMoney(points.paidLately)} paid in 12 months
          </p>
        </section>
        <History customer={customer} search={search} />
      </div>
      <AdjustForm customer={customer} search={search} />
    </div>
  )
}

const EMPTY = { direction: 'add', points: '', reason: '' }

function AdjustForm({ customer, search }: { customer: Customer; search: string }) {
  const queryClient = useQueryClient()
  const [form, setForm] = useState(EMPTY)
  const [checked, setChecked] = useState(false)
  const [said, setSaid] = useState<Said | null>(null)
  // Sent, but without an answer. Only this very adjustment can be sent again, or it might count twice.
  const [unsure, setUnsure] = useState<Adjustment | null>(null)
  const balance = customer.points.balance
  const number = /^\d{1,6}$/.test(form.points.replace(/[\s,]/g, '')) ? Number(form.points.replace(/[\s,]/g, '')) : 0

  const pointsError =
    number < 1 || number > MAX_ADJUSTMENT
      ? `Enter a whole number from 1 to ${MAX_ADJUSTMENT.toLocaleString('en-US')}.`
      : form.direction === 'remove' && number > balance
        ? `This customer has only ${count(balance, 'point')}.`
        : undefined
  const reasonError = form.reason.trim() === '' ? 'Say why. The customer sees this.' : undefined

  const save = useMutation({
    mutationFn: (adjustment: Adjustment) => adjust(customer.customerId, adjustment),
    onSuccess: (points, { points: change }) => {
      setUnsure(null)
      setForm(EMPTY)
      setChecked(false)
      setSaid({ text: `${count(Math.abs(change), 'point')} ${change > 0 ? 'added' : 'taken away'}. The balance is now ${points.balance.toLocaleString('en-US')}.` })
    },
    onError: (error, adjustment) => {
      const answered = isAnswer(error)
      setUnsure(answered ? null : adjustment)
      setSaid({
        problem: true,
        text: !answered
          ? "We got no answer, so we don't know whether this was saved. You can safely try again: it will not count twice."
          : error.status === 409
            ? 'Nothing was changed: the customer has fewer points by now than you wanted to take away.'
            : describe(error),
      })
    },
    onSettled: () => queryClient.invalidateQueries({ queryKey: customerQuery(search).queryKey }),
  })

  function submit(event: FormEvent) {
    event.preventDefault()
    if (save.isPending) return
    setSaid(null)
    if (unsure) return save.mutate(unsure)
    setChecked(true)
    if (pointsError || reasonError) return
    save.mutate({ key: newKey(), points: form.direction === 'add' ? number : -number, reason: form.reason.trim() })
  }

  const locked = save.isPending || unsure !== null
  return (
    <section aria-labelledby="adjust" className={card}>
      <h2 id="adjust" className="mb-4 text-lg font-semibold text-navy-900">
        Change the balance
      </h2>
      <Message said={said} />
      <form noValidate onSubmit={submit} className="space-y-4">
        <fieldset disabled={locked} className="space-y-4">
          <legend className="sr-only">What to change</legend>
          <div role="radiogroup" aria-label="Direction" className="grid grid-cols-2 gap-2">
            {[
              ['add', 'Add'],
              ['remove', 'Take away'],
            ].map(([value, label]) => (
              <label
                key={value}
                className="flex min-h-11 cursor-pointer items-center gap-3 rounded-xl px-4 text-sm font-medium ring-1 ring-slate-300 ring-inset has-checked:bg-navy-50 has-checked:ring-2 has-checked:ring-navy-700"
              >
                <input type="radio" name="direction" checked={form.direction === value} onChange={() => setForm({ ...form, direction: value as string })} className="size-4 accent-navy-700" />
                {label}
              </label>
            ))}
          </div>
          <Field
            id="points"
            label="Points"
            inputMode="numeric"
            autoComplete="off"
            maxLength={8}
            required
            value={form.points}
            onChange={(e) => setForm({ ...form, points: e.target.value })}
            error={checked ? pointsError : undefined}
            hint={number > 0 ? `Worth ${formatMoney(pointsValue(number))}` : '100 points are worth $1'}
          />
          <div>
            <label htmlFor="reason" className="mb-1 block text-sm font-medium text-slate-700">
              Reason
            </label>
            <textarea
              id="reason"
              rows={3}
              maxLength={MAX_REASON}
              required
              className={`${inputClass} py-2`}
              aria-invalid={checked && reasonError ? true : undefined}
              aria-describedby="reason-note"
              value={form.reason}
              onChange={(e) => setForm({ ...form, reason: e.target.value })}
            />
            <p id="reason-note" className={`mt-1 text-sm ${checked && reasonError ? 'text-red-700' : 'text-slate-600'}`}>
              {checked && reasonError ? reasonError : 'The customer sees the reason, but not your name.'}
            </p>
          </div>
        </fieldset>
        <Button type="submit" className="w-full" disabled={save.isPending}>
          {save.isPending ? 'Saving…' : unsure ? 'Try again' : 'Save'}
        </Button>
      </form>
    </section>
  )
}

function History({ customer, search }: { customer: Customer; search: string }) {
  const list = useInfiniteQuery(customerHistoryQuery(search, customer.customerId))
  const entries = list.data?.pages.flatMap(({ content }) => content)
  return (
    <section aria-labelledby="history" className={card}>
      <h2 id="history" className="text-lg font-semibold text-navy-900">
        History
      </h2>
      {!entries ? (
        list.error ? (
          <div className="mt-3">
            <p>We couldn&apos;t load the history. {describe(list.error)}</p>
            <Button variant="secondary" className="mt-3" onClick={() => void list.refetch()}>
              Try again
            </Button>
          </div>
        ) : (
          <p role="status" className="mt-3">Loading…</p>
        )
      ) : entries.length === 0 ? (
        <p className="mt-3 text-slate-700">Nothing yet.</p>
      ) : (
        <ShowMore query={list} what="entries" className="mt-2 divide-y divide-slate-200">
          {entries.map((entry) => (
            <HistoryEntry key={entry.id} entry={entry}>
              {entry.adjustedBy && (
                <p className="text-sm wrap-anywhere text-slate-600">
                  By {entry.adjustedBy} ({entry.adjustedByEmail})
                </p>
              )}
            </HistoryEntry>
          ))}
        </ShowMore>
      )}
    </section>
  )
}
