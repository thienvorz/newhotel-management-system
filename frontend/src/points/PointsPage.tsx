import { useInfiniteQuery, useQuery } from '@tanstack/react-query'
import { Link } from 'react-router'
import { describe } from '../api/failure.ts'
import { formatMoney, pointsValue } from '../lib/money.ts'
import { useUser } from '../session/useUser.ts'
import { Button, buttonClass, Notice } from '../ui/controls.tsx'
import { ShowMore } from '../ui/ShowMore.tsx'
import { HistoryEntry } from './History.tsx'
import { historyQuery, pointsQuery, TIERS, type Points } from './queries.ts'

export function Component() {
  const user = useUser()
  return (
    user && (
      <>
        <title>Your points – StayNow</title>
        <h1 className="mb-6 text-2xl font-bold text-navy-900">Your points</h1>
        <PointsPage key={user.email} email={user.email} />
      </>
    )
  )
}

function PointsPage({ email }: { email: string }) {
  const { data, error, refetch } = useQuery(pointsQuery(email))
  if (!data) {
    return error ? (
      <Notice title="We couldn't load your points" action={<Button onClick={() => void refetch()}>Try again</Button>}>
        {describe(error)}
      </Notice>
    ) : (
      <p role="status">Loading…</p>
    )
  }
  return (
    <div className="grid items-start gap-6 md:grid-cols-[1fr_22rem]">
      <div className="space-y-6">
        <Balance points={data} />
        <History email={email} />
      </div>
      <HowItWorks points={data} />
    </div>
  )
}

const card = 'rounded-2xl bg-white p-5 shadow-sm ring-1 ring-slate-200 sm:p-6'

function Balance({ points: { balance, tier, paidLately, nextTier, toNextTier } }: { points: Points }) {
  return (
    <section aria-labelledby="balance" className={card}>
      <h2 id="balance" className="text-sm font-medium text-slate-700">
        Balance
      </h2>
      <p className="mt-1 text-4xl font-bold text-navy-900 tabular-nums">{balance.toLocaleString('en-US')}</p>
      <p className="text-slate-700">worth {formatMoney(pointsValue(balance))} on your next booking</p>
      <div className="mt-5 border-t border-slate-200 pt-4">
        <p>
          Your tier is <strong className="text-navy-900">{TIERS[tier]}</strong>.
        </p>
        {nextTier !== null && toNextTier !== null ? (
          <>
            {/* The sentence below says the same. */}
            <div aria-hidden="true" className="mt-3 h-2 overflow-hidden rounded-full bg-slate-200">
              <div className="h-full rounded-full bg-orange-400" style={{ width: `${(100 * paidLately) / (paidLately + toNextTier)}%` }} />
            </div>
            <p className="mt-2 text-sm text-slate-700">
              {formatMoney(toNextTier)} more to reach {TIERS[nextTier]}. You have paid {formatMoney(paidLately)} for stays that ended in the last 12 months.
            </p>
          </>
        ) : (
          <p className="mt-1 text-sm text-slate-700">It is the highest. You have paid {formatMoney(paidLately)} for stays that ended in the last 12 months.</p>
        )}
      </div>
    </section>
  )
}

const HowItWorks = ({ points: { tiers, tier: mine, maxPercent } }: { points: Points }) => (
  <section aria-labelledby="how" className={card}>
    <h2 id="how" className="text-lg font-semibold text-navy-900">
      How it works
    </h2>
    <table className="mt-3 w-full text-left text-sm">
      <caption className="sr-only">Tiers</caption>
      <thead className="text-slate-600">
        <tr>
          <th scope="col" className="py-2 font-medium">Tier</th>
          <th scope="col" className="py-2 font-medium">Paid in 12 months</th>
          <th scope="col" className="py-2 text-right font-medium">Points per $1</th>
        </tr>
      </thead>
      <tbody className="divide-y divide-slate-200 border-t border-slate-200">
        {tiers.map(({ tier, paidFrom, pointsPerDollar }) => (
          <tr key={tier} className={tier === mine ? 'font-semibold text-navy-900' : ''}>
            <th scope="row" className="py-2 font-[inherit]">
              {TIERS[tier]}
              {tier === mine && ' (you)'}
            </th>
            <td className="py-2">{paidFrom === 0 ? 'Any amount' : `From ${formatMoney(paidFrom)}`}</td>
            <td className="py-2 text-right">{pointsPerDollar}</td>
          </tr>
        ))}
      </tbody>
    </table>
    <ul className="mt-4 list-disc space-y-1 pl-5 text-sm text-slate-700">
      <li>100 points are worth $1. They can pay for up to {maxPercent}% of a booking, except in flash sales.</li>
      <li>You earn points at check-out, on the money you paid and not on the part paid with points.</li>
      <li>If a booking is cancelled, the points you used for it come back.</li>
      <li>Points don&apos;t expire.</li>
    </ul>
  </section>
)

function History({ email }: { email: string }) {
  const list = useInfiniteQuery(historyQuery(email))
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
        <div className="mt-3 space-y-4">
          <p className="text-slate-700">Nothing yet. Your first points come when you check out of your first stay.</p>
          <Link to="/hotels" className={buttonClass()}>
            Find a room
          </Link>
        </div>
      ) : (
        <ShowMore query={list} what="entries" className="mt-2 divide-y divide-slate-200">
          {entries.map((entry) => (
            <HistoryEntry
              key={entry.id}
              entry={entry}
              booking={(id) => (
                <Link to={`/my-bookings/${id}`} className="font-medium text-navy-700 underline">
                  Booking #{id}
                </Link>
              )}
            />
          ))}
        </ShowMore>
      )}
    </section>
  )
}
