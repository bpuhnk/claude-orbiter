// ─── CLI Event Types (from claude --output-format stream-json) ───

export interface CLISystemInitEvent {
  type: 'system'
  subtype: 'init'
  cwd: string
  session_id: string
  tools: string[]
  model: string
  permissionMode: string
  claude_code_version: string
}

export interface CLITaskStartedEvent {
  type: 'system'
  subtype: 'task_started'
  task_id: string
  tool_use_id: string
  description: string
  task_type: string
  prompt: string
  session_id: string
}

export interface CLITaskProgressEvent {
  type: 'system'
  subtype: 'task_progress'
  task_id: string
  tool_use_id: string
  description: string
  usage: { total_tokens: number; tool_uses: number; duration_ms: number }
  last_tool_name: string
}

export interface CLITaskNotificationEvent {
  type: 'system'
  subtype: 'task_notification'
  task_id: string
  tool_use_id: string
  status: 'completed' | 'error'
  summary: string
  usage: { total_tokens: number; tool_uses: number; duration_ms: number }
}

export interface CLIPermissionRequestEvent {
  type: 'system'
  subtype: 'permission_request'
  id: string
  tool_name: string
  tool_input: Record<string, unknown>
  description?: string
}

export type CLISystemEvent =
  | CLISystemInitEvent
  | CLITaskStartedEvent
  | CLITaskProgressEvent
  | CLITaskNotificationEvent
  | CLIPermissionRequestEvent

export interface TextBlock {
  type: 'text'
  text: string
}

export interface ThinkingBlock {
  type: 'thinking'
  thinking: string
}

export interface ToolUseBlock {
  type: 'tool_use'
  id: string
  name: string
  input: Record<string, unknown>
}

export interface ToolResultBlock {
  type: 'tool_result'
  tool_use_id: string
  content: string | Array<{ type: string; text: string }>
  is_error?: boolean
}

export type ContentBlock = TextBlock | ThinkingBlock | ToolUseBlock | ToolResultBlock

export interface TokenUsage {
  input_tokens: number
  output_tokens: number
  cache_creation_input_tokens?: number
  cache_read_input_tokens?: number
}

export interface CLIAssistantEvent {
  type: 'assistant'
  message: {
    id: string
    model: string
    role: 'assistant'
    content: ContentBlock[]
    stop_reason: string | null
    usage: TokenUsage
  }
  parent_tool_use_id: string | null
  session_id: string
}

export interface CLIUserEvent {
  type: 'user'
  message: {
    role: 'user'
    content: ContentBlock[]
  }
  parent_tool_use_id: string | null
  session_id: string
}

export interface CLIStreamEvent {
  type: 'stream_event'
  event: {
    type:
      | 'message_start'
      | 'content_block_start'
      | 'content_block_delta'
      | 'content_block_stop'
      | 'message_delta'
      | 'message_stop'
    delta?: { type: string; text?: string }
    index?: number
    content_block?: { type: string; id?: string; name?: string }
  }
  parent_tool_use_id: string | null
  session_id: string
}

export interface CLIResultEvent {
  type: 'result'
  subtype: 'success' | 'error'
  is_error: boolean
  duration_ms: number
  num_turns: number
  result: string
  total_cost_usd: number
  session_id: string
  usage: Record<string, unknown>
}

export interface CLIRateLimitEvent {
  type: 'rate_limit_event'
  [key: string]: unknown
}

export type CLIEvent =
  | CLISystemEvent
  | CLIAssistantEvent
  | CLIUserEvent
  | CLIStreamEvent
  | CLIResultEvent
  | CLIRateLimitEvent

// ─── SDK Card Events (from AgentEngine) ───

export interface CardEvent {
  type:
    | 'text_delta'
    | 'text_complete'
    | 'thinking_delta'
    | 'thinking_complete'
    | 'status'
    | 'usage'
    | 'error'
    | 'tool_use_start'
    | 'tool_use_result'
    | 'user_question'
    | 'permission_request'
    | 'permission_response'
    | 'sub_agent_spawn'

