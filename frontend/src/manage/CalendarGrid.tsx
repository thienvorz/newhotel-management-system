import { defaultRangeExtractor, useVirtualizer, type Range } from '@tanstack/react-virtual'
import { useEffect, useRef, useState, type KeyboardEvent } from 'react'
import type { Day } from '../lib/dates.ts'
import { formatDay, localDate } from '../lib/dates.ts'
import { ROOM_STATUS, ROOM_TYPES } from '../lib/labels.ts'
import { isHeld, moveTo, nightLabel, roomLabel, type Block, type Position, type Row, type Span } from './calendar.ts'

const HEAD = 52
const ROOM = 104
const ROW = 44
const COLUMN = 44

const weekday = new Intl.DateTimeFormat('en-US', { weekday: 'short' })
const dayMonth = new Intl.DateTimeFormat('en-US', { day: 'numeric', month: 'short' })

export const HELD = 'border border-dashed border-orange-700 bg-orange-100 text-orange-950'
export const LOOKS: Partial<Record<NonNullable<Block['reservationStatus']>, string>> = {
  PAYMENT_PENDING: 'border border-navy-600 bg-white text-navy-900',
  CONFIRMED: 'bg-navy-700 text-white',
  CHECKED_IN: 'bg-green-800 text-white',
  CHECKED_OUT: 'bg-slate-500 text-white',
}
const lookOf = (block: Block) => (isHeld(block) ? HELD : ((block.reservationStatus && LOOKS[block.reservationStatus]) ?? 'bg-navy-700 text-white'))

/** What is in view, and always the cell with the focus: if it were removed, the keyboard would lose its place. */
const withActive = (active: number) => (range: Range) => [...new Set([...defaultRangeExtractor(range), active])].sort((a, b) => a - b)

interface Props {
  rows: Row[]
  days: Day[]
  today: Day
  onOpen: (span: Span, row: Row) => void
}

/**
 * Rooms down, nights across. Only what is in view is in the page, so the numbers of rows and columns
 * are spelled out for screen readers, and each cell says all about itself. One cell at a time can be
 * reached with Tab; the arrow keys move from there. Give it a key that changes with the days.
 */
