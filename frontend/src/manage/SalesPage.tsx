import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useRef, useState } from 'react'
import { Link, useLocation, useSearchParams } from 'react-router'
import { describe } from '../api/failure.ts'
import { useTimed } from '../flash/clock.ts'
import { phaseOf, type Phase, type Sale } from '../flash/sale.ts'
import { formatDay, nightsBetween, serverToday } from '../lib/dates.ts'
import { ROOM_TYPES } from '../lib/labels.ts'
import { formatMoney } from '../lib/money.ts'
import { count } from '../lib/text.ts'
import { Button, buttonClass, Notice } from '../ui/controls.tsx'
import { Message, type Said } from '../ui/Message.tsx'
import { Modal } from '../ui/Modal.tsx'
import { Pager } from '../ui/Pager.tsx'
import { periodParams } from './calendar.ts'
import { pageOf } from './filter.ts'
import { HotelFrame } from './HotelFrame.tsx'
import { formatMoment } from './localTime.ts'
import { endSale } from './newSale.ts'
import { salesQuery } from './queries.ts'

const REFRESH_MS = 20_000

export const Component = () => <HotelFrame tab="Flash sales">{(id, hotel) => <Sales hotelId={id} closed={hotel === null} />}</HotelFrame>

const PHASES: Record<Phase, [string, string]> = {
  soon: ['Upcoming', 'bg-navy-100 text-navy-900'],
  lobby: ['Queue is open', 'bg-orange-100 text-orange-900'],
  open: ['On sale', 'bg-green-100 text-green-900'],
  over: ['Ended', 'bg-slate-200 text-slate-800'],
}

function Sales({ hotelId, closed }: { hotelId: number; closed: boolean }) {
  const queryClient = useQueryClient()
  const [params] = useSearchParams()
  const { state } = useLocation() as { state: { created?: boolean } | null }
  const page = pageOf(params)
  const { data, error, refetch, isPlaceholderData } = useQuery({ ...salesQuery(hotelId, page), refetchInterval: REFRESH_MS })
  const [ending, setEnding] = useState<Sale | null>(null)
  const [said, setSaid] = useState<Said | null>(
    state?.created ? { text: 'The flash sale has been created. Its rooms are held for it from now on, and can’t be booked any other way until it ends.' } : null,
  )
  const end = useMutation({
    mutationFn: (sale: Sale) => endSale(hotelId, sale.id),
    onMutate: () => setSaid(null),
    onSuccess: (_, sale) => setSaid({ text: `“${sale.name}” has ended. Rooms that were not sold can be booked as usual again in about a minute.` }),
    onError: (failure) => setSaid({ text: `${describe(failure)} Ending the sale again does no harm.`, problem: true }),
    onSettled: () => {
      setEnding(null)
      void queryClient.invalidateQueries({ queryKey: ['flash-sales'] })
      return queryClient.invalidateQueries({ queryKey: ['manage', hotelId] })
    },
  })

  return (
    <>
      <Message said={said} />
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <p role="status" className="text-sm text-slate-700">
          {data ? count(data.totalElements, 'flash sale') : error ? '' : 'Loading…'}
        </p>
        {!closed && <Link to={`/manage/hotels/${hotelId}/flash-sales/new`} className={buttonClass()}>New flash sale</Link>}
      </div>
      {error && !data ? (
        <Notice title="We couldn't load the flash sales" action={<Button onClick={() => void refetch()}>Try again</Button>}>
          {describe(error)}
        </Notice>
      ) : data?.totalElements === 0 ? (
        <Notice title="No flash sales yet">Sell a few rooms at a special price, for a short time.</Notice>
      ) : data?.sales.length === 0 ? (
        <Notice title="There are not that many pages" action={<Link to="?" className={buttonClass()}>Go to the first page</Link>} />
      ) : (
        <ul aria-busy={isPlaceholderData} className={`space-y-3 ${isPlaceholderData ? 'opacity-50' : ''}`}>
          {data?.sales.map((sale) => (
            <li key={sale.id}>
              <SaleRow sale={sale} closed={closed} busy={end.isPending} onEnd={() => setEnding(sale)} />
            </li>
          ))}
        </ul>
      )}
      {data && <Pager page={page} totalPages={data.sales.length ? data.totalPages : 0} link={(n) => `?page=${n + 1}`} />}
      {ending && <EndDialog sale={ending} busy={end.isPending} onConfirm={() => end.mutate(ending)} onClose={() => setEnding(null)} />}
    </>
  )
}

