import { api, unwrap } from '../api/client.ts'
import { ApiFailure, isAnswer } from '../api/failure.ts'
import { changedFields, saveFrom, type Saved, type Versioned } from './edits.ts'
import { roomForm, roomRequest, type Room, type RoomForm } from './forms.ts'
import { readRooms, TIMEOUT_MS } from './queries.ts'

export type RoomSaved = Saved<RoomForm> | { kind: 'number-taken' }

export const versionedRoom = (room: Room): Versioned<RoomForm> => ({ form: roomForm(room), version: room.version })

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
    const { version } = await unwrap(
      api.POST('/api/v1/hotels/{hotelId}/rooms', { params: { path: { hotelId } }, body: roomRequest(form), signal: AbortSignal.timeout(TIMEOUT_MS) }),
    )
    return { kind: 'saved', version }
  } catch (error) {
    if (isAnswer(error) && !isConflict(error)) throw error
    const room = await withNumber(hotelId, form).catch(() => undefined)
    if (room && isSame(room, form) && (sentBefore || !isAnswer(error))) return { kind: 'saved', version: room.version }
    if (isConflict(error)) return { kind: 'number-taken' }
    throw error
  }
}

export async function updateRoom(hotelId: number, roomId: number, base: Versioned<RoomForm>, form: RoomForm): Promise<RoomSaved> {
  const read = async () => {
    const room = (await readRooms(hotelId)).find(({ id }) => id === roomId)
    if (!room) throw new ApiFailure(404, null, null)
    return versionedRoom(room)
  }
  const write = async (body: RoomForm, version: number) => {
    const params = { path: { hotelId, roomId } }
    const room = await unwrap(api.PUT('/api/v1/hotels/{hotelId}/rooms/{roomId}', { params, body: { ...roomRequest(body), version }, signal: AbortSignal.timeout(TIMEOUT_MS) }))
    return room.version
  }
  try {
    return await saveFrom(base, form, read, write)
  } catch (error) {
    if (!isConflict(error)) throw error
    return { kind: 'number-taken' } // the version was right, so this is the only reason left
  }
}