  text?: string
  thinking?: string
  status?: string
  error?: string
  usage?: {
    inputTokens: number
    outputTokens: number
    cacheReadTokens?: number
    cacheWriteTokens?: number
    costUsd?: number
  }
  toolUseId?: string
  toolName?: string
  toolInput?: unknown
  toolResult?: unknown
  // Permission events
  permissionContent?: {
    title: string
    toolName: string
    risk?: string
    riskReason?: string
    filePath?: string
    details: string
    allowAlwaysAvailable: boolean
    suggestedScope?: string
  }
  permissionDecision?: 'allow' | 'deny'
  // Sub-agent spawn event
  subAgent?: {
    engineId: string
    parentEngineId: string
    label: string
    icon?: string
    templateId?: string
    model?: string
    tools?: string[]
    depth: number
  }
}

// ─── Card State ───

export type CardStatus = 'spawning' | 'running' | 'idle' | 'completed' | 'error' | 'stopped'

export type PermissionMode = 'default' | 'acceptEdits' | 'bypassPermissions'

export type EngineType = 'cli' | 'sdk'

export interface CardState {
  id: string
  engineType: EngineType
  engineId: string | null      // SDK engine ID (null for CLI cards)
  processId: string
  sessionId: string | null
  parentCardId: string | null
  parentToolUseId: string | null
  taskId: string | null
  status: CardStatus
  model: string
  cwd: string
  label: string
  icon?: string                // template emoji icon
  templateId?: string          // agent template ID this card was spawned from
  messages: ConversationMessage[]
  streamingText: string
  currentToolUse: ActiveToolUse | null
  costUsd: number
  tokenUsage: {
    input: number
    output: number
    cacheRead: number
    cacheWrite: number
    lastInput: number   // most recent turn's input_tokens (context gauge)
  }
  startedAt: number
  completedAt: number | null
  childCardIds: string[]
  contextFiles: string[]
  pinnedFiles: string[]
  planMode: boolean
  permissionMode: PermissionMode
  allowedTools: string[]
  position?: { x: number; y: number }
  size?: { width: number; height: number }
  isTutorial?: boolean
  orchestratorId?: string | null   // Links planner card to its orchestrator (for brain mode rendering)
  spawnCollapsed?: boolean          // Cards spawned by orchestrator default to collapsed
  collapsed?: boolean               // User-persisted collapse state (survives session restore)
  dockedChildIds: string[]          // Tool sub-agent card IDs docked as side-tabs
  activeDockedChildId: string | null // Which docked tab is expanded (null = all collapsed)
  dockedPanelWidth: number          // Expanded panel width (default 400, clamped 250-700)
  filesTouched?: string[]           // Snapshotted at prune time; survives message pruning for downstream exports
}

export interface ConversationMessage {
  id: string
  role: 'assistant' | 'user' | 'system'
  content: MessageContent[]
  timestamp: number
}

export type MessageContent =
  | { type: 'text'; text: string }
  | { type: 'thinking'; thinking: string }
  | { type: 'tool_use'; id: string; name: string; input: Record<string, unknown> }
  | { type: 'tool_result'; toolUseId: string; content: string; isError?: boolean }
  | { type: 'cli_permission'; requestId: string; toolName: string; filePath?: string; resolved?: boolean; decision?: 'allow' | 'deny' }

export interface ActiveToolUse {
  id: string
  name: string
  input: Record<string, unknown>
  startedAt: number
}

// ─── IPC ───

export interface SpawnConfig {
  cwd: string
  model?: string
  prompt?: string
  systemPrompt?: string
  permissionMode?: PermissionMode
  allowedTools?: string[]
  parentCardId?: string
  resumeSessionId?: string
  extraArgs?: string[]
}

// ─── Terminal ───

export interface TerminalSpawnConfig {
  cwd: string
  shell?: string          // default: $SHELL or platform default (cmd.exe on win32, /bin/bash elsewhere). 'claude' for Claude Terminal mode
  model?: string          // for claude shell: model to use (e.g. 'claude-sonnet-4-6')
  parentProjectId?: string
  label?: string          // 'Terminal' or 'Claude Terminal'
}

export type TerminalStatus = 'running' | 'stopped'