function SaleRow({ sale, closed, busy, onEnd }: { sale: Sale; closed: boolean; busy: boolean; onEnd: () => void }) {
  const phase = useTimed((now) => phaseOf(sale, now))
  const [label, color] = PHASES[phase]
  const over = phase === 'over'
  const neverOpened = Date.parse(sale.endsAt) <= Date.parse(sale.startsAt)
  return (
    <article className="flex flex-wrap items-center justify-between gap-x-6 gap-y-3 rounded-2xl bg-white p-4 shadow-sm ring-1 ring-slate-200">
      <div className="min-w-0 flex-1 basis-72">
        <h2 className="font-semibold wrap-break-word text-navy-900">
          <bdi>{sale.name}</bdi>
        </h2>
        <p className="text-sm text-slate-700">
          {ROOM_TYPES[sale.roomType]}, sleeps {sale.capacity} · {formatMoney(sale.price)} per night
        </p>
        <p className="text-sm text-slate-700">
          Nights: {formatDay(sale.checkIn)} – {formatDay(sale.checkOut)}
        </p>
        <p className="text-sm text-slate-700">
          {neverOpened ? `Ended before it opened, ${formatMoment(sale.endsAt)}` : `${over ? 'Was on sale' : 'On sale'}: ${formatMoment(sale.startsAt)} – ${formatMoment(sale.endsAt)}`}
        </p>
      </div>
      <div className="flex flex-wrap items-center gap-3">
        {/* After the end, unsold rooms leave the sale and would look as if they had been sold. */}
        <p className="text-sm font-medium text-slate-700">{over ? count(sale.rooms, 'room') : `${sale.roomsLeft} of ${count(sale.rooms, 'room')} left`}</p>
        <span className={`rounded-full px-3 py-1 text-xs font-semibold whitespace-nowrap ${closed && !over ? PHASES.over[1] : color}`}>{closed && !over ? 'Stopped, hotel closed' : label}</span>
        <Link
          to={`/manage/hotels/${sale.hotelId}/calendar${periodParams({ from: sale.checkIn, days: nightsBetween(sale.checkIn, sale.checkOut) > 14 ? 30 : 14 }, serverToday())}`}
          aria-label={`Show ${sale.name} on the calendar`}
          className={buttonClass('secondary')}
        >
          Calendar
        </Link>
        {!over && (
          <Button variant="secondary" disabled={busy} aria-haspopup="dialog" aria-label={`End ${sale.name}`} onClick={onEnd}>
            End sale
          </Button>
        )}
      </div>
    </article>
  )
}

function EndDialog({ sale, busy, onConfirm, onClose }: { sale: Sale; busy: boolean; onConfirm: () => void; onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null)
  const phase = useTimed((now) => phaseOf(sale, now))
  return (
    <Modal ref={dialog} title="End this flash sale now?" onClose={onClose}>
      <p className="mt-2 wrap-break-word text-slate-700">
        “<bdi>{sale.name}</bdi>” {phase === 'open' ? 'is on sale right now.' : phase === 'over' ? 'has already ended.' : `opens ${formatMoment(sale.startsAt)}. It will never open.`}
      </p>
      <ul className="mt-3 list-disc space-y-1 rounded-xl bg-orange-50 p-4 pl-9 text-sm text-orange-950 ring-1 ring-orange-200">
        {phase !== 'soon' && <li>Everyone in the queue loses their place, and those whose turn it is can no longer buy.</li>}
        {phase === 'open' && <li>Rooms already bought stay bought, also those being paid right now.</li>}
        <li>Rooms not sold go back on ordinary sale at their usual price, in about a minute.</li>
      </ul>
      <p className="mt-3 text-slate-700">A sale that has ended can&apos;t be opened again.</p>
      <div className="mt-6 flex flex-wrap justify-end gap-3">
        <Button variant="secondary" onClick={() => dialog.current?.close()}>
          Keep it
        </Button>
        <Button disabled={busy} onClick={onConfirm}>
          {busy ? 'Ending…' : 'End sale now'}
        </Button>
      </div>
    </Modal>
  )
}
