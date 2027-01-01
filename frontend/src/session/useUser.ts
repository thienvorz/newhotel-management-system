import { useSyncExternalStore } from 'react'
import { currentUser, onSessionChange } from './session.ts'

export const useUser = () => useSyncExternalStore(onSessionChange, currentUser)