export interface TerminalState {
  id: string
  ptyId: string           // maps to PTY in main process, '' if restored
  cwd: string
  shell: string           // 'bash', 'zsh', 'claude', etc.
  model?: string          // for claude shell: which model was selected
  label: string           // 'Terminal' or 'Claude Terminal'
  parentProjectId: string | null
  status: TerminalStatus
  position?: { x: number; y: number }
  size?: { width: number; height: number }
  scrollback?: string     // captured output for session restore replay
  createdAt: number
  isTutorial?: boolean
  collapsed?: boolean
}

// ─── Editor ───

export interface EditorTab {
  filePath: string
  fileName: string
  isDirty: boolean
  language: string
  isImage?: boolean
  isPreview?: boolean  // markdown preview mode
}

export interface EditorDockState {
  targetId: string          // groupId (or projectId for standalone projects)
  side: 'left' | 'right'
  collapsed: boolean
  width: number             // editor panel width when expanded (default 400)
}

export interface EditorState {
  id: string
  parentProjectId: string
  tabs: EditorTab[]
  activeTabIndex: number
  position?: { x: number; y: number }
  size?: { width: number; height: number }
  isTutorial?: boolean
  dockedTo?: EditorDockState
  collapsed?: boolean
}

export interface SerializedEditor {
  id: string
  parentProjectId: string
  tabs: Array<{ filePath: string; fileName: string }>
  activeTabIndex: number
  position?: { x: number; y: number }
  size?: { width: number; height: number }
  dockedTo?: EditorDockState
  collapsed?: boolean
}

// ─── Browser ───

export interface BrowserState {
  id: string
  url: string
  label: string
  parentProjectId: string | null
  linkedTerminalId: string | null
  fileServerId?: string
  position?: { x: number; y: number }
  size?: { width: number; height: number }
  isTutorial?: boolean
  collapsed?: boolean
}

export interface SerializedBrowser {
  id: string
  url: string
  label: string
  parentProjectId: string | null
  linkedTerminalId: string | null
  fileServerId?: string
  position?: { x: number; y: number }
  size?: { width: number; height: number }
  collapsed?: boolean
}

export interface SubAgentInfo {
  taskId: string
  toolUseId: string
  description: string
  prompt: string
  parentProcessId: string
}

// IPC API exposed to renderer via contextBridge
export interface OrbiterAPI {
  spawnClaude: (config: SpawnConfig) => void
  sendMessage: (processId: string, message: string, extraArgs?: string[]) => void
  stopClaude: (processId: string) => void
  respondToCliPermission: (processId: string, requestId: string, allow: boolean) => void
  isCliAvailable: () => Promise<boolean>
  selectDirectory: () => Promise<string | null>
  selectFile: (filters?: { name: string; extensions: string[] }[]) => Promise<string | null>
  listDirectory: (dirPath: string, depth?: number, showHidden?: boolean) => Promise<FileTreeEntry[]>
  watchDirectory: (dirPath: string) => void
  unwatchDirectory: (dirPath: string) => void
  createFile: (filePath: string) => Promise<{ success: boolean; error?: string }>
  createFolder: (folderPath: string) => Promise<{ success: boolean; error?: string }>
  deleteEntry: (entryPath: string, trash?: boolean) => Promise<{ success: boolean; error?: string }>
  renameEntry: (oldPath: string, newPath: string) => Promise<{ success: boolean; error?: string }>
  readFile: (filePath: string) => Promise<{ success: boolean; content?: string; error?: string }>
  writeFile: (filePath: string, content: string) => Promise<{ success: boolean; error?: string }>
  onFsChange: (callback: (event: FsChangeEvent) => void) => () => void
  onClaudeEvent: (callback: (processId: string, event: CLIEvent) => void) => () => void
  onTurnComplete: (callback: (processId: string, code: number | null) => void) => () => void
  onSubAgentSpawned: (callback: (info: SubAgentInfo) => void) => () => void
  onSubAgentCompleted: (callback: (info: SubAgentCompletedInfo) => void) => () => void
  onSpawned: (callback: (processId: string, config: SpawnConfig) => void) => () => void
  saveSession: (data: SessionData) => Promise<{ success: boolean; path?: string; error?: string }>
  loadSession: () => Promise<{ success: boolean; data?: SessionData; error?: string }>
  listSessions: () => Promise<{ name: string; savedAt: number; path: string }[]>
  loadSessionByName: (name: string) => Promise<{ success: boolean; data?: SessionData; error?: string }>
  deleteSession: (name: string) => Promise<{ success: boolean; error?: string }>
  // Terminal
  spawnTerminal: (config: TerminalSpawnConfig) => Promise<string>
  writeTerminal: (ptyId: string, data: string) => void
  resizeTerminal: (ptyId: string, cols: number, rows: number) => void
  killTerminal: (ptyId: string) => void
  getTerminalScrollback: (ptyId: string) => Promise<string>
  onTerminalData: (callback: (ptyId: string, data: string) => void) => () => void
  onTerminalExit: (callback: (ptyId: string, exitCode: number) => void) => () => void
  // Editor
  gitDiffFile: (filePath: string) => Promise<{ success: boolean; diff?: string; error?: string }>
  readFileBase64: (filePath: string) => Promise<{ success: boolean; data?: string; error?: string }>
  // File Server
  startFileServer: (rootDir: string) => Promise<{ port: number; serverId: string }>
  stopFileServer: (serverId: string) => Promise<void>
  // Git
  gitInit: (cwd: string) => Promise<{ success: boolean; error?: string }>
  // Filesystem
  stat: (filePath: string) => Promise<{ exists: boolean; isDirectory: boolean }>
  // Zoom
  getZoomFactor: () => number
  setZoomFactor: (factor: number) => void
  // Theme
  setNativeTheme: (themeType: 'dark' | 'light') => void
  // Settings
  getSettings: () => Promise<import('./settings-types').AppSettings>
  updateSettings: (partial: Record<string, unknown>) => Promise<import('./settings-types').AppSettings>
  resetSettings: () => Promise<import('./settings-types').AppSettings>
  // Auto-Save
  autoSave: {
    checkRecovery: () => Promise<{ available: boolean; savedAt?: number; manualSavedAt?: number }>
    load: () => Promise<{ success: boolean; data?: SessionData; error?: string }>
    save: (data: SessionData) => void
    force: () => void
    onRequest: (callback: () => void) => () => void
  }
  // DevTools
  devtoolsOpen: (browserWebContentsId: number) => Promise<{ success: boolean; error?: string }>

