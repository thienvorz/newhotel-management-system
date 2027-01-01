import { api, unwrap } from '../api/client.ts'
import { ApiFailure, isAnswer } from '../api/failure.ts'
import { changedFields, saveOver, type Saved } from './edits.ts'
import { roomForm, roomRequest, type Room, type RoomForm } from './forms.ts'
import { readRooms, TIMEOUT_MS } from './queries.ts'

export type RoomSaved = Saved<RoomForm> | { kind: 'number-taken' }

const isConflict = (error: unknown) => error instanceof ApiFailure && error.status === 409
const withNumber = async (hotelId: number, form: RoomForm) => (await readRooms(hotelId)).find((room) => room.roomNumber === form.roomNumber)
const isSame = (room: Room, form: RoomForm) => !changedFields(roomForm(room), form).length

/**
 * Adds a room. Two rooms of a hotel can't have the same number, so sending it again adds nothing.
 *
 * @param sentBefore an earlier attempt got no answer, so a room just like this one is probably its result
 */
export async function addRoom(hotelId: number, form: RoomForm, sentBefore: boolean): Promise<RoomSaved> {
  try {
    await unwrap(api.POST('/api/v1/hotels/{hotelId}/rooms', { params: { path: { hotelId } }, body: roomRequest(form), signal: AbortSignal.timeout(TIMEOUT_MS) }))
    return { kind: 'saved' }
  } catch (error) {
    if (isAnswer(error) && !isConflict(error)) throw error
    const room = await withNumber(hotelId, form).catch(() => undefined)
    if (room && isSame(room, form) && (sentBefore || !isAnswer(error))) return { kind: 'saved' }
    if (isConflict(error)) return { kind: 'number-taken' }
    throw error
  }
}

export async function updateRoom(hotelId: number, roomId: number, base: RoomForm, form: RoomForm): Promise<RoomSaved> {
  const read = async () => {
    const room = (await readRooms(hotelId)).find(({ id }) => id === roomId)
    if (!room) throw new ApiFailure(404, null, null)
    return roomForm(room)
  }
  const write = (body: RoomForm) =>
    unwrap(api.PUT('/api/v1/hotels/{hotelId}/rooms/{roomId}', { params: { path: { hotelId, roomId } }, body: roomRequest(body), signal: AbortSignal.timeout(TIMEOUT_MS) }))
  try {
    return await saveOver(base, form, read, write)
  } catch (error) {
    if (!isConflict(error)) throw error
    // Another room has this number, or someone saved this one in the same instant.
    const other = await withNumber(hotelId, form)
    return other && other.id !== roomId ? { kind: 'number-taken' } : { kind: 'changed', theirs: await read() }
  }
}
