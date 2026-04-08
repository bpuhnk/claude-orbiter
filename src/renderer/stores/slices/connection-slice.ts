// ─── Connection Slice ───
import type { StateCreator } from 'zustand'
import type { OrbiterStore, ConnectionSlice } from '../orbiter-store-types'

export const createConnectionSlice: StateCreator<OrbiterStore, [], [], ConnectionSlice> = () => ({
  connections: [],
})