  // Agent Templates + Prompts
  loadAgentTemplates: () => Promise<import('./agent-template-types').AgentTemplate[]>
  saveAgentTemplates: (templates: import('./agent-template-types').AgentTemplate[]) => Promise<void>
  loadSavedPrompts: () => Promise<import('./prompt-types').SavedPrompt[]>
  saveSavedPrompts: (prompts: import('./prompt-types').SavedPrompt[]) => Promise<void>

  // Skills
  loadSkill: (name: string, projectPath?: string) => Promise<import('./orchestrator-types').SkillFile | null>
  loadSkills: (projectPath?: string) => Promise<import('./orchestrator-types').SkillFile[]>

  // SDK Engine
  sdkCreate: (config: {
    model: string
    systemPrompt?: string
    cwd?: string
    allowedTools?: string[]
    permissionMode?: import('./types').PermissionMode
    maxTurns?: number
  }) => Promise<{ engineId: string }>
  sdkSendMessage: (engineId: string, message: string) => Promise<{ success: boolean }>
  sdkAbort: (engineId: string) => Promise<void>
  sdkDestroy: (engineId: string) => Promise<void>
  sdkRespondQuestion: (engineId: string, toolUseId: string, response: string) => Promise<void>
  sdkSetPlanMode: (engineId: string, enabled: boolean) => Promise<void>
  sdkPermissionResponse: (engineId: string, toolUseId: string, decision: string, scope?: string) => Promise<void>
  sdkTestConnection: () => Promise<{ success: boolean; error?: string; model?: string }>
  onSdkEvent: (engineId: string, callback: (event: CardEvent) => void) => () => void

