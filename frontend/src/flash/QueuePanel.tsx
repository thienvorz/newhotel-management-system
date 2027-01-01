import { useQuery } from '@tanstack/react-query'
import { useState, type FormEvent, type ReactNode } from 'react'
import { Link, Navigate } from 'react-router'
import type { Gateway } from '../booking/intents.ts'
import { PaymentFields } from '../booking/PaymentFields.tsx'
import { formatMoney } from '../lib/money.ts'
import { count } from '../lib/text.ts'
import { Button, buttonClass } from '../ui/controls.tsx'
import type { Order } from './buy.ts'
import { formatLeft, secondsUntil, useTimed } from './clock.ts'
import { saleQuery } from './queries.ts'
import type { Loss, State } from './queue.ts'
import { LOBBY_MS, phaseOf, totalOf, type Sale } from './sale.ts'
import { useQueue } from './useQueue.ts'

const REFRESH_MS = 15_000

const otherSales = (
  <Link to="/flash-sales" className={buttonClass('secondary')}>
    See all flash sales
  </Link>
)

/** "title" is read out whenever it changes; what counts down or moves every few seconds is not. */
function Panel({ title, color = 'bg-white ring-slate-200', children }: { title: string; color?: string; children?: ReactNode }) {
  return (
    <section className={`rounded-2xl p-6 shadow-sm ring-1 ${color}`}>
      <div role="status">
        <h2 className="text-xl font-bold text-navy-900">{title}</h2>
      </div>
      {children && <div className="mt-3 space-y-4">{children}</div>}
    </section>
  )
}

function Countdown({ until, label }: { until: number; label: string }) {
  const left = useTimed((now) => formatLeft(secondsUntil(until, now)))
  return (
    <p role="timer">
      <span className="block text-sm text-slate-700">{label}</span>
      <span className="text-4xl font-bold text-navy-900 tabular-nums">{left}</span>
    </p>
  )
}

/** The sale as seen from outside the queue, with what can be done about it. */
export function SaleStatus({ sale, action }: { sale: Sale; action: ReactNode }) {
  // Only here: those waiting in the queue get what they need from the queue, which spares the database.
  useQuery({ ...saleQuery(sale.id), refetchInterval: REFRESH_MS })
  const phase = useTimed((now) => phaseOf(sale, now))
  switch (phase) {
    case 'soon':
      return (
        <Panel title="This sale has not opened yet">
          <Countdown until={sale.opens} label="Opens in" />
          <p>The queue opens {LOBBY_MS / 60_000} minutes earlier. Everyone in it when the sale opens gets a place at random, so there is no need to be the first.</p>
        </Panel>
      )
    case 'lobby':
      return (
        <Panel title="The sale opens soon">
          <Countdown until={sale.opens} label="Opens in" />
          <p>Join the queue now. Places are drawn at random when the sale opens, so joining a minute earlier or later makes no difference.</p>
          {action}
        </Panel>
      )
    case 'open':
      return (
        <Panel title={sale.roomsLeft > 0 ? `The sale is open, ${count(sale.roomsLeft, 'room')} left` : 'All rooms are taken for now'}>
          <Countdown until={sale.closes} label="Ends in" />
          {sale.roomsLeft === 0 && <p>A room comes back whenever a payment fails or a booking is cancelled. If you join the queue, it can be yours.</p>}
          {action}
        </Panel>
      )
    case 'over':
      return <Over />
  }
}

const Over = () => (
  <Panel title="This sale is over" color="bg-slate-100 ring-slate-300">
    <p>You were not charged for anything you did not get a booking for.</p>
    {otherSales}
  </Panel>
)

const LOSSES: Record<Loss, { title: string; text: string }> = {
  'place-lost': {
    title: 'You lost your place in the queue',
    text: 'Your turn came while this page was closed, asleep or offline, so it went to the next person.',
  },
  'turn-passed': {
    title: 'Your time to buy is over',
    text: 'The room was offered to the next person. You have no booking from this turn and were not charged.',
  },
  unpaid: {
    title: 'Your booking from this sale was cancelled',
    text: 'It was not paid, or you cancelled it. The room is no longer held for you.',
  },
}

const Alert = ({ children }: { children: ReactNode }) => (
  <div role="alert" className="rounded-xl bg-orange-50 p-4 text-sm text-slate-800 ring-1 ring-orange-300 empty:hidden">
    {children}
  </div>
)

