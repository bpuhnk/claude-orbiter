import { create } from 'zustand'
import type {
  CardState,
  CardEvent,
  CLIEvent,
  CLIRateLimitEvent,
  CLIAssistantEvent,
  CLIStreamEvent,
  CLIResultEvent,
  SubAgentInfo,
  SubAgentCompletedInfo,
  ConversationMessage,
  MessageContent,
  SpawnConfig,
  SessionData,
  SerializedCard,
  SerializedProject,
  SerializedConnection,
  SerializedTerminal,
  SerializedQuickCommands,
  SerializedEditor,
  SerializedPipelineConnection,
  BrowserState,
  DevToolsState,
  EditorState,
  TerminalState,
  TerminalSpawnConfig,
  FocusModeTab,
  PermissionMode
} from '../../shared/types'
import { incRef, decRef } from '../hooks/useMonacoEditor'
import { applyTheme, getThemeByName, DARK_THEME, type ThemeDefinition } from '../lib/theme-engine'
import { applyMonacoTheme } from '../lib/monaco-setup'

interface Connection {
  source: string
  target: string
  toolUseId: string
}

interface ProjectState {
  id: string
  name: string
  path: string
  model?: string
  position?: { x: number; y: number }
  size?: { width: number; height: number }
  isTutorial?: boolean
  docked?: boolean
  dockedChildOffsets?: Record<string, { x: number; y: number }>
}

interface QuickCommandsState {
  id: string
  parentProjectId: string | null
  label?: string
  position?: { x: number; y: number }
  size?: { width: number; height: number }
  isTutorial?: boolean
}

interface DatabaseCardStoreEntry {
  id: string
  config: import('../../shared/database-types').DatabaseConfig | null
  status: import('../../shared/database-types').DatabaseConnectionStatus
  connectionId: string | null
  serverVersion: string | null
  latencyMs: number | null
  error: string | null
  position?: { x: number; y: number }
  size?: { width: number; height: number }
}

interface QueryTabEntry {
  id: string
  label: string
  sql: string
  result: import('../../shared/database-types').QueryResult | null
  error: string | null
  isExecuting: boolean
}

interface QueryCardStoreEntry {
  id: string
  parentDatabaseId: string
  connectionId: string
  tabs: QueryTabEntry[]
  activeTabIndex: number
  autoExecute?: boolean
  autoExecuteParams?: unknown[]
  position?: { x: number; y: number }
  size?: { width: number; height: number }
}

interface TableCardStoreEntry {
  id: string
  parentDatabaseId: string
  connectionId: string
  tableName: string
  schema: string
  position?: { x: number; y: number }
  size?: { width: number; height: number }
}

interface PendingResume {
  cardId: string
  sessionId: string | null
}

export interface CreateProjectConfig {
  name: string
  destination: string
  model: string
  permissionMode: PermissionMode
  templateId: string
  packageManager: string
  gitInit: boolean
  initialPrompt?: string
  spawnTerminal: boolean
}

interface OrbiterStore {
  cards: Record<string, CardState>
  projects: Record<string, ProjectState>
  terminals: Record<string, TerminalState>
  quickCommands: Record<string, QuickCommandsState>
  editors: Record<string, EditorState>
  browsers: Record<string, BrowserState>
  devtools: Record<string, DevToolsState>
  databases: Record<string, DatabaseCardStoreEntry>
  queryCards: Record<string, QueryCardStoreEntry>
  tableCards: Record<string, TableCardStoreEntry>
  connections: Connection[]
  selectedCardId: string | null
  focusNodeId: string | null
  zoomToNodeId: string | null
  activeEditorId: string | null
  // Focus mode
  focusModeProjectId: string | null
  focusModeTabs: FocusModeTab[]
  focusModeActiveTabId: string | null
  focusModeBottomTabs: FocusModeTab[]
  focusModeActiveBottomTabId: string | null
  focusModeBottomPanelHeight: number
  focusModeBottomCollapsed: boolean
  _focusModeProtectedPaths: string[]
  sessionName: string
  globalFontScale: number
  fontScales: Record<string, number>  // nodeId → per-card font scale override
  activeThemeName: string
  settingsModeActive: boolean
  settingsCategory: string
  _pendingResume: PendingResume | null
  _pendingCliTemplates: Array<{ template: import('../../shared/agent-template-types').AgentTemplate; projectId?: string }>
  // Canvas filter
  canvasFilter: { status?: string; projectId?: string; model?: string } | null
  // Tutorial
  tutorialActive: boolean
  tutorialStep: number

  // Actions
  selectCard: (cardId: string | null) => void
  focusNode: (nodeId: string) => void
  zoomToNode: (nodeId: string) => void
  setActiveEditor: (editorId: string) => void
  enterFocusMode: (projectId: string) => void
  exitFocusMode: () => void
  focusModeOpenFile: (filePath: string) => void
  closeFocusModeTab: (tabId: string) => void
  setFocusModeActiveTab: (tabId: string) => void
  closeFocusModeBottomTab: (tabId: string) => void
  setFocusModeActiveBottomTab: (tabId: string) => void
  setFocusModeBottomPanelHeight: (height: number) => void
  toggleFocusModeBottomPanel: () => void
  createSdkChat: (projectId?: string) => void
  spawnAgentCard: (template: import('../../shared/agent-template-types').AgentTemplate, projectId?: string) => void
  spawnCliFromTemplate: (template: import('../../shared/agent-template-types').AgentTemplate, projectId?: string, initialPrompt?: string) => void
  handleSdkEvent: (cardId: string, event: import('../../shared/types').CardEvent) => void
  openProject: (dirPath: string, model: string, permissionMode?: PermissionMode, prompt?: string) => void
  createProject: (config: CreateProjectConfig) => Promise<void>
  openTerminal: (cwd: string, parentProjectId: string, shell?: string, model?: string) => Promise<void>
  openQuickCommands: (parentProjectId?: string) => void
  dismissQuickCommands: (id: string) => void
  openFileInEditor: (projectId: string, filePath: string, options?: { preview?: boolean }) => void
  openFileInNewEditor: (projectId: string, filePath: string) => void
  closeEditorTab: (editorId: string, tabIndex: number) => void
  setActiveTab: (editorId: string, tabIndex: number) => void
  markEditorDirty: (editorId: string, filePath: string, dirty: boolean) => void
  dismissEditor: (editorId: string) => void
  openBrowser: (url: string, parentProjectId: string, linkedTerminalId?: string, fileServerId?: string) => void
  updateBrowserUrl: (browserId: string, url: string) => void
  openDevTools: (browserCardId: string, browserWebContentsId: number) => void
  dismissDevTools: (devtoolsId: string) => void
  dismissBrowser: (browserId: string) => void
  handleTerminalExit: (ptyId: string) => void
  dismissTerminal: (terminalId: string) => void
  handleSpawned: (processId: string, config: SpawnConfig) => void
  handleEvent: (processId: string, event: CLIEvent) => void
  handleTurnComplete: (processId: string, code: number | null) => void
  handleSubAgentSpawned: (info: SubAgentInfo) => void
  handleSubAgentCompleted: (info: SubAgentCompletedInfo) => void
  dismissProject: (projectId: string) => void
  dockProject: (projectId: string) => void
  undockProject: (projectId: string) => void
  dockAll: () => void
  undockAll: () => void
  dismissCard: (cardId: string) => void
  resetCard: (cardId: string) => void
  togglePlanMode: (cardId: string) => void
  setCardPermissionMode: (cardId: string, mode: PermissionMode) => void
  setCardAllowedTools: (cardId: string, tools: string[]) => void
  addContextFile: (cardId: string, filePath: string) => void
  removeContextFile: (cardId: string, filePath: string) => void
  pinFile: (cardId: string, filePath: string) => void
  unpinFile: (cardId: string, filePath: string) => void
  unpinAllFiles: (cardId: string) => void
  addUserMessage: (cardId: string, text: string) => void
  sendCardMessage: (cardId: string, message: string) => void
  respondToCliPermission: (cardId: string, requestId: string, allow: boolean) => void
  updateNodePosition: (nodeId: string, position: { x: number; y: number }) => void
  updateNodeSize: (nodeId: string, size: { width: number; height: number }) => void
  renameNode: (nodeId: string, label: string) => void
  setGlobalFontScale: (scale: number) => void
  setNodeFontScale: (nodeId: string, scale: number | null) => void
  getNodeFontScale: (nodeId: string) => number
  setTheme: (themeName: string) => void
  enterSettings: (category?: string) => void
  exitSettings: () => void
  saveSession: () => Promise<void>
  restoreSession: (name?: string) => Promise<boolean>
  setCanvasFilter: (filter: { status?: string; projectId?: string; model?: string } | null) => void
  // Database
  openDatabaseCard: (parentProjectId?: string) => void
  updateDatabaseCard: (id: string, partial: Partial<DatabaseCardStoreEntry>) => void
  dismissDatabaseCard: (id: string) => void
  openQueryCard: (parentDatabaseId: string, connectionId: string, sql?: string, autoExecute?: boolean, params?: unknown[]) => void
  dismissQueryCard: (id: string) => void
  addQueryTab: (queryCardId: string, sql?: string) => void
  closeQueryTab: (queryCardId: string, tabIndex: number) => void
  setActiveQueryTab: (queryCardId: string, tabIndex: number) => void
  updateQueryTab: (queryCardId: string, tabId: string, partial: Partial<QueryTabEntry>) => void
  openTableCard: (parentDatabaseId: string, connectionId: string, tableName: string, schema: string) => void
  dismissTableCard: (id: string) => void
  // Tutorial
  startTutorial: () => void
  nextTutorialStep: () => void
  prevTutorialStep: () => void
  endTutorial: () => void
}

let cardCounter = 0

const DEFAULT_PROJECT_WIDTH = 400
const NODE_GAP = 40

// ─── Streaming Text Buffer (interaction-aware) ───
// Accumulates delta text per card. Flushes are paused while the user is
// interacting (dragging canvas, resizing nodes, pointer down) to keep
// canvas interactions silky smooth. Buffer is flushed in one batch when
// the interaction ends.

const streamingBuffers = new Map<string, string>()
let streamingFlushTimer: ReturnType<typeof setTimeout> | null = null
let interactionActive = false
const STREAMING_FLUSH_INTERVAL = 150 // ms — only used when idle

// Track pointer state globally — any pointer down = interaction active
if (typeof window !== 'undefined') {
  window.addEventListener('pointerdown', () => {
    interactionActive = true
    // Pause any pending flush
    if (streamingFlushTimer) {
      clearTimeout(streamingFlushTimer)
      streamingFlushTimer = null
    }
  }, true)

  window.addEventListener('pointerup', () => {
    interactionActive = false
    // Flush anything that accumulated during the interaction
    if (streamingBuffers.size > 0) {
      scheduleFlush()
    }
  }, true)
}

function scheduleFlush(): void {
  if (streamingFlushTimer) return
  // Use requestAnimationFrame for the next paint, then flush
  streamingFlushTimer = setTimeout(() => {
    streamingFlushTimer = null
    requestAnimationFrame(flushStreamingBuffers)
  }, 16) // ~1 frame
}

function bufferStreamingText(cardId: string, text: string): void {
  const existing = streamingBuffers.get(cardId) || ''
  streamingBuffers.set(cardId, existing + text)

  if (!interactionActive) {
    // No interaction — schedule a normal throttled flush
    if (!streamingFlushTimer) {
      streamingFlushTimer = setTimeout(() => {
        streamingFlushTimer = null
        flushStreamingBuffers()
      }, STREAMING_FLUSH_INTERVAL)
    }
  }
  // If interaction is active, buffer just accumulates — flushed on pointerup
}

function flushStreamingBuffers(): void {
  if (streamingBuffers.size === 0) return

  const buffered = new Map(streamingBuffers)
  streamingBuffers.clear()

  useOrbiterStore.setState((state) => {
    const updatedCards = { ...state.cards }
    let changed = false

    for (const [cardId, text] of buffered) {
      const card = updatedCards[cardId]
      if (card) {
        updatedCards[cardId] = { ...card, streamingText: card.streamingText + text }
        changed = true
      }
    }

    return changed ? { cards: updatedCards } : state
  })
}

/** Find the rightmost edge (x + width) across all positioned nodes in the store. */
function getRightmostEdge(state: OrbiterStore): { x: number; y: number } | null {
  let maxRight = -Infinity
  let bestY = 0

  const check = (pos: { x: number; y: number } | undefined, width: number) => {
    if (!pos) return
    const right = pos.x + width
    if (right > maxRight) {
      maxRight = right
      bestY = pos.y
    }
  }

  for (const p of Object.values(state.projects)) check(p.position, p.size?.width ?? DEFAULT_PROJECT_WIDTH)
  for (const c of Object.values(state.cards)) check(c.position, c.size?.width ?? 400)
  for (const t of Object.values(state.terminals)) check(t.position, t.size?.width ?? 500)
  for (const e of Object.values(state.editors)) check(e.position, e.size?.width ?? 600)
  for (const b of Object.values(state.browsers)) check(b.position, b.size?.width ?? 640)
  for (const q of Object.values(state.quickCommands)) check(q.position, q.size?.width ?? 260)

  return maxRight === -Infinity ? null : { x: maxRight, y: bestY }
}

// Cleanup functions for SDK event listeners
const sdkEventCleanups = new Map<string, () => void>()

// Buffer for sub-agent events that arrive before the child card is created
const pendingSubAgentEvents = new Map<string, { processId: string; event: CLIEvent }[]>()
// Cards waiting to auto-send a permission retry message when their turn completes
const pendingPermissionRetry = new Set<string>()

function findCardByProcessId(cards: Record<string, CardState>, processId: string): CardState | undefined {
  // Return the root card (not a sub-agent virtual card) for this process
  return Object.values(cards).find((c) => c.processId === processId && c.parentCardId === null)
}

function findCardByToolUseId(cards: Record<string, CardState>, toolUseId: string): CardState | undefined {
  return Object.values(cards).find((c) => c.parentToolUseId === toolUseId)
}

