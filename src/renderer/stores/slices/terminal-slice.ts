// ─── Terminal Slice ───

import type { StateCreator } from 'zustand'
import type { OrbiterStore, TerminalSlice, TerminalState } from '../orbiter-store-types'
import { registerCardType } from '../card-registry'
import { incrementCardCounter, getZonePosition, NODE_GAP } from '../lib/position'
import { TerminalCard } from '../../components/Card/TerminalCard'

registerCardType({
  typeId: 'terminalCard',
  component: TerminalCard,
  dragHandle: '.drag-handle__terminal',
  defaultWidth: 480,
  defaultHeight: 320,
  defaultPosition: { x: 100, y: 100 },
  exists: (state, id) => !!state.terminals[id],
  canHide: true,
  storeKey: 'terminals',
  groupCategory: 'terminal',
})

export const createTerminalSlice: StateCreator<OrbiterStore, [], [], TerminalSlice> = (set, get) => ({
  terminals: {},

  openTerminal: async (cwd, parentProjectId, shell, model) => {
    const state = get()
    const id = `terminal-${incrementCardCounter()}`
    const isClaudeTerminal = shell === 'claude'
    const label = isClaudeTerminal ? 'Claude Terminal' : 'Terminal'

    const parent = state.projects[parentProjectId]
    const position = parent?.position
      ? (() => {
          const siblings = Object.values(state.terminals)
            .filter((t) => t.parentProjectId === parentProjectId)
          return getZonePosition({
            anchor: parent.position!,
            anchorSize: { w: 400, h: 380 },
            direction: 'up',
            offset: { x: 0, y: -320 - NODE_GAP },
            cardSize: { w: 480, h: 320 },
            siblings,
            siblingDefaultSize: { w: 480, h: 320 },
          })
        })()
      : { x: 100, y: 100 }

    let ptyId: string
    try {
      ptyId = await window.api.spawnTerminal({ cwd, shell, model, parentProjectId, label })
    } catch (err) {
      console.error('[Orbiter] Failed to spawn terminal:', err)
      return
    }

    const terminal: TerminalState = {
      id, ptyId, cwd, shell: shell || 'bash', model, label, parentProjectId,
      status: 'running', position, createdAt: Date.now(),
    }

    set((state) => ({
      terminals: { ...state.terminals, [id]: terminal },
      connections: [...state.connections, { source: parentProjectId, target: id, toolUseId: `terminal-${id}` }],
    }))
  },

  dismissTerminal: (terminalId) => {
    const state = get()
    const terminal = state.terminals[terminalId]
    if (!terminal) return

    if (terminal.status === 'running' && terminal.ptyId) {
      window.api.killTerminal(terminal.ptyId)
    }

    // Cascade: close browsers linked to this terminal
    const linkedBrowserIds = Object.values(state.browsers)
      .filter((b) => b.linkedTerminalId === terminalId)
      .map((b) => b.id)
    for (const browserId of linkedBrowserIds) {
      get().dismissBrowser(browserId)
    }

    set((s) => {
      const newTerminals = { ...s.terminals }
      delete newTerminals[terminalId]

      const newBottomTabs = s.focusModeBottomTabs.filter((t) => t.cardId !== terminalId)
      let newBottomActive = s.focusModeActiveBottomTabId
      if (newBottomActive && !newBottomTabs.find((t) => t.id === newBottomActive)) {
        newBottomActive = newBottomTabs[0]?.id || null
      }

      // Clean up groups referencing this terminal
      const newGroups = { ...s.groups }
      for (const [gid, group] of Object.entries(newGroups)) {
        const remaining = group.tabs.filter((t) => t.cardId !== terminalId)
        if (remaining.length < 2) delete newGroups[gid]
        else if (remaining.length !== group.tabs.length) {
          newGroups[gid] = { ...group, tabs: remaining, activeTabIndex: Math.min(group.activeTabIndex, remaining.length - 1) }
        }
      }

      return {
        terminals: newTerminals, groups: newGroups,
        connections: s.connections.filter((c) => c.source !== terminalId && c.target !== terminalId),
        focusModeBottomTabs: newBottomTabs,
        focusModeActiveBottomTabId: newBottomActive,
      }
    })
  },

  handleTerminalExit: (ptyId) => {
    set((state) => {
      const terminal = Object.values(state.terminals).find((t) => t.ptyId === ptyId)
      if (!terminal) return state
      return {
        terminals: {
          ...state.terminals,
          [terminal.id]: { ...terminal, status: 'stopped' as const }
        }
      }
    })
  },
})