  // Database
  db: {
    connect: (req: import('./database-types').DbConnectRequest) => Promise<import('./database-types').DbConnectResponse>
    disconnect: (connectionId: string) => Promise<void>
    testConnection: (config: import('./database-types').DatabaseConfig, password?: string) => Promise<{ success: boolean; error?: string; latencyMs?: number }>
    getSchemas: (connectionId: string) => Promise<import('./database-types').SchemaInfo[]>
    getTables: (connectionId: string, schema?: string) => Promise<import('./database-types').TableInfo[]>
    getColumns: (connectionId: string, table: string, schema?: string) => Promise<import('./database-types').ColumnInfo[]>
    getIndexes: (connectionId: string, table: string, schema?: string) => Promise<import('./database-types').IndexInfo[]>
    getConstraints: (connectionId: string, table: string, schema?: string) => Promise<import('./database-types').ConstraintInfo[]>
    getPrimaryKeys: (connectionId: string, table: string, schema?: string) => Promise<string[]>
    executeQuery: (connectionId: string, sql: string, params?: unknown[]) => Promise<import('./database-types').QueryResult>
    cancelQuery: (connectionId: string, queryId: string) => Promise<void>
  }

  // Claude Settings (Claude Code's own settings files)
  claudeSettings: {
    readAll: (projectPath: string) => Promise<import('./claude-settings-types').ScopedClaudeSettings>
    readScope: (projectPath: string, scope: import('./claude-settings-types').SettingsScope) => Promise<import('./claude-settings-types').ClaudeSettings>
    writeScope: (projectPath: string, scope: import('./claude-settings-types').SettingsScope, partial: Record<string, unknown>) => Promise<import('./claude-settings-types').ScopedClaudeSettings>
    addPermission: (projectPath: string, scope: import('./claude-settings-types').SettingsScope, type: import('./claude-settings-types').RuleType, rule: string) => Promise<import('./claude-settings-types').ScopedClaudeSettings>
    removePermission: (projectPath: string, scope: import('./claude-settings-types').SettingsScope, type: import('./claude-settings-types').RuleType, rule: string) => Promise<import('./claude-settings-types').ScopedClaudeSettings>
    addHook: (projectPath: string, scope: import('./claude-settings-types').SettingsScope, event: string, hook: import('./claude-settings-types').HookEntry) => Promise<import('./claude-settings-types').ScopedClaudeSettings>
    removeHook: (projectPath: string, scope: import('./claude-settings-types').SettingsScope, event: string, index: number) => Promise<import('./claude-settings-types').ScopedClaudeSettings>
    updateHook: (projectPath: string, scope: import('./claude-settings-types').SettingsScope, event: string, index: number, hook: import('./claude-settings-types').HookEntry) => Promise<import('./claude-settings-types').ScopedClaudeSettings>
    addMcp: (projectPath: string, scope: import('./claude-settings-types').SettingsScope, name: string, config: import('./claude-settings-types').McpServerConfig) => Promise<import('./claude-settings-types').ScopedClaudeSettings>
    removeMcp: (projectPath: string, scope: import('./claude-settings-types').SettingsScope, name: string) => Promise<import('./claude-settings-types').ScopedClaudeSettings>
    updateMcp: (projectPath: string, scope: import('./claude-settings-types').SettingsScope, name: string, config: import('./claude-settings-types').McpServerConfig) => Promise<import('./claude-settings-types').ScopedClaudeSettings>
    setDisableHooks: (projectPath: string, scope: import('./claude-settings-types').SettingsScope, disabled: boolean) => Promise<import('./claude-settings-types').ScopedClaudeSettings>
    watchProject: (projectPath: string) => void
    unwatchProject: (projectPath: string) => void
    onChanged: (callback: (projectPath: string, settings: import('./claude-settings-types').ScopedClaudeSettings) => void) => () => void
  }

  // Workflow Persistence
  workflow: {
    save: (projectPath: string, workflowId: string, data: object) => Promise<void>
    load: (projectPath: string, workflowId: string) => Promise<object | null>
    list: (projectPath: string) => Promise<string[]>
    delete: (projectPath: string, workflowId: string) => Promise<void>
    writeContext: (projectPath: string, workflowId: string, filename: string, content: string) => Promise<void>
    readContext: (projectPath: string, workflowId: string, filename: string) => Promise<string | null>
    capturePhaseBaseline: (projectPath: string, workflowId: string, phaseIndex: number, phaseFiles: string[]) => Promise<void>
    capturePhaseFailure: (projectPath: string, workflowId: string, phaseIndex: number) => Promise<void>
    archive: (projectPath: string, workflowId: string) => Promise<void>
    readIndex: (projectPath: string) => Promise<{ id: string; label: string; status: string; date: string; costUsd: number; phaseCount: number }[]>
    updateIndex: (projectPath: string, entry: { id: string; label: string; status: string; date: string; costUsd: number; phaseCount: number }) => Promise<void>
    removeFromIndex: (projectPath: string, workflowId: string) => Promise<void>
  }
}