const langMap: Record<string, string> = {
  ts: 'typescript', tsx: 'typescriptreact', js: 'javascript', jsx: 'javascriptreact',
  json: 'json', html: 'html', css: 'css', scss: 'scss', less: 'less',
  md: 'markdown', py: 'python', rs: 'rust', go: 'go',
  sh: 'shell', bash: 'shell', zsh: 'shell',
  yml: 'yaml', yaml: 'yaml', toml: 'ini', xml: 'xml', sql: 'sql',
  c: 'c', cpp: 'cpp', h: 'c', hpp: 'cpp', java: 'java', kt: 'kotlin',
  swift: 'swift', rb: 'ruby', php: 'php', r: 'r', lua: 'lua',
  svg: 'xml', graphql: 'graphql',
}
const imageExts = new Set(['png', 'jpg', 'jpeg', 'gif', 'svg', 'webp', 'bmp', 'ico', 'avif'])

function detectFileInfo(filePath: string) {
  const fileName = filePath.split('/').pop() || filePath
  const ext = fileName.split('.').pop()?.toLowerCase() || ''
  const isImage = imageExts.has(ext)
  const basename = filePath.split('/').pop()?.toLowerCase() || ''
  let language = langMap[ext] || 'plaintext'
  if (basename === 'dockerfile') language = 'dockerfile'
  if (basename === 'makefile') language = 'makefile'
  return { fileName, language, isImage }
}

