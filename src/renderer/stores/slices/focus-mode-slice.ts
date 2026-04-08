// ─── Focus Mode Slice ───

import type { StateCreator } from 'zustand'
import type { OrbiterStore, FocusModeSlice } from '../orbiter-store-types'
import { incRef, decRef } from '../../hooks/useMonacoEditor'

export const createFocusModeSlice: StateCreator<OrbiterStore, [], [], FocusModeSlice> = (set, get) => ({
  focusModeProjectId: null,
  focusModeTabs: [],
  focusModeActiveTabId: null,
  focusModeBottomTabs: [],
  focusModeActiveBottomTabId: null,
  focusModeBottomPanelHeight: 200,
  focusModeBottomCollapsed: false,
  _focusModeProtectedPaths: [],

  enterFocusMode: (projectId) => {
    const state = get()
    const project = state.projects[projectId]
    if (!project) return

    let fmTabCounter = 0
    const editorTabs: import('../../../shared/types').FocusModeTab[] = []
    const bottomTabs: import('../../../shared/types').FocusModeTab[] = []
    const protectedPaths: string[] = []

    // Collect direct child IDs, expanding grouped cards
    const directChildIds = new Set<string>()
    const childConns = state.connections.filter((c) => c.source === projectId)
    for (const conn of childConns) {
      directChildIds.add(conn.target)
      // If child is in a group, expand all group members
      for (const group of Object.values(state.groups)) {
        if (group.tabs.some((t) => t.cardId === conn.target)) {
          for (const tab of group.tabs) directChildIds.add(tab.cardId)
        }
      }
    }

    for (const childId of directChildIds) {
      const editor = state.editors[childId]
      if (editor) {
        for (const tab of editor.tabs) {
          if (tab.isImage) continue
          editorTabs.push({
            id: `fm-tab-${++fmTabCounter}`,
            type: 'editor',
            label: tab.fileName,
            filePath: tab.filePath,
          })
          incRef(tab.filePath)
          protectedPaths.push(tab.filePath)
        }
        continue
      }

      const terminal = state.terminals[childId]
      if (terminal) {
        bottomTabs.push({
          id: `fm-tab-${++fmTabCounter}`,
          type: 'terminal',
          label: terminal.label,
          cardId: childId,
        })
        continue
      }

      const card = state.cards[childId]
      if (card) {
        bottomTabs.push({
          id: `fm-tab-${++fmTabCounter}`,
          type: 'claude',
          label: card.label,
          cardId: childId,
        })
        continue
      }
    }

    set({
      focusModeProjectId: projectId,
      focusModeTabs: editorTabs,
      focusModeActiveTabId: editorTabs[0]?.id || null,
      focusModeBottomTabs: bottomTabs,
      focusModeActiveBottomTabId: bottomTabs[0]?.id || null,
      focusModeBottomCollapsed: bottomTabs.length === 0,
      _focusModeProtectedPaths: protectedPaths,
    })
  },

  exitFocusMode: () => {
    const state = get()
    for (const fp of state._focusModeProtectedPaths) {
      decRef(fp)
    }
    for (const tab of state.focusModeTabs) {
      if (tab.filePath && !state._focusModeProtectedPaths.includes(tab.filePath)) {
        decRef(tab.filePath)
      }
    }
    set({
      focusModeProjectId: null,
      focusModeTabs: [],
      focusModeActiveTabId: null,
      focusModeBottomTabs: [],
      focusModeActiveBottomTabId: null,
      focusModeBottomCollapsed: false,
      _focusModeProtectedPaths: [],
    })
  },

  focusModeOpenFile: (filePath) => {
    const state = get()
    const existing = state.focusModeTabs.find((t) => t.filePath === filePath)
    if (existing) {
      set({ focusModeActiveTabId: existing.id })
      return
    }
    const fileName = filePath.split('/').pop() || filePath
    const id = `fm-tab-${Date.now()}`
    incRef(filePath)
    set((s) => ({
      focusModeTabs: [...s.focusModeTabs, { id, type: 'editor', label: fileName, filePath }],
      focusModeActiveTabId: id,
    }))
  },

  closeFocusModeTab: (tabId) => {
    set((state) => {
      const tab = state.focusModeTabs.find((t) => t.id === tabId)
      if (tab?.filePath) decRef(tab.filePath)
      const newTabs = state.focusModeTabs.filter((t) => t.id !== tabId)
      let newActive = state.focusModeActiveTabId
      if (newActive === tabId) {
        const idx = state.focusModeTabs.findIndex((t) => t.id === tabId)
        newActive = newTabs[Math.min(idx, newTabs.length - 1)]?.id || null
      }
      return { focusModeTabs: newTabs, focusModeActiveTabId: newActive }
    })
  },

  setFocusModeActiveTab: (tabId) => set({ focusModeActiveTabId: tabId }),

  closeFocusModeBottomTab: (tabId) => {
    set((state) => {
      const newTabs = state.focusModeBottomTabs.filter((t) => t.id !== tabId)
      let newActive = state.focusModeActiveBottomTabId
      if (newActive === tabId) {
        const idx = state.focusModeBottomTabs.findIndex((t) => t.id === tabId)
        newActive = newTabs[Math.min(idx, newTabs.length - 1)]?.id || null
      }
      return {
        focusModeBottomTabs: newTabs,
        focusModeActiveBottomTabId: newActive,
        focusModeBottomCollapsed: newTabs.length === 0 ? true : state.focusModeBottomCollapsed,
      }
    })
  },

  setFocusModeActiveBottomTab: (tabId) => set({ focusModeActiveBottomTabId: tabId }),
  setFocusModeBottomPanelHeight: (height) => set({ focusModeBottomPanelHeight: height }),
  toggleFocusModeBottomPanel: () => set((s) => ({ focusModeBottomCollapsed: !s.focusModeBottomCollapsed })),
})
