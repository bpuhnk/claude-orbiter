// ─── IPC Listener Initialization ───
// Sets up all IPC listeners between renderer and main process.
// Called once from App.tsx on mount.

import { applyTheme, DARK_THEME } from '../../lib/theme-engine'
import type { OrbiterStore } from '../orbiter-store-types'

// Deferred store reference — set by orbiter-store.ts after creation
let _storeRef: (typeof import('../orbiter-store'))['useOrbiterStore'] | null = null

export function setStoreRefForIpc(store: (typeof import('../orbiter-store'))['useOrbiterStore']): void {
  _storeRef = store
}

function getStore() {
  if (!_storeRef) throw new Error('IPC store reference not set — call setStoreRefForIpc first')
  return _storeRef
}

// ─── Terminal URL Auto-Detection ───

const LOCALHOST_URL_RE = /https?:\/\/(?:localhost|127\.0\.0\.1):\d{2,5}/g
const terminalBuffers = new Map<string, string>()
const terminalAutoOpened = new Set<string>()
const MAX_DETECT_BUFFER = 4096

/** Mark a terminal ptyId to suppress auto-browser detection (used by Play button) */
export function suppressAutoBrowser(ptyId: string): void {
  terminalAutoOpened.add(ptyId)
}

/** Announce a message to screen readers via the live region */
export function announceToScreenReader(message: string): void {
  const el = document.getElementById('orbiter-status-announce')
  if (el) {
    el.textContent = message
    setTimeout(() => { el.textContent = '' }, 1000)
  }
}

function detectLocalhostUrl(ptyId: string, data: string): void {
  if (terminalAutoOpened.has(ptyId)) return

  let buf = (terminalBuffers.get(ptyId) || '') + data
  if (buf.length > MAX_DETECT_BUFFER) {
    buf = buf.slice(buf.length - MAX_DETECT_BUFFER)
  }
  terminalBuffers.set(ptyId, buf)

  const matches = buf.match(LOCALHOST_URL_RE)
  if (!matches) return

  const url = matches[matches.length - 1]
  terminalAutoOpened.add(ptyId)
  terminalBuffers.delete(ptyId)

  const store = getStore()
  const state = store.getState()
  const terminal = Object.values(state.terminals).find((t) => t.ptyId === ptyId)
  if (!terminal?.parentProjectId) return

  const alreadyOpen = Object.values(state.browsers).some((b) => b.url === url)
  if (alreadyOpen) return

  state.openBrowser(url, terminal.parentProjectId, terminal.id)
}

// ─── Initialize IPC Listeners ───

let ipcInitialized = false
export function initializeIpcListeners(): void {
  if (ipcInitialized || typeof window === 'undefined' || !window.api) return
  ipcInitialized = true

  // Apply default theme immediately (settings store will override once initialized)
  applyTheme(DARK_THEME)

  const store = getStore()

  window.api.onSpawned((processId, config) => {
    store.getState().handleSpawned(processId, config)
  })

  window.api.onClaudeEvent((processId, event) => {
    store.getState().handleEvent(processId, event)
  })

  window.api.onTurnComplete((processId, code) => {
    store.getState().handleTurnComplete(processId, code)
  })

  window.api.onSubAgentSpawned((info) => {
    store.getState().handleSubAgentSpawned(info)
  })

  window.api.onSubAgentCompleted((info) => {
    console.log('[IPC Renderer] Received sub-agent-completed:', info)
    store.getState().handleSubAgentCompleted(info)
  })

  window.api.onTerminalData((ptyId, data) => {
    detectLocalhostUrl(ptyId, data)
  })

  window.api.onTerminalExit((ptyId) => {
    store.getState().handleTerminalExit(ptyId)
    terminalBuffers.delete(ptyId)
    terminalAutoOpened.delete(ptyId)
  })

  // Auto-save: debounced on state changes (skip transient streaming updates)
  let saveTimer: ReturnType<typeof setTimeout> | null = null
  let lastSavedJson = ''

  store.subscribe((state, prevState) => {
    const isStreamingOnly =
      state.cards !== prevState.cards &&
      state.projects === prevState.projects &&
      state.terminals === prevState.terminals &&
      state.quickCommands === prevState.quickCommands &&
      state.editors === prevState.editors &&
      state.connections === prevState.connections &&
      Object.keys(state.cards).length === Object.keys(prevState.cards).length &&
      Object.keys(state.cards).every((id) => {
        const curr = state.cards[id]
        const prev = prevState.cards[id]
        if (!prev) return false
        return curr.messages === prev.messages &&
          curr.status === prev.status &&
          curr.position === prev.position &&
          curr.costUsd === prev.costUsd
      })

    if (isStreamingOnly) return

    if (saveTimer) clearTimeout(saveTimer)
    saveTimer = setTimeout(() => {
      const snapshot = JSON.stringify({
        cards: Object.keys(state.cards).length,
        projects: Object.keys(state.projects).length,
        terminals: Object.keys(state.terminals).length,
        quickCommands: Object.keys(state.quickCommands).length,
        editors: Object.keys(state.editors).length,
        connections: state.connections.length,
      })
      if (snapshot !== lastSavedJson) {
        lastSavedJson = snapshot
        store.getState().saveSession()
      }
    }, 2000)
  })

  // Restore previous session on startup
  store.getState().restoreSession().then((restored) => {
    if (restored) {
      console.log('[Session] Restored previous session')
    }
  })
}
