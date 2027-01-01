import type { components } from '../api/schema'
import { addDays, formatDay, isDay, nightsBetween, type Day } from '../lib/dates.ts'
import { RESERVATION_STATUS, ROOM_STATUS, ROOM_TYPES } from '../lib/labels.ts'
import { byRoomNumber, type Room } from './forms.ts'

type Schemas = components['schemas']
export type Block = Schemas['CalendarBlock']

export const LENGTHS = [14, 30, 90] as const
export interface Period {
  from: Day
  days: (typeof LENGTHS)[number]
}

export function parsePeriod(params: URLSearchParams, today: Day): Period {
  const from = params.get('from') ?? ''
  return { from: isDay(from) ? from : today, days: LENGTHS.find((days) => String(days) === params.get('days')) ?? 30 }
}

/** Leaves the day out when it is today, so that the address still means today tomorrow. */
export function periodParams({ from, days }: Period, today: Day): string {
  const params = new URLSearchParams()
  if (from !== today) params.set('from', from)
  if (days !== 30) params.set('days', String(days))
  return `?${params}`
}

/** What to ask the server for: a night more at both ends, to see which stays go on beyond the days shown. */
export const asked = ({ from, days }: Period) => [addDays(from, -1), addDays(from, days)] as const

/** Nights in a row with the same guest or sale. "first" and "last" count from the first day shown. */
export interface Span {
  block: Block
  first: number
  last: number
  startsBefore: boolean
  endsAfter: boolean
}
export interface Row {
  room: Room
  spans: Span[]
  /** What each night holds. Nothing means that it is free. */
  nights: (Span | undefined)[]
}

/** One row per room, in the order people expect. */
export function buildRows({ rooms, blocks }: Pick<Schemas['HotelCalendarResponse'], 'rooms' | 'blocks'>, { from, days }: Period): Row[] {
  const rows = new Map<number, Row>()
  for (const room of rooms.toSorted(byRoomNumber)) rows.set(room.id, { room, spans: [], nights: Array<undefined>(days).fill(undefined) })
  for (const block of blocks) {
    const first = nightsBetween(from, block.firstNight)
    const last = nightsBetween(from, block.lastNight)
    const row = rows.get(block.roomId)
    if (!row || last < 0 || first >= days) continue
    const span = { block, first: Math.max(first, 0), last: Math.min(last, days - 1), startsBefore: first < 0, endsAfter: last >= days }
    row.spans.push(span)
    row.nights.fill(span, span.first, span.last + 1)
  }
  return [...rows.values()]
}

/** Held for a flash sale and not sold, as opposed to booked, in a sale or not. */
export const isHeld = (block: Block) => block.reservationId === null

export const blockStatus = (block: Block) => (block.reservationStatus ? RESERVATION_STATUS[block.reservationStatus] : 'Held for a flash sale')

export const roomLabel = (room: Room) =>
  `Room ${room.roomNumber}, ${ROOM_TYPES[room.roomType]}${room.status === 'AVAILABLE' ? '' : `, ${ROOM_STATUS[room.status].toLowerCase()}`}`

/** All there is to know about a night, for those who can't see the colors and lines around it. */
export function nightLabel({ room, nights }: Row, day: Day, night: number): string {
  const block = nights[night]?.block
  const state = block ? `${blockStatus(block)}, ${block.guestName ?? block.flashSaleName ?? ''}` : 'Free'
  return `${roomLabel(room)}, night of ${formatDay(day)}: ${state}`
}

export interface Position {
  row: number
  night: number
}

/** Where a key leads in a grid, as in a spreadsheet, or null if it means nothing here. */
export function moveTo(key: string, ctrl: boolean, { row, night }: Position, rows: number, nights: number, pageRows: number): Position | null {
  const target: Record<string, Position> = {
    ArrowUp: { row: row - 1, night },
    ArrowDown: { row: row + 1, night },
    ArrowLeft: { row, night: night - 1 },
    ArrowRight: { row, night: night + 1 },
    PageUp: { row: row - pageRows, night },
    PageDown: { row: row + pageRows, night },
    Home: { row: ctrl ? 0 : row, night: 0 },
    End: { row: ctrl ? rows - 1 : row, night: nights - 1 },
  }
  const to = Object.hasOwn(target, key) ? target[key] : undefined
  return to ? { row: Math.max(0, Math.min(rows - 1, to.row)), night: Math.max(0, Math.min(nights - 1, to.night)) } : null
}