export function CalendarGrid({ rows, days, today, onOpen }: Props) {
  const scroller = useRef<HTMLDivElement>(null)
  const grid = useRef<HTMLDivElement>(null)
  const moved = useRef(false)
  const [position, setPosition] = useState<Position>({ row: 0, night: 0 })
  const active = { row: Math.min(position.row, rows.length - 1), night: position.night } // a room may be gone after a refresh

  // eslint-disable-next-line react-hooks/incompatible-library -- only matters to the React Compiler, which is not used here
  const rooms = useVirtualizer({
    count: rows.length,
    getScrollElement: () => scroller.current,
    estimateSize: () => ROW,
    overscan: 4,
    rangeExtractor: withActive(active.row),
  })
  const nights = useVirtualizer({
    horizontal: true,
    count: days.length,
    getScrollElement: () => scroller.current,
    estimateSize: () => COLUMN,
    overscan: 4,
    rangeExtractor: withActive(active.night),
  })
  const columns = nights.getVirtualItems()
  const inView = (span: Span) => columns.some(({ index }) => index >= span.first && index <= span.last)

  // Runs once the cell is in the page. Scrolls the page too: the box may be partly below the screen.
  useEffect(() => {
    if (!moved.current) return
    moved.current = false
    const cell = grid.current?.querySelector<HTMLElement>('[role=gridcell][tabindex="0"]')
    cell?.focus({ preventScroll: true })
    cell?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
  }, [position])

  function onKeyDown(event: KeyboardEvent, row: Row, night: number) {
    const span = row.nights[night]
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault()
      if (span) onOpen(span, row)
      return
    }
    const pageRows = Math.max(1, Math.floor(((scroller.current?.clientHeight ?? 0) - HEAD) / ROW) - 1)
    const next = event.altKey || event.metaKey ? null : moveTo(event.key, event.ctrlKey, active, rows.length, days.length, pageRows)
    if (!next) return
    event.preventDefault()
    moved.current = true
    setPosition(next)
  }

  return (
    <div
      ref={scroller}
      className="max-h-[70dvh] overflow-auto rounded-2xl bg-white shadow-sm ring-1 ring-slate-200"
      style={{ scrollPaddingTop: HEAD, scrollPaddingLeft: ROOM }} // what the heading and the room column cover
    >
      <div
        ref={grid}
        role="grid"
        aria-label="Rooms and nights"
        aria-describedby="calendar-help"
        aria-rowcount={rows.length + 1}
        aria-colcount={days.length + 1}
        className="relative"
        style={{ width: ROOM + nights.getTotalSize(), height: HEAD + rooms.getTotalSize() }}
      >
        <div role="row" aria-rowindex={1} className="sticky top-0 z-20 border-b border-slate-300 bg-white" style={{ height: HEAD }}>
          <div role="columnheader" aria-colindex={1} className="sticky left-0 z-10 flex h-full items-end border-r border-slate-300 bg-white p-2 text-xs font-semibold text-slate-700" style={{ width: ROOM }}>
            Room
          </div>
          {columns.map(({ index, start }) => {
            const day = days[index]!
            return (
              <div
                key={index}
                role="columnheader"
                aria-colindex={index + 2}
                aria-label={`${formatDay(day)}${day === today ? ', today' : ''}`}
                className={`absolute top-0 flex h-full flex-col items-center justify-end pb-2 text-xs whitespace-nowrap ${day === today ? 'bg-orange-100 font-bold text-orange-950' : 'text-slate-700'}`}
                style={{ left: ROOM + start, width: COLUMN }}
              >
                <span>{weekday.format(localDate(day))}</span>
                <span>{dayMonth.format(localDate(day))}</span>
              </div>
            )
          })}
        </div>
        {rooms.getVirtualItems().map(({ index, start }) => {
          const row = rows[index]!
          const { room } = row
          const closed = room.status !== 'AVAILABLE'
          return (
            <div key={room.id} role="row" aria-rowindex={index + 2} className="absolute left-0 w-full border-b border-slate-200" style={{ top: HEAD + start, height: ROW }}>
              <div
                role="rowheader"
                aria-colindex={1}
                aria-label={roomLabel(room)}
                className="sticky left-0 z-10 flex h-full flex-col justify-center overflow-hidden border-r border-slate-300 bg-white px-2"
                style={{ width: ROOM }}
              >
                <span className="truncate text-sm font-semibold text-navy-900">{room.roomNumber}</span>
                <span className={`truncate text-xs ${closed ? 'font-semibold text-red-700' : 'text-slate-600'}`}>{closed ? ROOM_STATUS[room.status] : ROOM_TYPES[room.roomType]}</span>
              </div>
              {columns.map((column) => {
                const night = column.index
                const day = days[night]!
                const span = row.nights[night]
                const isActive = index === active.row && night === active.night
                return (
                  <div
                    key={night}
                    role="gridcell"
                    aria-colindex={night + 2}
                    aria-label={nightLabel(row, day, night)}
                    aria-haspopup={span ? 'dialog' : undefined}
                    tabIndex={isActive ? 0 : -1}
                    onClick={() => {
                      setPosition({ row: index, night })
                      if (span) onOpen(span, row)
                    }}
                    onKeyDown={(event) => onKeyDown(event, row, night)}
                    className={`absolute top-0 h-full border-r border-slate-200 focus-visible:z-5 focus-visible:-outline-offset-2 ${span ? 'cursor-pointer' : ''} ${closed ? 'bg-slate-200' : day === today ? 'bg-orange-50' : ''}`}
                    style={{ left: ROOM + column.start, width: COLUMN }}
                  />
                )
              })}
              {row.spans.filter(inView).map((span) => (
                <div
                  key={`${span.block.reservationId}-${span.block.flashSaleId}-${span.first}`}
                  aria-hidden="true"
                  className={`pointer-events-none absolute top-1.5 flex items-center overflow-clip text-xs ${lookOf(span.block)} ${span.startsBefore ? '' : 'rounded-l-lg'} ${span.endsAfter ? '' : 'rounded-r-lg'}`}
                  style={{ left: ROOM + span.first * COLUMN + (span.startsBefore ? 0 : 2), width: (span.last - span.first + 1) * COLUMN - (span.startsBefore ? 0 : 2) - (span.endsAfter ? 0 : 3), height: ROW - 13 }}
                >
                  {/* Stays in view while the start of a long stay is scrolled away. */}
                  <span className="sticky max-w-full truncate px-1.5" style={{ left: ROOM }}>
                    {span.block.guestName ?? span.block.flashSaleName}
                  </span>
                </div>
              ))}
            </div>
          )
        })}
      </div>
    </div>
  )
}
