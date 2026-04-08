import { createContext, useContext } from 'react'

export const GroupContext = createContext<{ groupId: string } | null>(null)
export const useGroupContext = () => useContext(GroupContext)
