// ─── Tutorial Slice ───

import type { StateCreator } from 'zustand'
import type { OrbiterStore, TutorialSlice } from '../orbiter-store-types'
import { decRef } from '../../hooks/useMonacoEditor'

export const createTutorialSlice: StateCreator<OrbiterStore, [], [], TutorialSlice> = (set, get) => ({
  tutorialActive: false,
  tutorialStep: 0,

  startTutorial: () => {
    const state = get()
    import('../../components/Tutorial/tutorialMockData').then(({ createTutorialMockData }) => {
      const mock = createTutorialMockData(state)
      set((s) => ({
        projects: { ...s.projects, ...mock.projects },
        cards: { ...s.cards, ...mock.cards },
        terminals: { ...s.terminals, ...mock.terminals },
        quickCommands: { ...s.quickCommands, ...mock.quickCommands },
        editors: { ...s.editors, ...mock.editors },
        browsers: { ...s.browsers, ...mock.browsers },
        connections: [...s.connections, ...mock.connections],
        tutorialActive: true,
        tutorialStep: 0,
        focusNodeId: 'tutorial-project-1',
      }))
    })
  },

  nextTutorialStep: () => {
    set((s) => ({ tutorialStep: s.tutorialStep + 1 }))
  },

  prevTutorialStep: () => {
    set((s) => ({ tutorialStep: Math.max(0, s.tutorialStep - 1) }))
  },

  endTutorial: () => {
    const preState = get()
    if (preState.focusModeProjectId?.startsWith('tutorial-')) {
      for (const fp of preState._focusModeProtectedPaths) {
        decRef(fp)
      }
      for (const tab of preState.focusModeTabs) {
        if (tab.filePath && !preState._focusModeProtectedPaths.includes(tab.filePath)) {
          decRef(tab.filePath)
        }
      }
    }

    const state = get()
    const tutorialIds = new Set<string>()
    for (const [id, v] of Object.entries(state.cards)) if (v.isTutorial) tutorialIds.add(id)
    for (const [id, v] of Object.entries(state.projects)) if (v.isTutorial) tutorialIds.add(id)
    for (const [id, v] of Object.entries(state.terminals)) if (v.isTutorial) tutorialIds.add(id)
    for (const [id, v] of Object.entries(state.quickCommands)) if (v.isTutorial) tutorialIds.add(id)
    for (const [id, v] of Object.entries(state.editors)) if (v.isTutorial) tutorialIds.add(id)
    for (const [id, v] of Object.entries(state.browsers)) if (v.isTutorial) tutorialIds.add(id)

    const filter = <T extends { isTutorial?: boolean }>(rec: Record<string, T>): Record<string, T> => {
      const out: Record<string, T> = {}
      for (const [k, v] of Object.entries(rec)) if (!v.isTutorial) out[k] = v
      return out
    }

    set({
      cards: filter(state.cards),
      projects: filter(state.projects),
      terminals: filter(state.terminals),
      quickCommands: filter(state.quickCommands),
      editors: filter(state.editors),
      browsers: filter(state.browsers),
      connections: state.connections.filter((c) => !tutorialIds.has(c.source) && !tutorialIds.has(c.target)),
      tutorialActive: false,
      tutorialStep: 0,
      focusModeProjectId: null,
      focusModeTabs: [],
      focusModeActiveTabId: null,
      focusModeBottomTabs: [],
      focusModeActiveBottomTabId: null,
      focusModeBottomCollapsed: false,
      _focusModeProtectedPaths: [],
    })

    try { localStorage.setItem('orbiter:tutorial-completed', 'true') } catch { /* ignore */ }
  },
})
