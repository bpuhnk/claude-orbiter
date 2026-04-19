// ─── Canvas Slice ───
// Selection, zoom, filter, node position/size, fonts, theme, settings mode.

import type { StateCreator } from 'zustand'
import type { OrbiterStore, CanvasSlice } from '../orbiter-store-types'
import { updateEntityField, findNodeCollection } from '../card-registry'
import { getThemeByName } from '../../lib/theme-engine'
import { applyTheme } from '../../lib/theme-engine'
import { applyMonacoTheme } from '../../lib/monaco-setup'

export const createCanvasSlice: StateCreator<OrbiterStore, [], [], CanvasSlice> = (set, get) => ({
  selectedCardId: null,
  focusNodeId: null,
  zoomToNodeId: null,
  canvasFilter: null,
  globalFontScale: 1,
  fontScales: {},
  activeThemeName: 'Orbiter Dark',
  settingsModeActive: false,
  settingsCategory: 'appearance',

  selectCard: (cardId) => set({ selectedCardId: cardId }),
  focusNode: (nodeId) => set({ focusNodeId: nodeId }),
  zoomToNode: (nodeId) => set({ zoomToNodeId: nodeId }),
  setActiveEditor: (editorId) => set({ activeEditorId: editorId }),
  setCanvasFilter: (filter) => set({ canvasFilter: filter }),

  setGlobalFontScale: (scale) => {
    set({ globalFontScale: Math.max(0.5, Math.min(2, scale)) })
  },

  setNodeFontScale: (nodeId, scale) => {
    set((state) => {
      if (scale === null) {
        const { [nodeId]: _, ...rest } = state.fontScales
        return { fontScales: rest }
      }
      return { fontScales: { ...state.fontScales, [nodeId]: Math.max(0.5, Math.min(2, scale)) } }
    })
  },

  getNodeFontScale: (nodeId) => {
    const state = get()
    return state.fontScales[nodeId] ?? state.globalFontScale
  },

  setTheme: (themeName) => {
    const theme = getThemeByName(themeName)
    if (!theme) return
    applyTheme(theme)
    applyMonacoTheme(theme)
    if (typeof window !== 'undefined' && window.api) {
      window.api.setNativeTheme(theme.type)
    }
    set({ activeThemeName: themeName })
  },

  enterSettings: (category) => {
    set({ settingsModeActive: true, settingsCategory: category || 'appearance' })
  },

  exitSettings: () => {
    set({ settingsModeActive: false })
  },

  updateNodePosition: (nodeId, position) => {
    set((state) => updateEntityField(state as any, nodeId, 'position', position) as any || state)
  },

  updateNodeSize: (nodeId, size) => {
    set((state) => updateEntityField(state as any, nodeId, 'size', size) as any || state)
  },

  toggleCardCollapse: (nodeId) => {
    set((state) => {
      const collection = findNodeCollection(state as any, nodeId)
      if (!collection) return state
      const entity = (state as any)[collection][nodeId]
      if (!entity) return state
      return updateEntityField(state as any, nodeId, 'collapsed', !entity.collapsed) as any || state
    })
  },

  renameNode: (nodeId, label) => {
    set((state) => updateEntityField(state as any, nodeId, 'label', label) as any || state)
  },
})