export function QueuePanel({ email, sale }: { email: string; sale: Sale }) {
  const { state, join, buy } = useQueue(email, sale)
  const { place, failures, problem } = state
  const phase = useTimed((now) => phaseOf(sale, now))

  switch (place.at) {
    case 'loading':
      return (
        <Panel title="Looking for your place in the queue…">
          <Offline state={state} />
        </Panel>
      )
    case 'outside':
    case 'joining': {
      const loss = place.at === 'outside' && place.loss ? LOSSES[place.loss] : null
      const joining = place.at === 'joining'
      return (
        <div className="space-y-4">
          <Alert>
            {loss && (
              <>
                <strong className="block text-base">{loss.title}</strong>
                {loss.text}
                {phase === 'open' && ' You can join again, at the back of the queue.'}
              </>
            )}
            {problem === 'not-joined' && "We couldn't add you to the queue. Please try again. If you already had a place, you still have it."}
          </Alert>
          <SaleStatus
            sale={sale}
            action={
              <Button disabled={joining} onClick={() => void join()}>
                {joining ? 'Joining…' : loss ? 'Join the queue again' : 'Join the queue'}
              </Button>
            }
          />
        </div>
      )
    }
    case 'lobby':
      return (
        <Panel title="You are in the waiting room" color="bg-navy-50 ring-navy-200">
          <title>{`Waiting room: ${sale.name} – StayNow`}</title>
          <Countdown until={place.opensAt} label="The sale opens in" />
          <p>Places are drawn at random at that moment. You don't have to do anything until then.</p>
          <Offline state={state} />
          <StayHere />
        </Panel>
      )
    case 'waiting':
      return (
        <Panel title={place.ahead === 0 ? 'You are next' : 'You are in the queue'} color="bg-navy-50 ring-navy-200">
          <title>{`${place.ahead === 0 ? 'You are next' : `${place.ahead.toLocaleString('en-US')} ahead of you`}: ${sale.name} – StayNow`}</title>
          <p>
            <span className="block text-4xl font-bold text-navy-900 tabular-nums">{place.ahead.toLocaleString('en-US')}</span>
            <span className="text-sm text-slate-700">{place.ahead === 1 ? 'person' : 'people'} ahead of you</span>
          </p>
          {place.roomsLeft !== null && (
            <p>
              {place.roomsLeft === 0
                ? 'All rooms are taken for now. If a payment fails, the room goes to the next in the queue, so it can be worth waiting.'
                : place.ahead >= place.roomsLeft
                  ? `${count(place.roomsLeft, 'room')} left, fewer than people ahead of you. You get one if enough of them don't buy.`
                  : `${count(place.roomsLeft, 'room')} left.`}
            </p>
          )}
          <Offline state={state} />
          <StayHere />
        </Panel>
      )
    case 'admitted':
    case 'buying':
      return (
        <Purchase
          sale={sale}
          turnEndsAt={place.turnEndsAt}
          buying={place.at === 'buying'}
          note={
            place.at === 'buying' ? (
              failures > 0 && 'We lost the connection before we got an answer, and keep asking. You can reload this page: you will not get two rooms.'
            ) : problem === 'refused' ? (
              <>
                <strong>Your booking was not made and you were not charged.</strong> There may be no free room at this moment. You can try again until your
                time is over.
              </>
            ) : problem === 'not-sent' ? (
              "We can't reach the server, so nothing was sent. Please try again."
            ) : (
              failures > 0 && "We can't reach the server at the moment. Your time keeps running."
            )
          }
          onBuy={buy}
        />
      )
    case 'bought':
      if (place.justNow) return <Navigate to={`/my-bookings/${place.bookingId}`} />
      return (
        <Panel title="You already have a room from this sale" color="bg-green-50 ring-green-300">
          <p>Each customer can have one. See your booking for its payment and details.</p>
          <Link to={`/my-bookings/${place.bookingId}`} className={buttonClass()}>
            See my booking
          </Link>
        </Panel>
      )
    case 'over':
      return <Over />
  }
}

const Offline = ({ state }: { state: State }) => (
  <Alert>{state.failures > 0 && "We can't reach the server and keep trying. You only lose your place if your turn comes while you are offline."}</Alert>
)

const StayHere = () => (
  <p className="text-sm text-slate-600">
    Keep this page open. You can use other tabs or reload it, but if you close it, you may miss your turn. On a phone, keep it on the screen: a phone can
    stop pages in the background.
  </p>
)

interface PurchaseProps {
  sale: Sale
  turnEndsAt: number | null
  buying: boolean
  note: ReactNode
  onBuy: (order: Order) => Promise<void>
}

function Purchase({ sale, turnEndsAt, buying, note, onBuy }: PurchaseProps) {
  const [guests, setGuests] = useState(1)
  const [gateway, setGateway] = useState<Gateway>('STRIPE')

  function onSubmit(event: FormEvent) {
    event.preventDefault()
    void onBuy({ guests, gateway })
  }

  return (
    <Panel title={buying ? 'Booking your room…' : "It's your turn!"} color="bg-white ring-2 ring-orange-400">
      <title>{`${buying ? 'Booking your room…' : 'Your turn!'} ${sale.name} – StayNow`}</title>
      {turnEndsAt !== null && !buying && <Countdown until={turnEndsAt} label="A room is kept for you for" />}
      <Alert>{note}</Alert>
      {/* After a reload we only know that an order is on its way, not what the form said. */}
      {turnEndsAt !== null && (
        <form onSubmit={onSubmit} className="space-y-6">
          <PaymentFields capacity={sale.capacity} guests={guests} gateway={gateway} disabled={buying} onGuests={setGuests} onGateway={setGateway} />
          <Button type="submit" className="w-full sm:w-auto" disabled={buying}>
            {buying ? 'Booking…' : `Confirm and pay ${formatMoney(totalOf(sale))}`}
          </Button>
        </form>
      )}
    </Panel>
  )
}