export interface SubAgentCompletedInfo {
  taskId: string
  toolUseId: string
  status: 'completed' | 'error'
  summary: string
}

// ─── File Tree ───

export interface FileTreeEntry {
  name: string
  path: string
  isDirectory: boolean
  children?: FileTreeEntry[]
}

export interface FsChangeEvent {
  type: 'add' | 'unlink' | 'addDir' | 'unlinkDir' | 'change'
  path: string
  rootPath: string
}

// ─── Focus Mode ───

export interface FocusModeTab {
  id: string
  type: 'editor' | 'terminal' | 'claude'
  label: string
  filePath?: string   // for editor tabs
  cardId?: string     // for terminal/claude tabs — references terminal/card ID in store
}

// ─── Session Persistence ───

export interface SerializedQuickCommands {
  id: string
  parentProjectId: string | null
  label?: string
  position?: { x: number; y: number }
  size?: { width: number; height: number }
}

export interface SerializedPipelineConnection {
  sourceCardId: string
  targetCardId: string
  mode: string
  transformPrompt?: string
  maxIterations?: number
}

export interface SessionData {
  version: 1
  name: string
  savedAt: number
  cards: SerializedCard[]
  projects: SerializedProject[]
  terminals: SerializedTerminal[]
  quickCommands?: SerializedQuickCommands[]
  editors?: SerializedEditor[]
  browsers?: SerializedBrowser[]
  connections: SerializedConnection[]
  pipelineConnections?: SerializedPipelineConnection[]
  databases?: import('./database-types').SerializedDatabaseCard[]
  queryCards?: import('./database-types').SerializedQueryCard[]
  tableCards?: import('./database-types').SerializedTableCard[]
  groups?: SerializedGroup[]
  orchestrators?: import('./orchestrator-types').OrchestratorEntry[]
  savedConnections?: any[]
  globalFontScale?: number
  fontScales?: Record<string, number>
  activeThemeName?: string
}

export interface SerializedGroup {
  id: string
  category: 'workspace' | 'terminal'
  tabs: { cardId: string; typeId: string }[]
  activeTabIndex: number
  position?: { x: number; y: number }
  size?: { width: number; height: number }
}

export interface SerializedCard {
  id: string
  engineType?: EngineType       // 'cli' if missing (backwards compat)
  sessionId: string | null
  parentCardId: string | null
  parentToolUseId: string | null
  taskId: string | null
  status: CardStatus
  model: string
  cwd: string
  label: string
  messages: ConversationMessage[]
  costUsd: number
  tokenUsage: {
    input: number
    output: number
    cacheRead: number
    cacheWrite: number
    lastInput: number
  }
  startedAt: number
  completedAt: number | null
  childCardIds: string[]
  contextFiles: string[]
  pinnedFiles?: string[]
  planMode?: boolean
  position?: { x: number; y: number }
  size?: { width: number; height: number }
  permissionMode?: PermissionMode
  allowedTools?: string[]
  orchestratorId?: string
  spawnCollapsed?: boolean
  collapsed?: boolean
  templateId?: string
  dockedChildIds?: string[]
  activeDockedChildId?: string
  dockedPanelWidth?: number
  filesTouched?: string[]
}

export interface SerializedProject {
  id: string
  name: string
  path: string
  model?: string
  position?: { x: number; y: number }
  size?: { width: number; height: number }
  docked?: boolean
  dockedChildOffsets?: Record<string, { x: number; y: number }>
  exportPath?: string
  collapsed?: boolean
}

export interface SerializedTerminal {
  id: string
  cwd: string
  shell: string
  model?: string
  label: string
  parentProjectId: string | null
  position?: { x: number; y: number }
  size?: { width: number; height: number }
  scrollback?: string
  collapsed?: boolean
}

export interface SerializedConnection {
  source: string
  target: string
  toolUseId: string
}

declare global {
  interface Window {
    api: OrbiterAPI
  }
}
