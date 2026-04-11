// ─── Browser Slice ───
// Browsers, DevTools, and Quick Commands.

import type { StateCreator } from 'zustand'
import type { OrbiterStore, BrowserSlice, BrowserState, DevToolsState, QuickCommandsState } from '../orbiter-store-types'
import { registerCardType } from '../card-registry'
import { incrementCardCounter, getZonePosition, NODE_GAP } from '../lib/position'
import { BrowserCard } from '../../components/Card/BrowserCard'
import { DevToolsCard } from '../../components/Card/DevToolsCard'
import { QuickCommandsCard } from '../../components/Card/QuickCommandsCard'

registerCardType({
  typeId: 'browserCard',
  component: BrowserCard,
  dragHandle: '.drag-handle__browser',
  defaultWidth: 640, defaultHeight: 480,
  defaultPosition: { x: 100, y: 100 },
  exists: (state, id) => !!state.browsers[id],
  canHide: true,
  storeKey: 'browsers',
})

registerCardType({
  typeId: 'devToolsCard',
  component: DevToolsCard,
  dragHandle: '.drag-handle__devtools',
  defaultWidth: 700, defaultHeight: 500,
  defaultPosition: { x: 800, y: 100 },
  exists: (state, id) => !!state.devtools[id],
  storeKey: 'devtools',
})

registerCardType({
  typeId: 'quickCommandsCard',
  component: QuickCommandsCard,
  dragHandle: '.drag-handle__quickcmds',
  defaultWidth: 300, defaultHeight: 320,
  defaultPosition: { x: 50, y: 100 },
  exists: (state, id) => !!state.quickCommands[id],
  canHide: true,
  storeKey: 'quickCommands',
  groupCategory: 'workspace',
})

export const createBrowserSlice: StateCreator<OrbiterStore, [], [], BrowserSlice> = (set, get) => ({
  browsers: {},
  devtools: {},
  quickCommands: {},

  openBrowser: (url, parentProjectId, linkedTerminalId, fileServerId) => {
    const state = get()
    const project = state.projects[parentProjectId]
    const id = `browser-${incrementCardCounter()}`
    const position = project?.position
      ? (() => {
          const siblings = Object.values(state.browsers)
            .filter((b) => b.parentProjectId === parentProjectId)
          return getZonePosition({
            anchor: project.position!,
            anchorSize: { w: 400, h: 380 },
            direction: 'down',
            offset: { x: 600 + NODE_GAP, y: 380 + NODE_GAP },
            cardSize: { w: 640, h: 480 },
            siblings,
            siblingDefaultSize: { w: 640, h: 480 },
          })
        })()
      : { x: 100, y: 100 }

    const browser: BrowserState = {
      id, url, label: 'Browser', parentProjectId,
      linkedTerminalId: linkedTerminalId || null, fileServerId, position,
    }

    const newConnections = [...state.connections]
    if (linkedTerminalId) {
      newConnections.push({ source: linkedTerminalId, target: id, toolUseId: `browser-${id}` })
    } else {
      newConnections.push({ source: parentProjectId, target: id, toolUseId: `browser-${id}` })
    }

    set((state) => ({
      browsers: { ...state.browsers, [id]: browser },
      connections: newConnections,
    }))
  },

  updateBrowserUrl: (browserId, url) => {
    set((state) => {
      const browser = state.browsers[browserId]
      if (!browser) return state
      return { browsers: { ...state.browsers, [browserId]: { ...browser, url } } }
    })
  },

  openDevTools: (browserCardId, browserWebContentsId) => {
    const state = get()
    const browser = state.browsers[browserCardId]
    if (!browser) return

    const existing = Object.values(state.devtools).find((d) => d.browserCardId === browserCardId)
    if (existing) return

    const id = `devtools-${incrementCardCounter()}`
    const position = browser.position
      ? { x: browser.position.x + (browser.size?.width || 640) - 380, y: browser.position.y - 60 }
      : { x: 800, y: 100 }

    const dt: DevToolsState = {
      id, browserCardId, browserWebContentsId,
      label: `DevTools: ${browser.label}`, position,
    }

    set((s) => ({
      devtools: { ...s.devtools, [id]: dt },
      connections: [...s.connections, { source: browserCardId, target: id, toolUseId: `devtools-${id}` }],
    }))
  },

  dismissDevTools: (devtoolsId) => {
    const dt = get().devtools[devtoolsId]
    if (dt) {
      window.api.devtoolsDetach(dt.browserWebContentsId).catch(() => {})
    }
    set((s) => {
      const { [devtoolsId]: _, ...rest } = s.devtools
      return {
        devtools: rest,
        connections: s.connections.filter((c) => c.source !== devtoolsId && c.target !== devtoolsId),
      }
    })
  },

  dismissBrowser: (browserId) => {
    const state = get()
    const browser = state.browsers[browserId]
    if (!browser) return

    if (browser.fileServerId) {
      window.api.stopFileServer(browser.fileServerId).catch(() => {})
    }

    const linkedDevtools = Object.values(state.devtools)
      .filter((d) => d.browserCardId === browserId)
      .map((d) => d.id)
    for (const dtId of linkedDevtools) {
      get().dismissDevTools(dtId)
    }

    set((s) => {
      const newBrowsers = { ...s.browsers }
      delete newBrowsers[browserId]
      return {
        browsers: newBrowsers,
        connections: s.connections.filter((c) => c.source !== browserId && c.target !== browserId),
      }
    })
  },

  openQuickCommands: (parentProjectId) => {
    const state = get()
    const project = parentProjectId ? state.projects[parentProjectId] : Object.values(state.projects)[0]
    if (!project) return

    const existing = Object.values(state.quickCommands).find((qc) => qc.parentProjectId === project.id)
    if (existing) {
      // If already in a group, switch to its tab
      const groupId = state.getGroupForCard(existing.id)
      if (groupId) {
        const group = state.groups[groupId]
        const tabIndex = group?.tabs.findIndex((t) => t.cardId === existing.id)
        if (tabIndex !== undefined && tabIndex >= 0) {
          get().setActiveGroupTab(groupId, tabIndex)
        }
      }
      return
    }

    const id = `quickcmds-${incrementCardCounter()}`
    const position = { x: (project.position?.x || 100) - 340, y: (project.position?.y || 100) }

    set((state) => ({
      quickCommands: {
        ...state.quickCommands,
        [id]: { id, parentProjectId: project.id, position } as QuickCommandsState,
      },
      connections: [...state.connections, { source: project.id, target: id, toolUseId: `quickcmds-${id}` }],
    }))
  },

  dismissQuickCommands: (id) => {
    set((state) => {
      const { [id]: _, ...rest } = state.quickCommands
      // Clean up groups referencing this quick commands card
      const newGroups = { ...state.groups }
      for (const [gid, group] of Object.entries(newGroups)) {
        const remaining = group.tabs.filter((t) => t.cardId !== id)
        if (remaining.length < 2) delete newGroups[gid]
        else if (remaining.length !== group.tabs.length) {
          newGroups[gid] = { ...group, tabs: remaining, activeTabIndex: Math.min(group.activeTabIndex, remaining.length - 1) }
        }
      }
      return {
        quickCommands: rest, groups: newGroups,
        connections: state.connections.filter((c) => c.source !== id && c.target !== id),
      }
    })
  },
})