export const useOrbiterStore = create<OrbiterStore>((set, get) => ({
  cards: {},
  projects: {},
  terminals: {},
  quickCommands: {},
  editors: {},
  browsers: {},
  devtools: {},
  databases: {},
  queryCards: {},
  tableCards: {},
  connections: [],
  selectedCardId: null,
  focusNodeId: null,
  zoomToNodeId: null,
  activeEditorId: null,
  focusModeProjectId: null,
  focusModeTabs: [],
  focusModeActiveTabId: null,
  focusModeBottomTabs: [],
  focusModeActiveBottomTabId: null,
  focusModeBottomPanelHeight: 200,
  focusModeBottomCollapsed: false,
  _focusModeProtectedPaths: [],
  sessionName: 'default',
  globalFontScale: 1,
  fontScales: {},
  activeThemeName: 'Orbiter Dark',
  settingsModeActive: false,
  settingsCategory: 'appearance',
  _pendingResume: null,
  _pendingCliTemplates: [],
  canvasFilter: null,
  tutorialActive: false,
  tutorialStep: 0,

  selectCard: (cardId) => set({ selectedCardId: cardId }),
  focusNode: (nodeId) => set({ focusNodeId: nodeId }),
  zoomToNode: (nodeId) => set({ zoomToNodeId: nodeId }),
  setActiveEditor: (editorId) => set({ activeEditorId: editorId }),

  enterFocusMode: (projectId) => {
    const state = get()
    const project = state.projects[projectId]
    if (!project) return

    let fmTabCounter = 0
    const editorTabs: FocusModeTab[] = []
    const bottomTabs: FocusModeTab[] = []
    const protectedPaths: string[] = []

    // Find all children of this project
    const childConns = state.connections.filter((c) => c.source === projectId)
    for (const conn of childConns) {
      const editor = state.editors[conn.target]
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

      const terminal = state.terminals[conn.target]
      if (terminal) {
        bottomTabs.push({
          id: `fm-tab-${++fmTabCounter}`,
          type: 'terminal',
          label: terminal.label,
          cardId: conn.target,
        })
        continue
      }

      const card = state.cards[conn.target]
      if (card) {
        bottomTabs.push({
          id: `fm-tab-${++fmTabCounter}`,
          type: 'claude',
          label: card.label,
          cardId: conn.target,
        })
        continue
      }
      // QuickCommands → skip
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
    // Release protected Monaco model refs
    for (const fp of state._focusModeProtectedPaths) {
      decRef(fp)
    }
    // Also release refs for any tabs added via focusModeOpenFile that weren't in the original set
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
    // Check if tab already exists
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

  createSdkChat: (projectId) => {
    const cardId = `chat-${++cardCounter}`
    const state = get()
    const project = projectId ? state.projects[projectId] : null
    const position = project
      ? { x: (project.position?.x || 100) + 420, y: (project.position?.y || 100) + 200 }
      : (() => { const edge = getRightmostEdge(state); return { x: edge ? edge.x + NODE_GAP : 100, y: edge ? edge.y : 100 } })()

    const newCard: CardState = {
      id: cardId,
      engineType: 'sdk',
      engineId: null,
      processId: '',
      sessionId: null,
      parentCardId: null,
      parentToolUseId: null,
      taskId: null,
      status: 'spawning',
      model: project?.model || 'claude-sonnet-4-6',
      cwd: project?.path || '~',
      label: 'Chat',
      messages: [],
      streamingText: '',
      currentToolUse: null,
      costUsd: 0,
      tokenUsage: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
      startedAt: Date.now(),
      completedAt: null,
      childCardIds: [],
      contextFiles: [],
      pinnedFiles: [],
      planMode: false,
      permissionMode: 'default',
      allowedTools: [],
      position,
    }

    const newConnections = project
      ? [...state.connections, { source: projectId!, target: cardId, toolUseId: `sdk-chat-${cardId}` }]
      : state.connections

    set((s) => ({
      cards: { ...s.cards, [cardId]: newCard },
      connections: newConnections,
      selectedCardId: cardId,
      zoomToNodeId: cardId,
    }))

    // Create the SDK engine in the main process
    window.api.sdkCreate({ model: newCard.model, cwd: project?.path }).then(({ engineId }) => {
      set((s) => {
        const card = s.cards[cardId]
        if (!card) return s
        return {
          cards: {
            ...s.cards,
            [cardId]: { ...card, engineId, status: 'idle' },
          },
        }
      })

      // Listen for SDK events
      const cleanup = window.api.onSdkEvent(engineId, (event) => {
        useOrbiterStore.getState().handleSdkEvent(cardId, event)
      })

      // Store cleanup function for later
      sdkEventCleanups.set(cardId, cleanup)
    }).catch((err: Error) => {
      set((s) => {
        const card = s.cards[cardId]
        if (!card) return s
        return {
          cards: {
            ...s.cards,
            [cardId]: { ...card, status: 'error' },
          },
        }
      })
      console.error('[SDK] Failed to create engine:', err)
    })
  },

  spawnAgentCard: (template, projectId) => {
    const cardId = `agent-${++cardCounter}`
    const state = get()
    const project = projectId ? state.projects[projectId] : null
    const position = project
      ? { x: (project.position?.x || 100) + 420, y: (project.position?.y || 100) + 200 }
      : (() => { const edge = getRightmostEdge(state); return { x: edge ? edge.x + NODE_GAP : 100, y: edge ? edge.y : 100 } })()

    // Use the project's model if available, otherwise template default
    const defaultModel = project?.model || template.model

    const newCard: CardState = {
      id: cardId,
      engineType: 'sdk',
      engineId: null,
      processId: '',
      sessionId: null,
      parentCardId: null,
      parentToolUseId: null,
      taskId: null,
      status: 'spawning',
      model: defaultModel,
      cwd: project?.path || '~',
      label: template.name,
      icon: template.icon,
      templateId: template.id,
      messages: [],
      streamingText: '',
      currentToolUse: null,
      costUsd: 0,
      tokenUsage: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
      startedAt: Date.now(),
      completedAt: null,
      childCardIds: [],
      contextFiles: [],
      pinnedFiles: [],
      planMode: template.planMode || false,
      permissionMode: template.permissionMode,
      allowedTools: template.tools,
      position,
    }

    const newConnections = project
      ? [...state.connections, { source: projectId!, target: cardId, toolUseId: `sdk-agent-${cardId}` }]
      : state.connections

    set((s) => ({
      cards: { ...s.cards, [cardId]: newCard },
      connections: newConnections,
      selectedCardId: cardId,
      zoomToNodeId: cardId,
    }))

    window.api.sdkCreate({
      model: template.model,
      systemPrompt: template.systemPrompt || undefined,
      cwd: project?.path,
      allowedTools: template.tools,
      permissionMode: template.permissionMode,
      maxTurns: template.maxTurns,
    }).then(({ engineId }) => {
      set((s) => {
        const card = s.cards[cardId]
        if (!card) return s
        return {
          cards: { ...s.cards, [cardId]: { ...card, engineId, status: 'idle' } },
        }
      })
      const cleanup = window.api.onSdkEvent(engineId, (event) => {
        useOrbiterStore.getState().handleSdkEvent(cardId, event)
      })
      sdkEventCleanups.set(cardId, cleanup)

      // Auto-add scoped permission rules based on template
      if (template.id === 'planner' && project) {
        window.api.sdkAddPermissionRule(engineId, {
          toolName: 'Write',
          pattern: `${project.path}/plans/**`,
          decision: 'allow',
          description: 'Allow Write to plans/ directory',
        })
        window.api.sdkAddPermissionRule(engineId, {
          toolName: 'Edit',
          pattern: `${project.path}/plans/**`,
          decision: 'allow',
          description: 'Allow Edit in plans/ directory',
        })
      }
    }).catch((err: Error) => {
      console.error('[SDK] Failed to create agent engine:', err.message, err)
      set((s) => {
        const card = s.cards[cardId]
        if (!card) return s
        const errorMsg: ConversationMessage = {
          id: `err-${Date.now()}`,
          role: 'system',
          content: [{ type: 'text', text: `Failed to create engine: ${err.message}` }],
          timestamp: Date.now(),
        }
        return {
          cards: { ...s.cards, [cardId]: { ...card, status: 'idle', messages: [errorMsg] } },
        }
      })
    })

    // Record usage in template store
    import('../stores/template-store').then(({ useTemplateStore }) => {
      useTemplateStore.getState().recordUse(template.id)
    })
  },

  spawnCliFromTemplate: (template, projectId, initialPrompt) => {
    const state = get()
    const project = projectId ? state.projects[projectId] : null

    set((s) => ({
      _pendingCliTemplates: [...s._pendingCliTemplates, { template, projectId }],
    }))

    const config: SpawnConfig = {
      cwd: project?.path || state.projects[Object.keys(state.projects)[0]]?.path || process.cwd?.() || '~',
      model: project?.model || template.model,
      systemPrompt: template.systemPrompt || undefined,
      permissionMode: template.permissionMode,
      allowedTools: template.tools.length > 0 ? template.tools : undefined,
      prompt: initialPrompt || undefined,
    }

    window.api.spawnClaude(config)

    import('../stores/template-store').then(({ useTemplateStore }) => {
      useTemplateStore.getState().recordUse(template.id)
    })
  },

  handleSdkEvent: (cardId, event) => {
    const state = get()
    const card = state.cards[cardId]
    if (!card) return

    switch (event.type) {
      case 'text_delta':
        if (event.text) {
          bufferStreamingText(cardId, event.text)
        }
        break

      case 'text_complete': {
        // Flush any remaining buffered text
        flushStreamingBuffers()
        const currentCard = get().cards[cardId]
        if (!currentCard) break
        // Use event.text (full response from engine) as primary, fall back to streamingText
        const fullText = event.text || currentCard.streamingText
        if (!fullText) break
        const newMessage: ConversationMessage = {
          id: `msg-${Date.now()}`,
          role: 'assistant',
          content: [{ type: 'text', text: fullText }],
          timestamp: Date.now(),
        }
        set((s) => {
          const c = s.cards[cardId]
          if (!c) return s
          return {
            cards: {
              ...s.cards,
              [cardId]: {
                ...c,
                messages: [...c.messages, newMessage],
                streamingText: '',
              },
            },
          }
        })
        break
      }

      case 'usage':
        if (event.usage) {
          set((s) => {
            const c = s.cards[cardId]
            if (!c) return s
            return {
              cards: {
                ...s.cards,
                [cardId]: {
                  ...c,
                  tokenUsage: {
                    input: event.usage!.inputTokens,
                    output: event.usage!.outputTokens,
                    cacheRead: event.usage!.cacheReadTokens || 0,
                    cacheWrite: event.usage!.cacheWriteTokens || 0,
                  },
                },
              },
            }
          })
        }
        break

      case 'status':
        set((s) => {
          const c = s.cards[cardId]
          if (!c) return s
          return {
            cards: {
              ...s.cards,
              [cardId]: { ...c, status: (event.status as CardState['status']) || c.status },
            },
          }
        })
        // Trigger pipeline orchestration on completion
        if (event.status === 'idle') {
          import('../stores/pipeline-store').then(({ usePipelineStore }) => {
            const pipelineStore = usePipelineStore.getState()
            const cards = get().cards
            const deliveries = pipelineStore.onCardCompleted(cardId, cards)
            for (const { targetCardId, message } of deliveries) {
              get().addUserMessage(targetCardId, message)
              get().sendCardMessage(targetCardId, message)
            }
            // Check queued messages for this card
            const queued = pipelineStore.dequeueFor(cardId)
            if (queued) {
              get().addUserMessage(cardId, queued.transformedMessage)
              get().sendCardMessage(cardId, queued.transformedMessage)
            }
          })
        }
        break

      case 'tool_use_start':
        // Show active tool use indicator + add to message history
        set((s) => {
          const c = s.cards[cardId]
          if (!c) return s
          const toolMsg: ConversationMessage = {
            id: `tool-${event.toolUseId || Date.now()}`,
            role: 'assistant',
            content: [{
              type: 'tool_use',
              id: event.toolUseId || '',
              name: event.toolName || '',
              input: (event.toolInput as Record<string, unknown>) || {},
            }],
            timestamp: Date.now(),
          }
          return {
            cards: {
              ...s.cards,
              [cardId]: {
                ...c,
                messages: [...c.messages, toolMsg],
                currentToolUse: {
                  id: event.toolUseId || '',
                  name: event.toolName || '',
                  input: (event.toolInput as Record<string, unknown>) || {},
                  startedAt: Date.now(),
                },
              },
            },
          }
        })
        break

      case 'tool_use_result':
        // Add tool result to messages, clear currentToolUse
        set((s) => {
          const c = s.cards[cardId]
          if (!c) return s
          const resultContent = event.toolResult as { content?: string; isError?: boolean } | string
          const content = typeof resultContent === 'string'
            ? resultContent
            : resultContent?.content || ''
          const isError = typeof resultContent === 'object' ? resultContent?.isError : false
          const resultMsg: ConversationMessage = {
            id: `result-${event.toolUseId || Date.now()}`,
            role: 'system',
            content: [{
              type: 'tool_result',
              toolUseId: event.toolUseId || '',
              content,
              isError,
            }],
            timestamp: Date.now(),
          }
          return {
            cards: {
              ...s.cards,
              [cardId]: {
                ...c,
                messages: [...c.messages, resultMsg],
                currentToolUse: null,
              },
            },
          }
        })
        break

      case 'permission_request':
        console.log('[Store] permission_request received:', event.toolName, event.toolUseId, event.permissionContent?.title)
        // Show permission dialog inline in the card
        set((s) => {
          const c = s.cards[cardId]
          if (!c) return s
          const permMsg: ConversationMessage = {
            id: `perm-${event.toolUseId || Date.now()}`,
            role: 'system',
            content: [{
              type: 'tool_use',
              id: event.toolUseId || '',
              name: `__permission_${event.toolName || ''}`,
              input: {
                ...((event.toolInput as Record<string, unknown>) || {}),
                __permissionContent: event.permissionContent,
                __engineId: c.engineId,
                __toolUseId: event.toolUseId,
              },
            }],
            timestamp: Date.now(),
          }
          return {
            cards: {
              ...s.cards,
              [cardId]: {
                ...c,
                messages: [...c.messages, permMsg],
                currentToolUse: {
                  id: event.toolUseId || '',
                  name: '__permission__', // Permission dialog renders in message history, not currentToolUse
                  input: {},
                  startedAt: Date.now(),
                },
              },
            },
          }
        })
        break

      case 'permission_response':
        // Clear currentToolUse after user responds to permission dialog
        set((s) => {
          const c = s.cards[cardId]
          if (!c) return s
          return {
            cards: {
              ...s.cards,
              [cardId]: { ...c, currentToolUse: null },
            },
          }
        })
        break

      case 'user_question':
        // AskUserQuestion — rendered via the tool_use message already added by tool_use_start
        // The card will show the question widget in its currentToolUse display
        break

      case 'sub_agent_spawn': {
        if (!event.subAgent) break
        const { engineId: childEngineId, label, icon, templateId, model, tools, depth } = event.subAgent
        const parentCard = get().cards[cardId]
        if (!parentCard) break

        const childCardId = `sub-agent-${++cardCounter}`
        const childCard: CardState = {
          id: childCardId,
          engineType: 'sdk',
          engineId: childEngineId,
          processId: '',
          sessionId: null,
          parentCardId: cardId,
          parentToolUseId: null,
          taskId: null,
          status: 'running',
          model: model || parentCard.model,
          cwd: parentCard.cwd,
          label: label || 'Sub-agent',
          icon: icon || '🤖',
          templateId,
          messages: [],
          streamingText: '',
          currentToolUse: null,
          costUsd: 0,
          tokenUsage: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
          startedAt: Date.now(),
          completedAt: null,
          childCardIds: [],
          contextFiles: [],
          pinnedFiles: [],
          planMode: false,
          permissionMode: parentCard.permissionMode,
          allowedTools: tools || parentCard.allowedTools || [],
          position: {
            x: (parentCard.position?.x || 100) + 440,
            y: (parentCard.position?.y || 100) + 60,
          },
        }

        set((s) => ({
          cards: {
            ...s.cards,
            [childCardId]: childCard,
            [cardId]: {
              ...s.cards[cardId],
              childCardIds: [...(s.cards[cardId]?.childCardIds || []), childCardId],
            },
          },
          connections: [
            ...s.connections,
            { source: cardId, target: childCardId, toolUseId: `sub-${childEngineId}` },
          ],
        }))

        // Wire up event listener for the child engine
        const subCleanup = window.api.onSdkEvent(childEngineId, (childEvent) => {
          useOrbiterStore.getState().handleSdkEvent(childCardId, childEvent)
        })
        sdkEventCleanups.set(childCardId, subCleanup)
        break
      }

      case 'error':
        set((s) => {
          const c = s.cards[cardId]
          if (!c) return s
          const errorMsg: ConversationMessage = {
            id: `err-${Date.now()}`,
            role: 'system',
            content: [{ type: 'text', text: `Error: ${event.error}` }],
            timestamp: Date.now(),
          }
          return {
            cards: {
              ...s.cards,
              [cardId]: {
                ...c,
                messages: [...c.messages, errorMsg],
                streamingText: '',
              },
            },
          }
        })
        break
    }
  },

  openProject: (dirPath, model, permissionMode, prompt) => {
    const projectId = `project-${++cardCounter}`
    const dirName = dirPath.split('/').filter(Boolean).pop() || dirPath

    const currentState = get()
    const edge = getRightmostEdge(currentState)
    const position = edge
      ? { x: edge.x + NODE_GAP, y: edge.y }
      : { x: 100, y: 100 }

    const project: ProjectState = {
      id: projectId,
      name: dirName,
      path: dirPath,
      model,
      position
    }

    set((state) => ({
      projects: { ...state.projects, [projectId]: project }
    }))

    // Spawn a Claude instance scoped to this directory
    window.api.spawnClaude({
      cwd: dirPath,
      model,
      permissionMode,
      parentCardId: projectId,
      prompt,
    })
  },

  createProject: async (config) => {
    const projectPath = `${config.destination}/${config.name}`

    // Create project directory
    const mkdirResult = await window.api.createFolder(projectPath)
    if (!mkdirResult.success) {
      throw new Error(mkdirResult.error || 'Failed to create project directory')
    }

    // Write template files
    const { PROJECT_TEMPLATES } = await import('../lib/project-templates')
    const template = PROJECT_TEMPLATES.find((t) => t.id === config.templateId)
    if (template) {
      const pm = config.packageManager as any
      const files = template.files(pm)
      for (const file of files) {
        // Replace placeholder project name in package.json
        const content = file.path === 'package.json'
          ? file.content.replace(/"name": "my-app"/, `"name": "${config.name}"`)
          : file.content
        await window.api.writeFile(`${projectPath}/${file.path}`, content)
      }

      // Write quick command .sh files
      for (const cmd of template.commands) {
        await window.api.writeFile(
          `${projectPath}/.orbiter/commands/${cmd.name}.sh`,
          cmd.command(pm)
        )
      }
    }

    // Git init
    if (config.gitInit) {
      await window.api.gitInit(projectPath)
    }

    // Build the initial prompt
    let prompt = config.initialPrompt
    if (!prompt && template && config.templateId !== 'empty') {
      prompt = `I just created this ${template.label} project called "${config.name}". Read the project files and create a CLAUDE.md with project context. Then briefly introduce yourself and what you can help with.`
    }

    // Open the project (creates project card + Claude card)
    get().openProject(projectPath, config.model, config.permissionMode, prompt)

    // Find the newly created project ID (it's the last one added)
    // Small delay to let the project be added to the store
    await new Promise((r) => setTimeout(r, 100))
    const state = get()
    const projectId = Object.values(state.projects).find((p) => p.path === projectPath)?.id
    if (!projectId) return

    // Open quick commands (if template has commands)
    if (template && template.commands.length > 0) {
      get().openQuickCommands(projectId)
    }

    // Optionally spawn terminal
    if (config.spawnTerminal) {
      get().openTerminal(projectPath, projectId)
    }
  },

  openTerminal: async (cwd, parentProjectId, shell, model) => {
    const state = get()
    const id = `terminal-${++cardCounter}`
    const isClaudeTerminal = shell === 'claude'
    const label = isClaudeTerminal ? 'Claude Terminal' : 'Terminal'

    // Position to the right of the parent project card
    const parent = state.projects[parentProjectId]
    const position = parent
      ? { x: (parent.position?.x || 100) + 380, y: (parent.position?.y || 100) }
      : { x: 100 + (cardCounter - 1) * 420, y: 100 }

    let ptyId: string
    try {
      ptyId = await window.api.spawnTerminal({
        cwd,
        shell,
        model,
        parentProjectId,
        label,
      })
    } catch (err) {
      console.error('[Orbiter] Failed to spawn terminal:', err)
      return
    }

    const terminal: TerminalState = {
      id,
      ptyId,
      cwd,
      shell: shell || 'bash',
      model,
      label,
      parentProjectId,
      status: 'running',
      position,
      createdAt: Date.now(),
    }

    set((state) => ({
      terminals: { ...state.terminals, [id]: terminal },
      connections: [
        ...state.connections,
        { source: parentProjectId, target: id, toolUseId: `terminal-${id}` }
      ],
    }))
  },

  openQuickCommands: (parentProjectId) => {
    const state = get()
    const project = parentProjectId ? state.projects[parentProjectId] : Object.values(state.projects)[0]
    if (!project) return

    // Only allow one quick commands card per project
    const existing = Object.values(state.quickCommands).find((qc) => qc.parentProjectId === project.id)
    if (existing) return

    const id = `quickcmds-${++cardCounter}`
    const position = { x: (project.position?.x || 100) - 340, y: (project.position?.y || 100) }

    set((state) => ({
      quickCommands: {
        ...state.quickCommands,
        [id]: { id, parentProjectId: project.id, position },
      },
      connections: [
        ...state.connections,
        { source: project.id, target: id, toolUseId: `quickcmds-${id}` }
      ],
    }))
  },

  dismissQuickCommands: (id) => {
    set((state) => {
      const { [id]: _, ...rest } = state.quickCommands
      return {
        quickCommands: rest,
        connections: state.connections.filter((c) => c.source !== id && c.target !== id),
      }
    })
  },

  openFileInEditor: (projectId, filePath, options) => {
    const state = get()
    const project = state.projects[projectId]
    if (!project) return

    const { fileName, language, isImage } = detectFileInfo(filePath)
    const isPreview = options?.preview && /\.md$/i.test(filePath)

    // Prefer the active editor if it belongs to this project, otherwise fall back to any editor for this project
    const activeEditor = state.activeEditorId ? state.editors[state.activeEditorId] : null
    const existing = (activeEditor && activeEditor.parentProjectId === projectId)
      ? activeEditor
      : Object.values(state.editors).find((e) => e.parentProjectId === projectId)

    if (existing) {
      // Check if file is already an open tab (match preview mode too)
      const tabIdx = existing.tabs.findIndex((t) => t.filePath === filePath && !!t.isPreview === !!isPreview)
      if (tabIdx >= 0) {
        set((state) => ({
          activeEditorId: existing.id,
          editors: {
            ...state.editors,
            [existing.id]: { ...state.editors[existing.id], activeTabIndex: tabIdx }
          }
        }))
      } else {
        // Add new tab
        set((state) => {
          const editor = state.editors[existing.id]
          const newTabs = [...editor.tabs, { filePath, fileName, isDirty: false, language, isImage, isPreview }]
          return {
            activeEditorId: existing.id,
            editors: {
              ...state.editors,
              [existing.id]: { ...editor, tabs: newTabs, activeTabIndex: newTabs.length - 1 }
            }
          }
        })
      }
      return
    }

    // Create new editor card
    const id = `editor-${++cardCounter}`
    const position = {
      x: (project.position?.x || 100) + 380,
      y: (project.position?.y || 100) + 200
    }

    const editor: EditorState = {
      id,
      parentProjectId: projectId,
      tabs: [{ filePath, fileName, isDirty: false, language, isImage, isPreview }],
      activeTabIndex: 0,
      position,
    }

    set((state) => ({
      activeEditorId: id,
      editors: { ...state.editors, [id]: editor },
      connections: [
        ...state.connections,
        { source: projectId, target: id, toolUseId: `editor-${id}` }
      ],
    }))
  },

  openFileInNewEditor: (projectId, filePath) => {
    const state = get()
    const project = state.projects[projectId]
    if (!project) return

    const { fileName, language, isImage } = detectFileInfo(filePath)

    // Always create a new editor card
    const id = `editor-${++cardCounter}`
    const existingCount = Object.values(state.editors).filter((e) => e.parentProjectId === projectId).length
    const position = {
      x: (project.position?.x || 100) + 380,
      y: (project.position?.y || 100) + 200 + existingCount * 60
    }

    const editor: EditorState = {
      id,
      parentProjectId: projectId,
      tabs: [{ filePath, fileName, isDirty: false, language, isImage }],
      activeTabIndex: 0,
      position,
    }

    set((state) => ({
      activeEditorId: id,
      editors: { ...state.editors, [id]: editor },
      connections: [
        ...state.connections,
        { source: projectId, target: id, toolUseId: `editor-${id}` }
      ],
    }))
  },

  closeEditorTab: (editorId, tabIndex) => {
    set((state) => {
      const editor = state.editors[editorId]
      if (!editor) return state

      const newTabs = editor.tabs.filter((_, i) => i !== tabIndex)

      // If no tabs left, dismiss the editor
      if (newTabs.length === 0) {
        const { [editorId]: _, ...rest } = state.editors
        return {
          activeEditorId: state.activeEditorId === editorId ? null : state.activeEditorId,
          editors: rest,
          connections: state.connections.filter((c) => c.source !== editorId && c.target !== editorId),
        }
      }

      // Adjust active tab index
      let newActiveIndex = editor.activeTabIndex
      if (tabIndex < newActiveIndex) {
        newActiveIndex--
      } else if (tabIndex === newActiveIndex) {
        newActiveIndex = Math.min(newActiveIndex, newTabs.length - 1)
      }

      return {
        editors: {
          ...state.editors,
          [editorId]: { ...editor, tabs: newTabs, activeTabIndex: newActiveIndex }
        }
      }
    })
  },

  setActiveTab: (editorId, tabIndex) => {
    set((state) => {
      const editor = state.editors[editorId]
      if (!editor) return state
      return {
        activeEditorId: editorId,
        editors: { ...state.editors, [editorId]: { ...editor, activeTabIndex: tabIndex } }
      }
    })
  },

  markEditorDirty: (editorId, filePath, dirty) => {
    set((state) => {
      const editor = state.editors[editorId]
      if (!editor) return state
      const newTabs = editor.tabs.map((t) =>
        t.filePath === filePath ? { ...t, isDirty: dirty } : t
      )
      return {
        editors: { ...state.editors, [editorId]: { ...editor, tabs: newTabs } }
      }
    })
  },

  dismissEditor: (editorId) => {
    set((state) => {
      const { [editorId]: _, ...rest } = state.editors
      // Clean up focus mode editor tabs that reference files from this editor
      const editor = state.editors[editorId]
      const editorFilePaths = editor ? new Set(editor.tabs.map((t) => t.filePath)) : new Set<string>()
      const newFocusTabs = state.focusModeTabs.filter((t) => !t.filePath || !editorFilePaths.has(t.filePath))
      let newFocusActive = state.focusModeActiveTabId
      if (newFocusActive && !newFocusTabs.find((t) => t.id === newFocusActive)) {
        newFocusActive = newFocusTabs[0]?.id || null
      }
      return {
        activeEditorId: state.activeEditorId === editorId ? null : state.activeEditorId,
        editors: rest,
        connections: state.connections.filter((c) => c.source !== editorId && c.target !== editorId),
        focusModeTabs: newFocusTabs,
        focusModeActiveTabId: newFocusActive,
      }
    })
  },

  openBrowser: (url, parentProjectId, linkedTerminalId, fileServerId) => {
    const state = get()
    const project = state.projects[parentProjectId]
    const id = `browser-${++cardCounter}`
    const position = project
      ? { x: (project.position?.x || 100) + 380, y: (project.position?.y || 100) + 100 }
      : { x: 100 + (cardCounter - 1) * 420, y: 100 }

    const browser: BrowserState = {
      id,
      url,
      label: 'Browser',
      parentProjectId,
      linkedTerminalId: linkedTerminalId || null,
      fileServerId,
      position,
    }

    // Connect browser to its linked terminal (not the project — cascade handles cleanup)
    const newConnections = [...state.connections]
    if (linkedTerminalId) {
      newConnections.push({ source: linkedTerminalId, target: id, toolUseId: `browser-${id}` })
    } else {
      // No terminal link — connect to project as fallback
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
      return {
        browsers: { ...state.browsers, [browserId]: { ...browser, url } }
      }
    })
  },

  openDevTools: (browserCardId, browserWebContentsId) => {
    const state = get()
    const browser = state.browsers[browserCardId]
    if (!browser) return

    // Check if devtools already open for this browser
    const existing = Object.values(state.devtools).find((d) => d.browserCardId === browserCardId)
    if (existing) return

    const id = `devtools-${++cardCounter}`
    const position = browser.position
      ? { x: browser.position.x + (browser.size?.width || 640) + 40, y: browser.position.y }
      : { x: 800, y: 100 }

    const dt: DevToolsState = {
      id,
      browserCardId,
      browserWebContentsId,
      label: `DevTools: ${browser.label}`,
      position,
    }

    set((s) => ({
      devtools: { ...s.devtools, [id]: dt },
      connections: [
        ...s.connections,
        { source: browserCardId, target: id, toolUseId: `devtools-${id}` },
      ],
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

    // Stop associated file server if any
    if (browser.fileServerId) {
      window.api.stopFileServer(browser.fileServerId).catch(() => {})
    }

    // Cascade: close DevTools linked to this browser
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
        connections: s.connections.filter(
          (c) => c.source !== browserId && c.target !== browserId
        ),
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

  dismissTerminal: (terminalId) => {
    const state = get()
    const terminal = state.terminals[terminalId]
    if (!terminal) return

    // Kill PTY if still running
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

      return {
        terminals: newTerminals,
        connections: s.connections.filter(
          (c) => c.source !== terminalId && c.target !== terminalId
        ),
        focusModeBottomTabs: newBottomTabs,
        focusModeActiveBottomTabId: newBottomActive,
      }
    })
  },

  handleSpawned: (processId, config) => {
    const state = get()

    // Check if this is a resume — reconnect to existing card
    if (state._pendingResume) {
      const { cardId } = state._pendingResume
      set((state) => ({
        cards: {
          ...state.cards,
          [cardId]: {
            ...state.cards[cardId],
            processId,
            status: 'running',
          }
        },
        _pendingResume: null,
      }))
      return
    }

    const id = `card-${++cardCounter}`

    // Check if this is a template-driven CLI spawn — shift first entry from queue
    const pendingTemplate = state._pendingCliTemplates[0] || null

    // Check if this is a project-linked spawn
    const templateProject = pendingTemplate?.projectId ? state.projects[pendingTemplate.projectId] : null
    const parentProject = config.parentCardId ? state.projects[config.parentCardId] : (templateProject || null)
    const parentProjectId = pendingTemplate?.projectId || config.parentCardId || null

    let position: { x: number; y: number }
    if (parentProject) {
      position = { x: (parentProject.position?.x || 100), y: (parentProject.position?.y || 100) + 450 }
    } else {
      position = { x: 100 + (cardCounter - 1) * 420, y: 100 }
    }

    const dirName = config.cwd.split('/').filter(Boolean).pop() || 'Claude'
    const label = pendingTemplate
      ? pendingTemplate.template.name
      : (parentProject ? dirName : `Claude ${cardCounter}`)
    const icon = pendingTemplate?.template.icon
    const templateId = pendingTemplate?.template.id

    const card: CardState = {
      id,
      engineType: 'cli',
      engineId: null,
      processId,
      sessionId: null,
      parentCardId: parentProject ? null : (config.parentCardId || null),
      parentToolUseId: null,
      taskId: null,
      status: 'idle',
      model: config.model || 'default',
      cwd: config.cwd,
      label,
      icon,
      templateId,
      messages: [],
      streamingText: '',
      currentToolUse: null,
      costUsd: 0,
      tokenUsage: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
      startedAt: Date.now(),
      completedAt: null,
      childCardIds: [],
      contextFiles: [],
      pinnedFiles: [],
      planMode: false,
      permissionMode: config.permissionMode || 'default',
      allowedTools: config.allowedTools || [],
      position
    }

    const newConnections = parentProjectId
      ? [...state.connections, { source: parentProjectId, target: id, toolUseId: `project-${id}` }]
      : state.connections

    set((state) => ({
      cards: { ...state.cards, [id]: card },
      connections: newConnections,
      selectedCardId: id,
      _pendingCliTemplates: pendingTemplate ? state._pendingCliTemplates.slice(1) : state._pendingCliTemplates,
    }))
  },

  handleEvent: (processId, event) => {
    // Debug: log all events to diagnose sub-agent routing
    if (event.type === 'system' && 'subtype' in event) {
      console.log(`[Store] system event: subtype=${(event as { subtype: string }).subtype}`, JSON.stringify(event).substring(0, 300))
    }
    if (event.type === 'assistant') {
      const ae = event as CLIAssistantEvent
      const agentBlocks = ae.message.content.filter((b) => b.type === 'tool_use' && b.name === 'Agent')
      if (agentBlocks.length > 0) {
        console.log(`[Store] assistant event has ${agentBlocks.length} Agent tool_use(s), parent_tool_use_id=${ae.parent_tool_use_id}`)
      }
    }
    if ('parent_tool_use_id' in event && (event as { parent_tool_use_id: string | null }).parent_tool_use_id !== null) {
      console.log(`[Store] event with parent_tool_use_id=${(event as { parent_tool_use_id: string }).parent_tool_use_id}, type=${event.type}`)
    }

    // Handle task_notification directly - mark child card as completed
    if (event.type === 'system' && 'subtype' in event) {
      const sysEvent = event as { subtype: string; tool_use_id?: string; status?: string; task_id?: string }
      if (sysEvent.subtype === 'task_notification' && sysEvent.tool_use_id) {
        set((state) => {
          const childCard = findCardByToolUseId(state.cards, sysEvent.tool_use_id!)
          if (!childCard) return state
          console.log(`[Store] task_notification completing card ${childCard.id} status=${sysEvent.status}`)
          return {
            cards: {
              ...state.cards,
              [childCard.id]: {
                ...state.cards[childCard.id],
                status: sysEvent.status === 'completed' ? 'completed' : 'error',
                completedAt: Date.now(),
                currentToolUse: null,
                streamingText: ''
              }
            }
          }
        })
      }
    }

    const state = get()

    // For sub-agent events, find the child card
    const parentToolUseId = 'parent_tool_use_id' in event ? (event as { parent_tool_use_id?: string | null }).parent_tool_use_id : null
    if (parentToolUseId) {
      const childCard = findCardByToolUseId(state.cards, parentToolUseId)
      if (childCard) {
        // Don't route events to completed/error cards
        if (childCard.status === 'completed' || childCard.status === 'error') {
          return
        }
        processEventForCard(childCard.id, event, set)
        return
      }
      // Child card doesn't exist yet — buffer the event for replay when it's created
      const buf = pendingSubAgentEvents.get(parentToolUseId) || []
      buf.push({ processId, event })
      pendingSubAgentEvents.set(parentToolUseId, buf)
      return
    }

    // Find the root card for this process
    const card = findCardByProcessId(state.cards, processId)
    if (!card) return

    processEventForCard(card.id, event, set)
  },

  handleTurnComplete: (processId, code) => {
    // Flush any buffered streaming text before finalizing the turn
    flushStreamingBuffers()

    const prevState = get()
    const prevCard = findCardByProcessId(prevState.cards, processId)

    set((state) => {
      const card = findCardByProcessId(state.cards, processId)
      if (!card) return state

      return {
        cards: {
          ...state.cards,
          [card.id]: {
            ...card,
            status: code === 0 ? 'idle' : 'error',
            currentToolUse: null,
            streamingText: ''
          }
        }
      }
    })

    // Auto-retry after permission approval
    if (prevCard && pendingPermissionRetry.has(prevCard.id)) {
      pendingPermissionRetry.delete(prevCard.id)
      setTimeout(() => {
        const card = get().cards[prevCard.id]
        if (!card || (card.status !== 'idle' && card.status !== 'error')) return
        const retryMsg = 'Permission granted. Please proceed.'
        get().addUserMessage(prevCard.id, retryMsg)
        // Pass current allowedTools as extraArgs so the stale ClaudeProcess config
        // doesn't suppress the newly-granted tool permission
        const toolArgs = card.allowedTools.flatMap((t) => ['--allowedTools', t])
        if (card.processId) {
          window.api.sendMessage(card.processId, retryMsg, toolArgs)
        } else {
          get().sendCardMessage(prevCard.id, retryMsg)
        }
      }, 150)
    }

    // Trigger pipeline orchestration on completion (same as SDK handler)
    if (prevCard && code === 0) {
      import('../stores/pipeline-store').then(({ usePipelineStore }) => {
        const pipelineStore = usePipelineStore.getState()
        const cards = get().cards
        const deliveries = pipelineStore.onCardCompleted(prevCard.id, cards)
        for (const { targetCardId, message } of deliveries) {
          get().addUserMessage(targetCardId, message)
          get().sendCardMessage(targetCardId, message)
        }
        // Check queued messages for this card
        const queued = pipelineStore.dequeueFor(prevCard.id)
        if (queued) {
          get().addUserMessage(prevCard.id, queued.transformedMessage)
          get().sendCardMessage(prevCard.id, queued.transformedMessage)
        }
      })
    }

    // Announce to screen readers
    if (prevCard) {
      announceToScreenReader(`${prevCard.label} ${code === 0 ? 'completed' : 'encountered an error'}`)
    }
  },

  handleSubAgentSpawned: (info) => {
    const state = get()
    const parentCard = findCardByProcessId(state.cards, info.parentProcessId)
    if (!parentCard) return

    const id = `card-${++cardCounter}`
    const childCard: CardState = {
      id,
      engineType: 'cli',
      engineId: null,
      processId: info.parentProcessId, // Same process, virtual card
      sessionId: null,
      parentCardId: parentCard.id,
      parentToolUseId: info.toolUseId,
      taskId: info.taskId,
      status: 'running',
      model: parentCard.model,
      cwd: parentCard.cwd,
      label: info.description || `Sub-agent ${cardCounter}`,
      messages: [],
      streamingText: '',
      currentToolUse: null,
      costUsd: 0,
      tokenUsage: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
      startedAt: Date.now(),
      completedAt: null,
      childCardIds: [],
      contextFiles: [],
      pinnedFiles: [],
      planMode: false,
      permissionMode: parentCard.permissionMode,
      allowedTools: parentCard.allowedTools,
      position: {
        x: (parentCard.position?.x || 100) + (parentCard.childCardIds.length * 420),
        y: (parentCard.position?.y || 100) + 500
      }
    }

    set((state) => ({
      cards: {
        ...state.cards,
        [id]: childCard,
        [parentCard.id]: {
          ...state.cards[parentCard.id],
          childCardIds: [...state.cards[parentCard.id].childCardIds, id]
        }
      },
      connections: [
        ...state.connections,
        { source: parentCard.id, target: id, toolUseId: info.toolUseId }
      ]
    }))

    // Replay any buffered events that arrived before this card existed
    const buffered = pendingSubAgentEvents.get(info.toolUseId)
    if (buffered) {
      pendingSubAgentEvents.delete(info.toolUseId)
      for (const { event } of buffered) {
        processEventForCard(id, event, set)
      }
    }
  },

  dismissProject: (projectId) => {
    const state = get()
    const project = state.projects[projectId]
    if (!project) return

    // Exit focus mode if this project is focused
    if (state.focusModeProjectId === projectId) {
      get().exitFocusMode()
    }

    // Collect all child IDs from connections where source is the project
    const removedIds = new Set<string>([projectId])
    const collectChildren = (parentId: string) => {
      for (const conn of state.connections) {
        if (conn.source === parentId && !removedIds.has(conn.target)) {
          removedIds.add(conn.target)
          collectChildren(conn.target) // recurse for sub-agent cards
        }
      }
    }
    collectChildren(projectId)

    // Also collect sub-agent cards via parentCardId
    for (const card of Object.values(state.cards)) {
      if (card.parentCardId && removedIds.has(card.parentCardId)) {
        removedIds.add(card.id)
      }
    }

    // Kill running Claude processes
    for (const id of removedIds) {
      const card = state.cards[id]
      if (card && card.processId && (card.status === 'running' || card.status === 'spawning')) {
        window.api.stopClaude(card.processId)
      }
    }

    // Kill running terminal PTYs
    for (const id of removedIds) {
      const terminal = state.terminals[id]
      if (terminal && terminal.status === 'running' && terminal.ptyId) {
        window.api.killTerminal(terminal.ptyId)
      }
    }

    // Stop file servers for associated browsers
    for (const id of removedIds) {
      const browser = state.browsers[id]
      if (browser?.fileServerId) {
        window.api.stopFileServer(browser.fileServerId).catch(() => {})
      }
    }

    // Unwatch project directory
    window.api.unwatchDirectory(project.path)

    // Clean up pending sub-agent event buffer
    for (const card of Object.values(state.cards)) {
      if (removedIds.has(card.id) && card.parentToolUseId) {
        pendingSubAgentEvents.delete(card.parentToolUseId)
      }
    }

    set((state) => {
      const newCards = { ...state.cards }
      const newTerminals = { ...state.terminals }
      const newEditors = { ...state.editors }
      const newQuickCommands = { ...state.quickCommands }
      const newBrowsers = { ...state.browsers }
      const { [projectId]: _, ...newProjects } = state.projects

      for (const id of removedIds) {
        delete newCards[id]
        delete newTerminals[id]
        delete newEditors[id]
        delete newQuickCommands[id]
        delete newBrowsers[id]
      }

      const newConnections = state.connections.filter(
        (c) => !removedIds.has(c.source) && !removedIds.has(c.target)
      )

      // Clean up focus mode tabs
      const removedEditorPaths = new Set<string>()
      for (const id of removedIds) {
        const editor = state.editors[id]
        if (editor) {
          for (const tab of editor.tabs) {
            removedEditorPaths.add(tab.filePath)
          }
        }
      }
      const newFocusTabs = state.focusModeTabs.filter(
        (t) => !t.filePath || !removedEditorPaths.has(t.filePath)
      )
      let newFocusActive = state.focusModeActiveTabId
      if (newFocusActive && !newFocusTabs.find((t) => t.id === newFocusActive)) {
        newFocusActive = newFocusTabs[0]?.id || null
      }

      const newBottomTabs = state.focusModeBottomTabs.filter(
        (t) => !removedIds.has(t.cardId)
      )
      let newBottomActive = state.focusModeActiveBottomTabId
      if (newBottomActive && !newBottomTabs.find((t) => t.id === newBottomActive)) {
        newBottomActive = newBottomTabs[0]?.id || null
      }

      return {
        projects: newProjects,
        cards: newCards,
        terminals: newTerminals,
        editors: newEditors,
        quickCommands: newQuickCommands,
        browsers: newBrowsers,
        connections: newConnections,
        selectedCardId: removedIds.has(state.selectedCardId || '') ? null : state.selectedCardId,
        activeEditorId: removedIds.has(state.activeEditorId || '') ? null : state.activeEditorId,
        focusModeTabs: newFocusTabs,
        focusModeActiveTabId: newFocusActive,
        focusModeBottomTabs: newBottomTabs,
        focusModeActiveBottomTabId: newBottomActive,
      }
    })
  },

  dockProject: (projectId) => {
    const state = get()
    if (state.focusModeProjectId) return // disabled during focus mode
    const project = state.projects[projectId]
    if (!project || project.docked) return

    // Collect all child IDs
    const childIds = new Set<string>()
    const collectChildren = (parentId: string) => {
      for (const conn of state.connections) {
        if (conn.source === parentId && !childIds.has(conn.target)) {
          childIds.add(conn.target)
          collectChildren(conn.target)
        }
      }
    }
    collectChildren(projectId)

    // Compute project center
    const px = (project.position?.x || 100) + 160
    const py = (project.position?.y || 100) + 190

    // Calculate offsets for each child
    const offsets: Record<string, { x: number; y: number }> = {}
    for (const childId of childIds) {
      const child = state.cards[childId] || state.terminals[childId] || state.editors[childId]
        || state.quickCommands[childId] || state.browsers[childId]
      if (child?.position) {
        offsets[childId] = {
          x: child.position.x - px,
          y: child.position.y - py,
        }
      }
    }

    set((state) => ({
      projects: {
        ...state.projects,
        [projectId]: { ...state.projects[projectId], docked: true, dockedChildOffsets: offsets }
      }
    }))
  },

  undockProject: (projectId) => {
    const state = get()
    if (state.focusModeProjectId) return
    const project = state.projects[projectId]
    if (!project || !project.docked) return

    const offsets = project.dockedChildOffsets || {}
    const px = (project.position?.x || 100) + 160
    const py = (project.position?.y || 100) + 190

    // Restore child positions
    set((state) => {
      const newCards = { ...state.cards }
      const newTerminals = { ...state.terminals }
      const newEditors = { ...state.editors }
      const newQuickCommands = { ...state.quickCommands }
      const newBrowsers = { ...state.browsers }

      for (const [childId, offset] of Object.entries(offsets)) {
        const pos = { x: px + offset.x, y: py + offset.y }
        if (newCards[childId]) newCards[childId] = { ...newCards[childId], position: pos }
        if (newTerminals[childId]) newTerminals[childId] = { ...newTerminals[childId], position: pos }
        if (newEditors[childId]) newEditors[childId] = { ...newEditors[childId], position: pos }
        if (newQuickCommands[childId]) newQuickCommands[childId] = { ...newQuickCommands[childId], position: pos }
        if (newBrowsers[childId]) newBrowsers[childId] = { ...newBrowsers[childId], position: pos }
      }

      return {
        projects: {
          ...state.projects,
          [projectId]: { ...state.projects[projectId], docked: false, dockedChildOffsets: undefined }
        },
        cards: newCards,
        terminals: newTerminals,
        editors: newEditors,
        quickCommands: newQuickCommands,
        browsers: newBrowsers,
      }
    })
  },

  dockAll: () => {
    const state = get()
    if (state.focusModeProjectId) return
    for (const project of Object.values(state.projects)) {
      if (!project.docked && !project.isTutorial) {
        get().dockProject(project.id)
      }
    }
  },

  undockAll: () => {
    const state = get()
    if (state.focusModeProjectId) return
    for (const project of Object.values(state.projects)) {
      if (project.docked) {
        get().undockProject(project.id)
      }
    }
  },

  dismissCard: (cardId) => {
    // Stop running process before removing
    const card = get().cards[cardId]
    if (card?.engineType === 'sdk' && card.engineId) {
      window.api.sdkDestroy(card.engineId).catch(() => {})
      const cleanup = sdkEventCleanups.get(cardId)
      if (cleanup) { cleanup(); sdkEventCleanups.delete(cardId) }
    } else if (card?.engineType === 'sdk') {
      // SDK card without an engine ID (still spawning) — just clean up
      const cleanup = sdkEventCleanups.get(cardId)
      if (cleanup) { cleanup(); sdkEventCleanups.delete(cardId) }
    } else if (card?.processId && (card.status === 'running' || card.status === 'spawning')) {
      window.api.stopClaude(card.processId)
    }

    set((state) => {
      const card = state.cards[cardId]
      if (!card) return state

      // Remove card from parent's childCardIds
      const newCards = { ...state.cards }
      if (card.parentCardId && newCards[card.parentCardId]) {
        newCards[card.parentCardId] = {
          ...newCards[card.parentCardId],
          childCardIds: newCards[card.parentCardId].childCardIds.filter((id) => id !== cardId)
        }
      }
      delete newCards[cardId]

      // Remove connections involving this card
      const newConnections = state.connections.filter(
        (c) => c.source !== cardId && c.target !== cardId
      )

      // Clean up focus mode bottom tabs
      const newBottomTabs = state.focusModeBottomTabs.filter((t) => t.cardId !== cardId)
      let newBottomActive = state.focusModeActiveBottomTabId
      if (newBottomActive && !newBottomTabs.find((t) => t.id === newBottomActive)) {
        newBottomActive = newBottomTabs[0]?.id || null
      }

      return {
        cards: newCards,
        connections: newConnections,
        selectedCardId: state.selectedCardId === cardId ? null : state.selectedCardId,
        focusModeBottomTabs: newBottomTabs,
        focusModeActiveBottomTabId: newBottomActive,
      }
    })
  },

  resetCard: (cardId) => {
    const card = get().cards[cardId]
    if (!card) return

    // Stop any running process
    if (card.processId && (card.status === 'running' || card.status === 'spawning')) {
      window.api.stopClaude(card.processId)
    }

    // Clear messages, session, cost — keep template/label/position/tools
    set((state) => {
      const c = state.cards[cardId]
      if (!c) return state
      return {
        cards: {
          ...state.cards,
          [cardId]: {
            ...c,
            messages: [],
            streamingText: '',
            currentToolUse: null,
            sessionId: null,
            processId: '',
            status: 'idle' as const,
            costUsd: 0,
            tokenUsage: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
            completedAt: null,
            startedAt: Date.now(),
          },
        },
      }
    })
  },

  togglePlanMode: (cardId) => {
    set((state) => {
      const card = state.cards[cardId]
      if (!card) return state
      return { cards: { ...state.cards, [cardId]: { ...card, planMode: !card.planMode } } }
    })
  },

  setCardPermissionMode: (cardId, mode) => {
    set((state) => {
      const card = state.cards[cardId]
      if (!card) return state
      return { cards: { ...state.cards, [cardId]: { ...card, permissionMode: mode } } }
    })
  },

  setCardAllowedTools: (cardId, tools) => {
    set((state) => {
      const card = state.cards[cardId]
      if (!card) return state
      return { cards: { ...state.cards, [cardId]: { ...card, allowedTools: tools } } }
    })
  },

  addContextFile: (cardId, filePath) => {
    set((state) => {
      const card = state.cards[cardId]
      if (!card || card.contextFiles.includes(filePath)) return state
      return {
        cards: {
          ...state.cards,
          [cardId]: { ...card, contextFiles: [...card.contextFiles, filePath] }
        }
      }
    })
  },

  removeContextFile: (cardId, filePath) => {
    set((state) => {
      const card = state.cards[cardId]
      if (!card) return state
      return {
        cards: {
          ...state.cards,
          [cardId]: { ...card, contextFiles: card.contextFiles.filter((f) => f !== filePath) }
        }
      }
    })
  },

  pinFile: (cardId, filePath) => {
    set((state) => {
      const card = state.cards[cardId]
      if (!card) return state
      if (card.pinnedFiles.includes(filePath)) return state
      if (card.pinnedFiles.length >= 10) return state // max 10 pinned files
      return {
        cards: {
          ...state.cards,
          [cardId]: { ...card, pinnedFiles: [...card.pinnedFiles, filePath] }
        }
      }
    })
  },

  unpinFile: (cardId, filePath) => {
    set((state) => {
      const card = state.cards[cardId]
      if (!card) return state
      return {
        cards: {
          ...state.cards,
          [cardId]: { ...card, pinnedFiles: card.pinnedFiles.filter((f) => f !== filePath) }
        }
      }
    })
  },

  unpinAllFiles: (cardId) => {
    set((state) => {
      const card = state.cards[cardId]
      if (!card) return state
      return {
        cards: {
          ...state.cards,
          [cardId]: { ...card, pinnedFiles: [] }
        }
      }
    })
  },

  addUserMessage: (cardId, text) => {
    set((state) => {
      const card = state.cards[cardId]
      if (!card) return state
      const msg: ConversationMessage = {
        id: `user-${Date.now()}`,
        role: 'user',
        content: [{ type: 'text', text }],
        timestamp: Date.now()
      }
      return {
        cards: {
          ...state.cards,
          [cardId]: { ...card, messages: [...card.messages, msg] }
        }
      }
    })
  },

  sendCardMessage: async (cardId, message) => {
    const state = get()
    const card = state.cards[cardId]
    if (!card) return

    // Prepend pinned file contents to every message
    let fullMessage = message
    if (card.pinnedFiles.length > 0) {
      const pinnedParts: string[] = []
      for (const filePath of card.pinnedFiles) {
        try {
          const result = await window.api.readFile(filePath)
          if (result.success && result.content) {
            const name = filePath.split('/').pop() || filePath
            pinnedParts.push(`[Pinned context — ${name}]\n${result.content}\n[End pinned context]`)
          }
        } catch { /* skip unreadable files */ }
      }
      if (pinnedParts.length > 0) {
        fullMessage = pinnedParts.join('\n\n') + '\n\n' + message
      }
    }

    // SDK card — send via SDK engine
    if (card.engineType === 'sdk' && card.engineId) {
      // Set running status immediately (engine also sends status event, but IPC has latency)
      set((s) => ({
        cards: { ...s.cards, [cardId]: { ...s.cards[cardId], status: 'running' as const } },
      }))
      window.api.sdkSendMessage(card.engineId, fullMessage)
      return
    }

    if (card.processId) {
      // Active CLI process — send directly
      const extraArgs: string[] = []
      if (card.planMode) {
        extraArgs.push('--permission-mode', 'plan')
      }
      if (card.allowedTools.length > 0) {
        for (const tool of card.allowedTools) {
          extraArgs.push('--allowedTools', tool)
        }
      }
      window.api.sendMessage(card.processId, fullMessage, extraArgs.length > 0 ? extraArgs : undefined)
    } else {
      // Restored card with no process — re-spawn with session resume
      // Find the project connection to get permissionMode context
      const conn = state.connections.find((c) => c.target === cardId)
      const project = conn ? state.projects[conn.source] : null

      const config: SpawnConfig = {
        cwd: card.cwd,
        model: card.model !== 'default' ? card.model : undefined,
        prompt: fullMessage,
        permissionMode: card.permissionMode,
        allowedTools: card.allowedTools.length > 0 ? card.allowedTools : undefined,
        parentCardId: project?.id,
        resumeSessionId: card.sessionId || undefined,
        extraArgs: card.planMode ? ['--permission-mode', 'plan'] : undefined,
      }

      // Store the sessionId so the process can resume
      // The process manager will handle --resume via the sessionId on the card
      window.api.spawnClaude(config)

      // Link the new processId back to this card when spawned.
      set((state) => ({
        cards: {
          ...state.cards,
          [cardId]: { ...state.cards[cardId], status: 'spawning' }
        },
        _pendingResume: { cardId, sessionId: card.sessionId }
      }))
    }
  },

  respondToCliPermission: (cardId, requestId, allow) => {
    const card = get().cards[cardId]
    if (!card) return

    // Find the permission message to get the tool name
    let toolName = 'Write'
    for (const m of card.messages) {
      for (const c of m.content) {
        if (c.type === 'cli_permission' && c.requestId === requestId) {
          toolName = c.toolName
        }
      }
    }

    // Mark the permission message as resolved and add tool to allowedTools if approved
    set((state) => {
      const c = state.cards[cardId]
      if (!c) return state
      const newAllowedTools = allow && !c.allowedTools.includes(toolName)
        ? [...c.allowedTools, toolName]
        : c.allowedTools
      return {
        cards: {
          ...state.cards,
          [cardId]: {
            ...c,
            allowedTools: newAllowedTools,
            messages: c.messages.map((m) => ({
              ...m,
              content: m.content.map((cont) =>
                cont.type === 'cli_permission' && cont.requestId === requestId
                  ? { ...cont, resolved: true, decision: allow ? 'allow' as const : 'deny' as const }
                  : cont
              )
            }))
          }
        }
      }
    })

    if (allow) {
      // Re-read card after the set() above to get updated allowedTools
      const updatedCard = get().cards[cardId]
      if (!updatedCard) return

      // If card is already idle (process was stopped on permission error),
      // send the retry immediately. sendCardMessage already passes
      // card.allowedTools as --allowedTools flags.
      if (updatedCard.status === 'idle' || updatedCard.status === 'error') {
        const retryMsg = 'Permission granted. Please proceed with the original task.'
        get().addUserMessage(cardId, retryMsg)
        get().sendCardMessage(cardId, retryMsg)
      } else {
        // Process still running — queue retry for when turn completes
        pendingPermissionRetry.add(cardId)
      }
    }
  },

  updateNodePosition: (nodeId, position) => {
    set((state) => {
      if (state.cards[nodeId]) {
        return { cards: { ...state.cards, [nodeId]: { ...state.cards[nodeId], position } } }
      }
      if (state.projects[nodeId]) {
        return { projects: { ...state.projects, [nodeId]: { ...state.projects[nodeId], position } } }
      }
      if (state.terminals[nodeId]) {
        return { terminals: { ...state.terminals, [nodeId]: { ...state.terminals[nodeId], position } } }
      }
      if (state.quickCommands[nodeId]) {
        return { quickCommands: { ...state.quickCommands, [nodeId]: { ...state.quickCommands[nodeId], position } } }
      }
      if (state.editors[nodeId]) {
        return { editors: { ...state.editors, [nodeId]: { ...state.editors[nodeId], position } } }
      }
      if (state.browsers[nodeId]) {
        return { browsers: { ...state.browsers, [nodeId]: { ...state.browsers[nodeId], position } } }
      }
      if (state.databases[nodeId]) {
        return { databases: { ...state.databases, [nodeId]: { ...state.databases[nodeId], position } } }
      }
      if (state.queryCards[nodeId]) {
        return { queryCards: { ...state.queryCards, [nodeId]: { ...state.queryCards[nodeId], position } } }
      }
      if (state.tableCards[nodeId]) {
        return { tableCards: { ...state.tableCards, [nodeId]: { ...state.tableCards[nodeId], position } } }
      }
      return state
    })
  },

  updateNodeSize: (nodeId, size) => {
    set((state) => {
      if (state.cards[nodeId]) {
        return { cards: { ...state.cards, [nodeId]: { ...state.cards[nodeId], size } } }
      }
      if (state.projects[nodeId]) {
        return { projects: { ...state.projects, [nodeId]: { ...state.projects[nodeId], size } } }
      }
      if (state.terminals[nodeId]) {
        return { terminals: { ...state.terminals, [nodeId]: { ...state.terminals[nodeId], size } } }
      }
      if (state.quickCommands[nodeId]) {
        return { quickCommands: { ...state.quickCommands, [nodeId]: { ...state.quickCommands[nodeId], size } } }
      }
      if (state.editors[nodeId]) {
        return { editors: { ...state.editors, [nodeId]: { ...state.editors[nodeId], size } } }
      }
      if (state.browsers[nodeId]) {
        return { browsers: { ...state.browsers, [nodeId]: { ...state.browsers[nodeId], size } } }
      }
      if (state.databases[nodeId]) {
        return { databases: { ...state.databases, [nodeId]: { ...state.databases[nodeId], size } } }
      }
      if (state.queryCards[nodeId]) {
        return { queryCards: { ...state.queryCards, [nodeId]: { ...state.queryCards[nodeId], size } } }
      }
      if (state.tableCards[nodeId]) {
        return { tableCards: { ...state.tableCards, [nodeId]: { ...state.tableCards[nodeId], size } } }
      }
      return state
    })
  },

  renameNode: (nodeId, label) => {
    set((state) => {
      if (state.cards[nodeId]) {
        return { cards: { ...state.cards, [nodeId]: { ...state.cards[nodeId], label } } }
      }
      if (state.terminals[nodeId]) {
        return { terminals: { ...state.terminals, [nodeId]: { ...state.terminals[nodeId], label } } }
      }
      if (state.quickCommands[nodeId]) {
        return { quickCommands: { ...state.quickCommands, [nodeId]: { ...state.quickCommands[nodeId], label } } }
      }
      if (state.browsers[nodeId]) {
        return { browsers: { ...state.browsers, [nodeId]: { ...state.browsers[nodeId], label } } }
      }
      return state
    })
  },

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
    // Update native theme for OS dialogs and title bar
    if (typeof window !== 'undefined' && window.api) {
      window.api.setNativeTheme(theme.type)
    }
    // xterm terminals pick up the new theme on next render via getCurrentXtermTheme()
    set({ activeThemeName: themeName })
  },

  enterSettings: (category) => {
    set({ settingsModeActive: true, settingsCategory: category || 'appearance' })
  },

  exitSettings: () => {
    set({ settingsModeActive: false })
  },

  setCanvasFilter: (filter) => set({ canvasFilter: filter }),

  saveSession: async () => {
    const state = get()
    // Skip tutorial mock data
    const realCards = Object.values(state.cards).filter((c) => !c.isTutorial)
    const realProjects = Object.values(state.projects).filter((p) => !p.isTutorial)
    const realTerminals = Object.values(state.terminals).filter((t) => !t.isTutorial)
    const realQuickCommands = Object.values(state.quickCommands).filter((qc) => !qc.isTutorial)
    const realEditors = Object.values(state.editors).filter((e) => !e.isTutorial)
    const realBrowsers = Object.values(state.browsers).filter((b) => !b.isTutorial)
    const tutorialIds = new Set([
      ...Object.values(state.cards).filter((c) => c.isTutorial).map((c) => c.id),
      ...Object.values(state.projects).filter((p) => p.isTutorial).map((p) => p.id),
      ...Object.values(state.terminals).filter((t) => t.isTutorial).map((t) => t.id),
      ...Object.values(state.quickCommands).filter((qc) => qc.isTutorial).map((qc) => qc.id),
      ...Object.values(state.editors).filter((e) => e.isTutorial).map((e) => e.id),
      ...Object.values(state.browsers).filter((b) => b.isTutorial).map((b) => b.id),
    ])
    const realConnections = state.connections.filter((c) => !tutorialIds.has(c.source) && !tutorialIds.has(c.target))

    const serializedCards: SerializedCard[] = realCards.map((card) => ({
      id: card.id,
      sessionId: card.sessionId,
      parentCardId: card.parentCardId,
      parentToolUseId: card.parentToolUseId,
      taskId: card.taskId,
      status: card.status,
      model: card.model,
      cwd: card.cwd,
      label: card.label,
      messages: card.messages,
      costUsd: card.costUsd,
      tokenUsage: card.tokenUsage,
      startedAt: card.startedAt,
      completedAt: card.completedAt,
      childCardIds: card.childCardIds,
      contextFiles: card.contextFiles,
      planMode: card.planMode,
      permissionMode: card.permissionMode,
      allowedTools: card.allowedTools.length > 0 ? card.allowedTools : undefined,
      position: card.position,
      size: card.size,
    }))

    const serializedProjects: SerializedProject[] = realProjects.map((p) => ({
      id: p.id,
      name: p.name,
      path: p.path,
      position: p.position,
      size: p.size,
      docked: p.docked || undefined,
      dockedChildOffsets: p.dockedChildOffsets || undefined,
    }))

    const serializedTerminals: SerializedTerminal[] = await Promise.all(
      realTerminals.map(async (t) => {
        // Fetch live scrollback from main process if PTY is active
        let scrollback = t.scrollback || ''
        if (t.ptyId && t.status === 'running') {
          try {
            scrollback = await window.api.getTerminalScrollback(t.ptyId)
          } catch { /* use existing */ }
        }
        return {
          id: t.id,
          cwd: t.cwd,
          shell: t.shell,
          model: t.model,
          label: t.label,
          parentProjectId: t.parentProjectId,
          position: t.position,
          size: t.size,
          scrollback,
        }
      })
    )

    const serializedConnections: SerializedConnection[] = realConnections.map((c) => ({
      source: c.source,
      target: c.target,
      toolUseId: c.toolUseId,
    }))

    const serializedQuickCommands: SerializedQuickCommands[] = realQuickCommands.map((qc) => ({
      id: qc.id,
      parentProjectId: qc.parentProjectId,
      label: qc.label,
      position: qc.position,
      size: qc.size,
    }))

    const serializedEditors: SerializedEditor[] = realEditors.map((e) => ({
      id: e.id,
      parentProjectId: e.parentProjectId,
      tabs: e.tabs.map((t) => ({ filePath: t.filePath, fileName: t.fileName })),
      activeTabIndex: e.activeTabIndex,
      position: e.position,
      size: e.size,
    }))

    // Serialize pipeline (handoff) connections from the pipeline store
    let serializedPipelineConnections: SerializedPipelineConnection[] = []
    try {
      const { usePipelineStore } = await import('../stores/pipeline-store')
      const pipelineState = usePipelineStore.getState()
      serializedPipelineConnections = pipelineState.connections.map((c) => ({
        sourceCardId: c.sourceCardId,
        targetCardId: c.targetCardId,
        mode: c.mode,
        transformPrompt: c.transformPrompt,
        maxIterations: c.maxIterations,
      }))
    } catch { /* pipeline store not available */ }

    const serializedBrowsers = realBrowsers.map((b) => ({
      id: b.id,
      url: b.url,
      label: b.label,
      parentProjectId: b.parentProjectId,
      linkedTerminalId: b.linkedTerminalId,
      position: b.position,
      size: b.size,
    }))

    const data: SessionData = {
      version: 1,
      name: state.sessionName,
      savedAt: Date.now(),
      cards: serializedCards,
      projects: serializedProjects,
      terminals: serializedTerminals,
      quickCommands: serializedQuickCommands,
      editors: serializedEditors,
      browsers: [], // Browsers not persisted — no server running after restart
      connections: serializedConnections.filter((c) =>
        !c.source.startsWith('browser-') && !c.target.startsWith('browser-') &&
        !c.source.startsWith('devtools-') && !c.target.startsWith('devtools-')
      ),
      databases: Object.values(state.databases)
        .filter((db) => db.config?.persistSession)
        .map((db) => ({
          id: db.id,
          config: db.config!,
          position: db.position,
          size: db.size,
        })),
      queryCards: Object.values(state.databases)
        .filter((db) => db.config?.persistSession)
        .flatMap((db) => {
          return Object.values(state.queryCards)
            .filter((qc) => qc.parentDatabaseId === db.id)
            .map((qc) => ({
              id: qc.id,
              parentDatabaseId: qc.parentDatabaseId,
              tabs: qc.tabs.map((t) => ({ id: t.id, label: t.label, sql: t.sql })),  // strip runtime state
              activeTabIndex: qc.activeTabIndex,
              position: qc.position,
              size: qc.size,
            }))
        }),
      tableCards: Object.values(state.databases)
        .filter((db) => db.config?.persistSession)
        .flatMap((db) => {
          return Object.values(state.tableCards)
            .filter((tc) => tc.parentDatabaseId === db.id)
            .map((tc) => ({
              id: tc.id,
              parentDatabaseId: tc.parentDatabaseId,
              tableName: tc.tableName,
              schema: tc.schema,
              position: tc.position,
              size: tc.size,
            }))
        }),
      pipelineConnections: serializedPipelineConnections.length > 0 ? serializedPipelineConnections : undefined,
      globalFontScale: state.globalFontScale !== 1 ? state.globalFontScale : undefined,
      fontScales: Object.keys(state.fontScales).length > 0 ? state.fontScales : undefined,
      activeThemeName: state.activeThemeName !== 'Orbiter Dark' ? state.activeThemeName : undefined,
    }

    await window.api.saveSession(data)
  },

  restoreSession: async (name?: string) => {
    const result = name
      ? await window.api.loadSessionByName(name)
      : await window.api.loadSession()

    if (!result.success || !result.data) return false

    const data = result.data

    // Rebuild cards from serialized data
    const cards: Record<string, CardState> = {}
    let maxCounter = 0

    for (const sc of data.cards) {
      const num = parseInt(sc.id.replace('card-', ''), 10)
      if (num > maxCounter) maxCounter = num

      // Sub-agent cards can't resume — mark them completed on restore
      const isSubAgent = sc.parentCardId !== null
      let restoredStatus = sc.status
      if (sc.status === 'running' || sc.status === 'spawning') {
        restoredStatus = isSubAgent ? 'completed' : 'idle'
      }

      cards[sc.id] = {
        ...sc,
        engineType: sc.engineType || 'cli',
        engineId: null, // SDK engines are not persisted — will reconnect on first message
        processId: '', // No active process — will be set on first message
        streamingText: '',
        currentToolUse: null,
        planMode: sc.planMode ?? false,
        permissionMode: sc.permissionMode ?? 'default',
        allowedTools: sc.allowedTools ?? [],
        pinnedFiles: sc.pinnedFiles ?? [],
        status: restoredStatus,
      }
    }

    // Rebuild projects
    const projects: Record<string, ProjectState> = {}
    for (const sp of data.projects) {
      const num = parseInt(sp.id.replace('project-', ''), 10)
      if (num > maxCounter) maxCounter = num

      projects[sp.id] = {
        id: sp.id,
        name: sp.name,
        path: sp.path,
        model: sp.model,
        position: sp.position,
        size: sp.size,
        docked: sp.docked,
        dockedChildOffsets: sp.dockedChildOffsets,
      }
    }

    // Rebuild terminals — spawn new PTYs to restart them
    const terminals: Record<string, TerminalState> = {}
    const terminalSpawnPromises: { id: string; config: TerminalSpawnConfig; st: SerializedTerminal }[] = []

    for (const st of data.terminals || []) {
      const num = parseInt(st.id.replace('terminal-', ''), 10)
      if (num > maxCounter) maxCounter = num

      // Start with scrollback + pending spawn
      terminals[st.id] = {
        id: st.id,
        ptyId: '',
        cwd: st.cwd,
        shell: st.shell,
        model: st.model,
        label: st.label,
        parentProjectId: st.parentProjectId,
        status: 'running',
        position: st.position,
        size: st.size,
        scrollback: st.scrollback,
        createdAt: Date.now(),
      }

      terminalSpawnPromises.push({
        id: st.id,
        config: {
          cwd: st.cwd,
          shell: st.shell === 'claude' ? 'claude' : undefined,
          model: st.model,
          parentProjectId: st.parentProjectId || undefined,
          label: st.label,
        },
        st,
      })
    }

    // Rebuild quick commands
    const quickCommands: Record<string, QuickCommandsState> = {}
    for (const sqc of data.quickCommands || []) {
      const num = parseInt(sqc.id.replace('quickcmds-', ''), 10)
      if (num > maxCounter) maxCounter = num

      quickCommands[sqc.id] = {
        id: sqc.id,
        parentProjectId: sqc.parentProjectId,
        label: sqc.label,
        position: sqc.position,
        size: sqc.size,
      }
    }

    // Rebuild editors
    const editors: Record<string, EditorState> = {}
    for (const se of data.editors || []) {
      const num = parseInt(se.id.replace('editor-', ''), 10)
      if (num > maxCounter) maxCounter = num

      editors[se.id] = {
        id: se.id,
        parentProjectId: se.parentProjectId,
        tabs: se.tabs.map((t) => {
          const ext = t.fileName.split('.').pop()?.toLowerCase() || ''
          const imageExts = new Set(['png', 'jpg', 'jpeg', 'gif', 'svg', 'webp', 'bmp', 'ico', 'avif'])
          return {
            filePath: t.filePath,
            fileName: t.fileName,
            isDirty: false,
            language: 'plaintext', // Will be re-detected by the hook on mount
            isImage: imageExts.has(ext),
          }
        }),
        activeTabIndex: se.activeTabIndex,
        position: se.position,
        size: se.size,
      }
    }

    // Rebuild browsers
    const browsers: Record<string, BrowserState> = {}
    for (const sb of data.browsers || []) {
      const num = parseInt(sb.id.replace('browser-', ''), 10)
      if (num > maxCounter) maxCounter = num

      browsers[sb.id] = {
        id: sb.id,
        url: sb.url,
        label: sb.label,
        parentProjectId: sb.parentProjectId,
        linkedTerminalId: sb.linkedTerminalId,
        position: sb.position,
        size: sb.size,
      }
    }

    // Restore database cards (in disconnected state — reconnect happens after set)
    const restoredDatabases: Record<string, DatabaseCardStoreEntry> = {}
    const restoredQueryCards: Record<string, QueryCardStoreEntry> = {}
    const restoredTableCards: Record<string, TableCardStoreEntry> = {}

    if (data.databases) {
      for (const sdb of data.databases) {
        restoredDatabases[sdb.id] = {
          id: sdb.id,
          config: sdb.config,
          status: 'disconnected',
          connectionId: null,
          serverVersion: null,
          latencyMs: null,
          error: null,
          position: sdb.position,
          size: sdb.size,
        }
      }
    }
    if (data.queryCards) {
      for (const sqc of data.queryCards) {
        if (restoredDatabases[sqc.parentDatabaseId]) {
          restoredQueryCards[sqc.id] = {
            id: sqc.id,
            parentDatabaseId: sqc.parentDatabaseId,
            connectionId: '', // filled on reconnect
            tabs: (sqc.tabs || []).map((t: { id: string; label: string; sql: string }) => ({
              id: t.id,
              label: t.label,
              sql: t.sql,
              result: null,
              error: null,
              isExecuting: false,
            })),
            activeTabIndex: sqc.activeTabIndex,
            position: sqc.position,
            size: sqc.size,
          }
        }
      }
    }
    if (data.tableCards) {
      for (const stc of data.tableCards) {
        if (restoredDatabases[stc.parentDatabaseId]) {
          restoredTableCards[stc.id] = {
            id: stc.id,
            parentDatabaseId: stc.parentDatabaseId,
            connectionId: '', // filled on reconnect
            tableName: stc.tableName,
            schema: stc.schema,
            position: stc.position,
            size: stc.size,
          }
        }
      }
    }

    // Update counter so new cards/projects/terminals don't collide
    cardCounter = maxCounter

    set({
      cards,
      projects,
      terminals,
      quickCommands,
      editors,
      browsers,
      databases: restoredDatabases,
      queryCards: restoredQueryCards,
      tableCards: restoredTableCards,
      connections: data.connections,
      selectedCardId: null,
      sessionName: data.name || 'default',
      globalFontScale: data.globalFontScale ?? 1,
      fontScales: data.fontScales ?? {},
      activeThemeName: data.activeThemeName ?? 'Orbiter Dark',
    })

    // Restore pipeline (handoff) connections
    if (data.pipelineConnections && data.pipelineConnections.length > 0) {
      import('../stores/pipeline-store').then(({ usePipelineStore }) => {
        const pipelineStore = usePipelineStore.getState()
        for (const pc of data.pipelineConnections!) {
          // Only restore if both source and target cards still exist
          if (cards[pc.sourceCardId] && cards[pc.targetCardId]) {
            pipelineStore.addConnection({
              sourceCardId: pc.sourceCardId,
              targetCardId: pc.targetCardId,
              mode: pc.mode as import('../../shared/handoff-types').HandoffMode,
              transformPrompt: pc.transformPrompt,
              maxIterations: pc.maxIterations,
            })
          }
        }
      }).catch((err) => {
        console.error('[Session] Failed to restore pipeline connections:', err)
      })
    }

    // Apply restored theme
    const themeName = data.activeThemeName ?? 'Orbiter Dark'
    const theme = getThemeByName(themeName)
    if (theme) {
      applyTheme(theme)
      applyMonacoTheme(theme)
    }

    // Spawn new PTYs for restored terminals (async, non-blocking)
    for (const { id, config } of terminalSpawnPromises) {
      window.api.spawnTerminal(config).then((ptyId) => {
        set((state) => {
          const t = state.terminals[id]
          if (!t) return state
          return {
            terminals: { ...state.terminals, [id]: { ...t, ptyId, status: 'running' } }
          }
        })
      }).catch((err) => {
        console.error(`[Session] Failed to restart terminal ${id}:`, err)
        set((state) => {
          const t = state.terminals[id]
          if (!t) return state
          return {
            terminals: { ...state.terminals, [id]: { ...t, status: 'stopped' } }
          }
        })
      })
    }

    // Auto-reconnect restored database cards with persisted credentials
    for (const db of Object.values(restoredDatabases)) {
      if (db.config && db.config.persistCredentials) {
        // Attempt auto-reconnect (password stored in safeStorage)
        window.api.db.connect({ config: db.config, cardId: db.id }).then((result) => {
          set((state) => {
            const updated = { ...state.databases[db.id], status: 'connected' as const, connectionId: result.connectionId, serverVersion: result.serverVersion, latencyMs: result.latencyMs, error: null }
            // Update child cards with connectionId
            const qCards = { ...state.queryCards }
            const tCards = { ...state.tableCards }
            for (const qc of Object.values(qCards)) {
              if (qc.parentDatabaseId === db.id) qCards[qc.id] = { ...qc, connectionId: result.connectionId }
            }
            for (const tc of Object.values(tCards)) {
              if (tc.parentDatabaseId === db.id) tCards[tc.id] = { ...tc, connectionId: result.connectionId }
            }
            return { databases: { ...state.databases, [db.id]: updated }, queryCards: qCards, tableCards: tCards }
          })
        }).catch((err) => {
          console.error(`[Session] Failed to reconnect database ${db.id}:`, err)
          set((state) => ({
            databases: { ...state.databases, [db.id]: { ...state.databases[db.id], status: 'error' as const, error: err instanceof Error ? err.message : String(err) } }
          }))
        })
      }
      // If persistCredentials is false, card stays disconnected — user must re-enter password
    }

    return true
  },

  // ─── Database ───

  openDatabaseCard: (parentProjectId) => {
    const id = `db-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`
    const state = get()
    // Position near the project card if linked, otherwise center-ish
    const project = parentProjectId ? state.projects[parentProjectId] : null
    const position = project?.position
      ? { x: (project.position.x || 0) + 450, y: project.position.y || 100 }
      : { x: 200, y: 200 }

    const entry: DatabaseCardStoreEntry = {
      id,
      config: null,
      status: 'disconnected',
      connectionId: null,
      serverVersion: null,
      latencyMs: null,
      error: null,
      position,
    }
    set({
      databases: { ...state.databases, [id]: entry },
      connections: parentProjectId
        ? [...state.connections, { source: parentProjectId, target: id, toolUseId: `db-${id}` }]
        : state.connections,
    })
  },

  updateDatabaseCard: (id, partial) => {
    set((state) => {
      const existing = state.databases[id]
      if (!existing) return state
      return { databases: { ...state.databases, [id]: { ...existing, ...partial } } }
    })
  },

  dismissDatabaseCard: (id) => {
    set((state) => {
      const { [id]: _, ...rest } = state.databases
      // Also dismiss child query/table cards
      const queryCards = { ...state.queryCards }
      const tableCards = { ...state.tableCards }
      const childIds = new Set<string>([id])
      for (const [qid, qc] of Object.entries(queryCards)) {
        if (qc.parentDatabaseId === id) { delete queryCards[qid]; childIds.add(qid) }
      }
      for (const [tid, tc] of Object.entries(tableCards)) {
        if (tc.parentDatabaseId === id) { delete tableCards[tid]; childIds.add(tid) }
      }
      // Remove connections involving this card or its children
      const connections = state.connections.filter(
        (c) => !childIds.has(c.source) && !childIds.has(c.target)
      )
      return { databases: rest, queryCards, tableCards, connections }
    })
  },

  openQueryCard: (parentDatabaseId, connectionId, sql, autoExecute, params) => {
    const id = `qc-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`
    const state = get()
    const dbCard = state.databases[parentDatabaseId]
    const position = dbCard?.position
      ? { x: (dbCard.position.x || 0) + 360, y: dbCard.position.y || 100 }
      : { x: 400, y: 200 }

    const entry: QueryCardStoreEntry = {
      id,
      parentDatabaseId,
      connectionId,
      tabs: [{ id: `tab-${Date.now()}`, label: 'query-1.sql', sql: sql || '', result: null, error: null, isExecuting: false }],
      activeTabIndex: 0,
      autoExecute: autoExecute || false,
      autoExecuteParams: params,
      position,
    }
    set({
      queryCards: { ...state.queryCards, [id]: entry },
      connections: [...state.connections, { source: parentDatabaseId, target: id, toolUseId: `qc-${id}` }],
    })
  },

  dismissQueryCard: (id) => {
    set((state) => {
      const { [id]: _, ...rest } = state.queryCards
      const connections = state.connections.filter((c) => c.source !== id && c.target !== id)
      return { queryCards: rest, connections }
    })
  },

  addQueryTab: (queryCardId, sql) => {
    set((state) => {
      const card = state.queryCards[queryCardId]
      if (!card) return state
      const tabNum = card.tabs.length + 1
      const newTab: QueryTabEntry = {
        id: `tab-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        label: `query-${tabNum}.sql`,
        sql: sql || '',
        result: null,
        error: null,
        isExecuting: false,
      }
      return {
        queryCards: {
          ...state.queryCards,
          [queryCardId]: { ...card, tabs: [...card.tabs, newTab], activeTabIndex: card.tabs.length },
        },
      }
    })
  },

  closeQueryTab: (queryCardId, tabIndex) => {
    set((state) => {
      const card = state.queryCards[queryCardId]
      if (!card || card.tabs.length <= 1) return state // keep at least 1 tab
      const tabs = card.tabs.filter((_, i) => i !== tabIndex)
      let activeTabIndex = card.activeTabIndex
      if (activeTabIndex >= tabs.length) activeTabIndex = tabs.length - 1
      else if (tabIndex < activeTabIndex) activeTabIndex--
      return {
        queryCards: {
          ...state.queryCards,
          [queryCardId]: { ...card, tabs, activeTabIndex },
        },
      }
    })
  },

  setActiveQueryTab: (queryCardId, tabIndex) => {
    set((state) => {
      const card = state.queryCards[queryCardId]
      if (!card || tabIndex < 0 || tabIndex >= card.tabs.length) return state
      return {
        queryCards: {
          ...state.queryCards,
          [queryCardId]: { ...card, activeTabIndex: tabIndex },
        },
      }
    })
  },

  updateQueryTab: (queryCardId, tabId, partial) => {
    set((state) => {
      const card = state.queryCards[queryCardId]
      if (!card) return state
      const tabs = card.tabs.map((t) => t.id === tabId ? { ...t, ...partial } : t)
      return {
        queryCards: {
          ...state.queryCards,
          [queryCardId]: { ...card, tabs },
        },
      }
    })
  },

  openTableCard: (parentDatabaseId, connectionId, tableName, schema) => {
    const id = `tc-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`
    const state = get()
    const dbCard = state.databases[parentDatabaseId]
    const position = dbCard?.position
      ? { x: (dbCard.position.x || 0) + 360, y: (dbCard.position.y || 100) + 200 }
      : { x: 400, y: 400 }

    const entry: TableCardStoreEntry = {
      id,
      parentDatabaseId,
      connectionId,
      tableName,
      schema,
      position,
    }
    set({
      tableCards: { ...state.tableCards, [id]: entry },
      connections: [...state.connections, { source: parentDatabaseId, target: id, toolUseId: `tc-${id}` }],
    })
  },

  dismissTableCard: (id) => {
    set((state) => {
      const { [id]: _, ...rest } = state.tableCards
      const connections = state.connections.filter((c) => c.source !== id && c.target !== id)
      return { tableCards: rest, connections }
    })
  },

  // ─── Tutorial ───

  startTutorial: () => {
    const state = get()
    // Dynamically import to avoid circular deps and keep mock data out of main bundle
    import('../components/Tutorial/tutorialMockData').then(({ createTutorialMockData }) => {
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
    // Exit focus mode first if viewing tutorial project (inline the reset to avoid race)
    const preState = get()
    if (preState.focusModeProjectId?.startsWith('tutorial-')) {
      // Release protected Monaco model refs
      for (const fp of preState._focusModeProtectedPaths) {
        decRef(fp)
      }
      for (const tab of preState.focusModeTabs) {
        if (tab.filePath && !preState._focusModeProtectedPaths.includes(tab.filePath)) {
          decRef(tab.filePath)
        }
      }
    }

    // Re-read state after focus mode cleanup (use get() for fresh state)
    const state = get()

    // Collect tutorial IDs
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

    // Single atomic set — includes focus mode reset and tutorial cleanup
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
      // Reset focus mode in the same atomic set to prevent render with orphaned focusModeProjectId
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

  handleSubAgentCompleted: (info) => {
    console.log('[Store] handleSubAgentCompleted:', info.toolUseId, info.status)
    set((state) => {
      const childCard = findCardByToolUseId(state.cards, info.toolUseId)
      console.log('[Store] Found child card:', childCard?.id, 'parentToolUseId:', childCard?.parentToolUseId)
      if (!childCard) return state

      return {
        cards: {
          ...state.cards,
          [childCard.id]: {
            ...childCard,
            status: info.status === 'completed' ? 'completed' : 'error',
            completedAt: Date.now(),
            currentToolUse: null,
            streamingText: ''
          }
        }
      }
    })
  }
}))

function processEventForCard(
  cardId: string,
  event: CLIEvent,
  set: (fn: (state: OrbiterStore) => Partial<OrbiterStore>) => void
): void {
  switch (event.type) {
    case 'system': {
      if ('subtype' in event && event.subtype === 'init') {
        set((state) => ({
          cards: {
            ...state.cards,
            [cardId]: {
              ...state.cards[cardId],
              status: 'running',
              sessionId: event.session_id,
              model: event.model
            }
          }
        }))
      } else if ('subtype' in event && event.subtype === 'permission_request') {
        const permEvent = event as import('../../shared/types').CLIPermissionRequestEvent
        const filePath = typeof permEvent.tool_input?.file_path === 'string'
          ? permEvent.tool_input.file_path as string
          : undefined
        const permMsg: ConversationMessage = {
          id: `cli-perm-${permEvent.id}`,
          role: 'system',
          content: [{
            type: 'cli_permission',
            requestId: permEvent.id,
            toolName: permEvent.tool_name,
            filePath,
            resolved: false,
          }],
          timestamp: Date.now(),
        }
        set((state) => {
          const card = state.cards[cardId]
          if (!card) return state
          return {
            cards: {
              ...state.cards,
              [cardId]: { ...card, messages: [...card.messages, permMsg] }
            }
          }
        })
      }
      break
    }

    case 'assistant': {
      const assistantEvent = event as CLIAssistantEvent
      const contents: MessageContent[] = []

      for (const block of assistantEvent.message.content) {
        if (block.type === 'text') {
          contents.push({ type: 'text', text: block.text })
        } else if (block.type === 'thinking') {
          contents.push({ type: 'thinking', thinking: block.thinking })
        } else if (block.type === 'tool_use') {
          contents.push({
            type: 'tool_use',
            id: block.id,
            name: block.name,
            input: block.input
          })
        }
      }

      if (contents.length === 0) break

      const msg: ConversationMessage = {
        id: assistantEvent.message.id,
        role: 'assistant',
        content: contents,
        timestamp: Date.now()
      }

      // Track current tool use
      const toolUseBlock = assistantEvent.message.content.find((b) => b.type === 'tool_use')
      const currentToolUse = toolUseBlock?.type === 'tool_use'
        ? { id: toolUseBlock.id, name: toolUseBlock.name, input: toolUseBlock.input, startedAt: Date.now() }
        : null

      // Update token usage
      const usage = assistantEvent.message.usage

      set((state) => {
        const card = state.cards[cardId]
        if (!card) return state

        // Merge content blocks when updating a message with the same ID
        // Partial messages may not include all prior blocks, so we merge to avoid losing text
        const existingIdx = card.messages.findIndex((m) => m.id === msg.id)
        let mergedMsg = msg
        if (existingIdx >= 0) {
          const existing = card.messages[existingIdx]
          const newBlockIds = new Set(msg.content.filter((c) => 'id' in c).map((c) => (c as { id: string }).id))
          const newHasText = msg.content.some((c) => c.type === 'text')
          const newHasThinking = msg.content.some((c) => c.type === 'thinking')
          // Keep old blocks that aren't in the new message
          const preserved = existing.content.filter((c) => {
            if (c.type === 'text' && newHasText) return false       // new text replaces old
            if (c.type === 'thinking' && newHasThinking) return false
            if (c.type === 'tool_use' && newBlockIds.has((c as { id: string }).id)) return false
            return true
          })
          mergedMsg = { ...msg, content: [...preserved, ...msg.content] }
        }

        // If streamingText was showing but the assistant event has no text block, preserve it
        if (card.streamingText && !mergedMsg.content.some((c) => c.type === 'text')) {
          mergedMsg = { ...mergedMsg, content: [{ type: 'text' as const, text: card.streamingText }, ...mergedMsg.content] }
        }

        const messages = existingIdx >= 0
          ? card.messages.map((m, i) => i === existingIdx ? mergedMsg : m)
          : [...card.messages, mergedMsg]
        return {
          cards: {
            ...state.cards,
            [cardId]: {
              ...card,
              messages,
              streamingText: '',
              currentToolUse: currentToolUse || card.currentToolUse,
              tokenUsage: {
                input: card.tokenUsage.input + (usage?.input_tokens || 0),
                output: card.tokenUsage.output + (usage?.output_tokens || 0),
                cacheRead: card.tokenUsage.cacheRead + (usage?.cache_read_input_tokens || 0),
                cacheWrite: card.tokenUsage.cacheWrite + (usage?.cache_creation_input_tokens || 0)
              }
            }
          }
        }
      })
      break
    }

    case 'stream_event': {
      const streamEvent = event as CLIStreamEvent
      if (
        streamEvent.event.type === 'content_block_delta' &&
        streamEvent.event.delta?.type === 'text_delta' &&
        streamEvent.event.delta.text
      ) {
        // Buffer text and flush at ~10fps instead of re-rendering per chunk
        bufferStreamingText(cardId, streamEvent.event.delta.text)
      }
      break
    }

    case 'user': {
      // Tool results - save result and clear current tool use
      const userEvent = event as { message: { content: Array<{ type: string; tool_use_id?: string; content?: string | Array<{ type: string; text: string }>; is_error?: boolean }> } }
      set((state) => {
        const card = state.cards[cardId]
        if (!card) return state

        const newMessages = [...card.messages]
        for (const block of userEvent.message.content) {
          if (block.type === 'tool_result' && block.tool_use_id) {
            let resultText = ''
            if (typeof block.content === 'string') {
              resultText = block.content
            } else if (Array.isArray(block.content)) {
              resultText = block.content.map((c) => c.text || '').join('\n')
            }
            if (resultText) {
              newMessages.push({
                id: `result-${block.tool_use_id}`,
                role: 'user',
                content: [{
                  type: 'tool_result',
                  toolUseId: block.tool_use_id,
                  content: resultText.substring(0, 2000),
                  isError: block.is_error
                }],
                timestamp: Date.now()
              })

              // Detect CLI permission denial → show inline permission prompt
              if (block.is_error && resultText.includes("haven't granted it yet")) {
                const toolName = card.currentToolUse?.name || 'Write'
                const pathMatch = resultText.match(/permissions to \w+ (?:to|from|in) ([^,\n]+?),? but/)
                const filePath = pathMatch ? pathMatch[1].trim() : undefined
                // Only add prompt if we haven't already shown one for this tool_use_id
                const alreadyHasPrompt = card.messages.some(
                  (m) => m.content.some((c) => c.type === 'cli_permission' && c.requestId === block.tool_use_id)
                )
                if (!alreadyHasPrompt) {
                  newMessages.push({
                    id: `cli-perm-${block.tool_use_id}`,
                    role: 'system',
                    content: [{
                      type: 'cli_permission',
                      requestId: block.tool_use_id!,
                      toolName,
                      filePath,
                      resolved: false,
                    }],
                    timestamp: Date.now() + 1,
                  })
                  // Stop the CLI process immediately to prevent the model from
                  // falling back (e.g. writing the plan as text instead of to file).
                  // The user will approve/deny, and on approval we resume the
                  // session with the correct --allowedTools flags.
                  if (card.processId) {
                    window.api.stopClaude(card.processId)
                  }
                }
              }
            }
          }
        }

        return {
          cards: {
            ...state.cards,
            [cardId]: { ...card, messages: newMessages, currentToolUse: null }
          }
        }
      })
      break
    }

    case 'rate_limit_event': {
      const rle = event as CLIRateLimitEvent
      const retrySec = typeof rle.retry_after === 'number' ? rle.retry_after : null
      const retryMsg = retrySec ? `Rate limited — retrying in ${Math.ceil(retrySec)}s` : 'Rate limited — waiting to retry...'
      set((state) => {
        const card = state.cards[cardId]
        if (!card) return state
        return {
          cards: {
            ...state.cards,
            [cardId]: {
              ...card,
              currentToolUse: {
                id: 'rate-limit',
                name: 'RateLimit',
                input: { message: retryMsg },
                startedAt: Date.now()
              }
            }
          }
        }
      })
      break
    }

    case 'result': {
      flushStreamingBuffers() // ensure all buffered text is committed before result
      const resultEvent = event as CLIResultEvent
      set((state) => {
        const card = state.cards[cardId]
        if (!card) return state
        return {
          cards: {
            ...state.cards,
            [cardId]: {
              ...card,
              status: resultEvent.is_error ? 'error' : 'idle',
              costUsd: resultEvent.total_cost_usd || card.costUsd,
              currentToolUse: null,
              streamingText: ''
            }
          }
        }
      })
      break
    }
  }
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
function announceToScreenReader(message: string): void {
  const el = document.getElementById('orbiter-status-announce')
  if (el) {
    el.textContent = message
    // Clear after a short delay so the same message can be announced again
    setTimeout(() => { el.textContent = '' }, 1000)
  }
}

function detectLocalhostUrl(ptyId: string, data: string): void {
  // Don't re-trigger for terminals that already opened a browser
  if (terminalAutoOpened.has(ptyId)) return

  // Accumulate recent output
  let buf = (terminalBuffers.get(ptyId) || '') + data
  if (buf.length > MAX_DETECT_BUFFER) {
    buf = buf.slice(buf.length - MAX_DETECT_BUFFER)
  }
  terminalBuffers.set(ptyId, buf)

  // Look for localhost URLs
  const matches = buf.match(LOCALHOST_URL_RE)
  if (!matches) return

  const url = matches[matches.length - 1] // Use last match (most likely the actual URL)
  terminalAutoOpened.add(ptyId)
  terminalBuffers.delete(ptyId)

  // Find the terminal's parent project
  const state = useOrbiterStore.getState()
  const terminal = Object.values(state.terminals).find((t) => t.ptyId === ptyId)
  if (!terminal?.parentProjectId) return

  // Check if there's already a browser card pointing to this URL
  const alreadyOpen = Object.values(state.browsers).some((b) => b.url === url)
  if (alreadyOpen) return

  state.openBrowser(url, terminal.parentProjectId, terminal.id)
}

// Initialize IPC listeners - exported as a function called once from App
let ipcInitialized = false
export function initializeIpcListeners(): void {
  if (ipcInitialized || typeof window === 'undefined' || !window.api) return
  ipcInitialized = true

  // Apply default theme immediately (settings store will override once initialized)
  applyTheme(DARK_THEME)

  const store = useOrbiterStore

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
    // Clean up detection buffers
    terminalBuffers.delete(ptyId)
    terminalAutoOpened.delete(ptyId)
  })

  // Auto-save: debounced on state changes (skip transient streaming updates)
  let saveTimer: ReturnType<typeof setTimeout> | null = null
  let lastSavedJson = ''

  store.subscribe((state, prevState) => {
    // Skip auto-save for streaming-only changes (too frequent)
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
        // Only streamingText or currentToolUse changed
        return curr.messages === prev.messages &&
          curr.status === prev.status &&
          curr.position === prev.position &&
          curr.costUsd === prev.costUsd
      })

    if (isStreamingOnly) return

    // Debounce: save 2s after last meaningful change
    if (saveTimer) clearTimeout(saveTimer)
    saveTimer = setTimeout(() => {
      // Quick check to avoid redundant writes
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
