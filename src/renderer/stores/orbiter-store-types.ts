// ─── Orbiter Store Types ───
// All interfaces and types for the store, consumed by slices and components.

import type {
  CardState,
  CardEvent,
  CLIEvent,
  SubAgentInfo,
  SubAgentCompletedInfo,
  ConversationMessage,
  SpawnConfig,
  BrowserState,
  EditorState,
  TerminalState,
  FocusModeTab,
  PermissionMode,
} from '../../shared/types'
import type { DatabaseConfig, DatabaseConnectionStatus, QueryResult } from '../../shared/database-types'
import type { AgentTemplate } from '../../shared/agent-template-types'
import type { OrchestratorEntry, PlanQueueEntry, PlanQueueCardEntry } from '../../shared/orchestrator-types'
import type { GroupCategory } from './card-registry'

// ─── Entity Interfaces ───

export interface Connection {
  source: string
  target: string
  toolUseId: string
}

export interface ProjectState {
  id: string
  name: string
  path: string
  model?: string
  position?: { x: number; y: number }
  size?: { width: number; height: number }
  isTutorial?: boolean
  docked?: boolean
  dockedChildOffsets?: Record<string, { x: number; y: number }>
  exportPath?: string
  collapsed?: boolean
}

export interface QuickCommandsState {
  id: string
  parentProjectId: string | null
  label?: string
  position?: { x: number; y: number }
  size?: { width: number; height: number }
  isTutorial?: boolean
}

export interface SavedConnection {
  id: string
  label: string
  config: DatabaseConfig
  createdAt: number
}

export interface DatabaseCardStoreEntry {
  id: string
  config: DatabaseConfig | null
  status: DatabaseConnectionStatus
  connectionId: string | null
  serverVersion: string | null
  latencyMs: number | null
  error: string | null
  position?: { x: number; y: number }
  size?: { width: number; height: number }
  collapsed?: boolean
}

export interface QueryTabEntry {
  id: string
  label: string
  sql: string
  result: QueryResult | null
  error: string | null
  isExecuting: boolean
}

export interface QueryCardStoreEntry {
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

export interface TableCardStoreEntry {
  id: string
  parentDatabaseId: string
  connectionId: string
  tableName: string
  schema: string
  position?: { x: number; y: number }
  size?: { width: number; height: number }
}

// ─── Group Types ───

export type { GroupCategory } from './card-registry'

export interface GroupTab {
  cardId: string   // ID of the member card (e.g. "project-3", "db-7")
  typeId: string   // Registry typeId (e.g. "projectCard", "databaseCard")
}

export interface GroupEntry {
  id: string
  category: GroupCategory
  tabs: GroupTab[]          // ordered; tabs[0] is the "lead"
  activeTabIndex: number
  position?: { x: number; y: number }
  size?: { width: number; height: number }
}

export interface PendingResume {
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

// ─── Slice Interfaces ───
// Each slice exports its own interface. The OrbiterStore is their intersection.

export interface CardSlice {
  cards: Record<string, CardState>
  _pendingResume: PendingResume | null
  _pendingCliTemplates: Array<{ template: AgentTemplate; projectId?: string; onCreated?: (cardId: string) => void; silent?: boolean; position?: { x: number; y: number } }>
  createSdkChat: (projectId?: string) => void
  spawnAgentCard: (template: AgentTemplate, projectId?: string, options?: { silent?: boolean; position?: { x: number; y: number } }) => string
  spawnCliFromTemplate: (template: AgentTemplate, projectId?: string, initialPrompt?: string, options?: { onCreated?: (cardId: string) => void; silent?: boolean; position?: { x: number; y: number } }) => void
  handleSdkEvent: (cardId: string, event: CardEvent) => void
  handleSpawned: (processId: string, config: SpawnConfig) => void
  handleEvent: (processId: string, event: CLIEvent) => void
  handleTurnComplete: (processId: string, code: number | null) => void
  handleSubAgentSpawned: (info: SubAgentInfo) => void
  handleSubAgentCompleted: (info: SubAgentCompletedInfo) => void
  addUserMessage: (cardId: string, text: string) => void
  sendCardMessage: (cardId: string, message: string) => void
  respondToCliPermission: (cardId: string, requestId: string, allow: boolean) => void
  dismissCard: (cardId: string) => void
  resetCard: (cardId: string) => void
  pruneCardMessages: (cardId: string, summaryText: string) => void
  togglePlanMode: (cardId: string) => void
  setCardPermissionMode: (cardId: string, mode: PermissionMode) => void
  setCardAllowedTools: (cardId: string, tools: string[]) => void
  addContextFile: (cardId: string, filePath: string) => void
  removeContextFile: (cardId: string, filePath: string) => void
  pinFile: (cardId: string, filePath: string) => void
  unpinFile: (cardId: string, filePath: string) => void
  unpinAllFiles: (cardId: string) => void
  selectDockedTool: (parentCardId: string, childCardId: string) => void
  collapseDockedToolPanel: (parentCardId: string) => void
  undockTool: (parentCardId: string, childCardId: string) => void
  setDockedToolPanelWidth: (parentCardId: string, width: number) => void
}

export interface ProjectSlice {
  projects: Record<string, ProjectState>
  openProject: (dirPath: string, model: string, permissionMode?: PermissionMode, prompt?: string) => void
  createProject: (config: CreateProjectConfig) => Promise<void>
  dismissProject: (projectId: string) => void
  dockProject: (projectId: string) => void
  undockProject: (projectId: string) => void
  dockAll: () => void
  undockAll: () => void
  setProjectExportPath: (projectId: string, exportPath: string | undefined) => void
}

export interface TerminalSlice {
  terminals: Record<string, TerminalState>
  openTerminal: (cwd: string, parentProjectId: string, shell?: string, model?: string) => Promise<void>
  dismissTerminal: (terminalId: string) => void
  handleTerminalExit: (ptyId: string) => void
}

export interface EditorSlice {
  editors: Record<string, EditorState>
  activeEditorId: string | null
  openFileInEditor: (projectId: string, filePath: string, options?: { preview?: boolean }) => void
  openFileInNewEditor: (projectId: string, filePath: string) => void
  closeEditorTab: (editorId: string, tabIndex: number) => void
  setActiveTab: (editorId: string, tabIndex: number) => void
  markEditorDirty: (editorId: string, filePath: string, dirty: boolean) => void
  dismissEditor: (editorId: string) => void
  dockEditor: (editorId: string, targetId: string, side: 'left' | 'right') => void
  undockEditor: (editorId: string) => void
  toggleDockedEditorCollapse: (editorId: string) => void
  setDockedEditorWidth: (editorId: string, width: number) => void
}

export interface BrowserSlice {
  browsers: Record<string, BrowserState>
  quickCommands: Record<string, QuickCommandsState>
  openBrowser: (url: string, parentProjectId: string, linkedTerminalId?: string, fileServerId?: string) => void
  updateBrowserUrl: (browserId: string, url: string) => void
  openDevTools: (browserCardId: string, browserWebContentsId: number) => void
  dismissBrowser: (browserId: string) => void
  openQuickCommands: (parentProjectId?: string) => void
  dismissQuickCommands: (id: string) => void
}

export interface DatabaseSlice {
  databases: Record<string, DatabaseCardStoreEntry>
  queryCards: Record<string, QueryCardStoreEntry>
  tableCards: Record<string, TableCardStoreEntry>
  savedConnections: SavedConnection[]
  openDatabaseCard: (parentProjectId?: string) => void
  updateDatabaseCard: (id: string, partial: Partial<DatabaseCardStoreEntry>) => void
  dismissDatabaseCard: (id: string) => void
  saveConnection: (config: DatabaseConfig, label?: string) => void
  deleteSavedConnection: (connectionId: string) => void
  openQueryCard: (parentDatabaseId: string, connectionId: string, sql?: string, autoExecute?: boolean, params?: unknown[]) => void
  dismissQueryCard: (id: string) => void
  addQueryTab: (queryCardId: string, sql?: string) => void
  closeQueryTab: (queryCardId: string, tabIndex: number) => void
  setActiveQueryTab: (queryCardId: string, tabIndex: number) => void
  updateQueryTab: (queryCardId: string, tabId: string, partial: Partial<QueryTabEntry>) => void
  openTableCard: (parentDatabaseId: string, connectionId: string, tableName: string, schema: string) => void
  dismissTableCard: (id: string) => void
}

export interface GroupSlice {
  groups: Record<string, GroupEntry>
  createGroup: (cardIdA: string, cardIdB: string) => string | null
  addTabToGroup: (groupId: string, cardId: string) => boolean
  removeTabFromGroup: (groupId: string, tabIndex: number) => void
  setActiveGroupTab: (groupId: string, tabIndex: number) => void
  splitTabToStandalone: (groupId: string, tabIndex: number) => void
  dissolveGroup: (groupId: string) => void
  getGroupForCard: (cardId: string) => string | null
}

export interface ConnectionSlice {
  connections: Connection[]
}

export interface CanvasSlice {
  selectedCardId: string | null
  focusNodeId: string | null
  zoomToNodeId: string | null
  canvasFilter: { status?: string; projectId?: string; model?: string } | null
  globalFontScale: number
  fontScales: Record<string, number>
  activeThemeName: string
  settingsModeActive: boolean
  settingsCategory: string
  selectCard: (cardId: string | null) => void
  focusNode: (nodeId: string) => void
  zoomToNode: (nodeId: string) => void
  setActiveEditor: (editorId: string) => void
  setCanvasFilter: (filter: { status?: string; projectId?: string; model?: string } | null) => void
  setGlobalFontScale: (scale: number) => void
  setNodeFontScale: (nodeId: string, scale: number | null) => void
  getNodeFontScale: (nodeId: string) => number
  setTheme: (themeName: string) => void
  enterSettings: (category?: string) => void
  exitSettings: () => void
  updateNodePosition: (nodeId: string, position: { x: number; y: number }) => void
  updateNodeSize: (nodeId: string, size: { width: number; height: number }) => void
  toggleCardCollapse: (nodeId: string) => void
  renameNode: (nodeId: string, label: string) => void
}

export interface FocusModeSlice {
  focusModeProjectId: string | null
  focusModeTabs: FocusModeTab[]
  focusModeActiveTabId: string | null
  focusModeBottomTabs: FocusModeTab[]
  focusModeActiveBottomTabId: string | null
  focusModeBottomPanelHeight: number
  focusModeBottomCollapsed: boolean
  _focusModeProtectedPaths: string[]
  enterFocusMode: (projectId: string) => void
  exitFocusMode: () => void
  focusModeOpenFile: (filePath: string) => void
  closeFocusModeTab: (tabId: string) => void
  setFocusModeActiveTab: (tabId: string) => void
  closeFocusModeBottomTab: (tabId: string) => void
  setFocusModeActiveBottomTab: (tabId: string) => void
  setFocusModeBottomPanelHeight: (height: number) => void
  toggleFocusModeBottomPanel: () => void
}

export interface SessionSlice {
  sessionName: string
  saveSession: () => Promise<void>
  restoreSession: (name?: string) => Promise<boolean>
}

export interface TutorialSlice {
  tutorialActive: boolean
  tutorialStep: number
  startTutorial: () => void
  nextTutorialStep: () => void
  prevTutorialStep: () => void
  endTutorial: () => void
}

export interface OrchestratorSlice {
  orchestrators: Record<string, OrchestratorEntry>
  planQueues: Record<string, PlanQueueEntry[]>
  planQueueCards: Record<string, PlanQueueCardEntry>
  createOrchestrator: (plannerCardId?: string, projectId?: string) => string
  dismissOrchestrator: (id: string) => void
  receivePlan: (orchestratorId: string, planText: string) => void
  startWorkflow: (orchestratorId: string) => void
  pauseWorkflow: (orchestratorId: string) => void
  resumeWorkflow: (orchestratorId: string) => void
  approveStrategy: (orchestratorId: string) => void
  rejectStrategy: (orchestratorId: string) => void
  _onDevCompleted: (orchestratorId: string, phaseId: string) => void
  _onDevErrored: (orchestratorId: string, phaseId: string) => void
  _onReviewCompleted: (orchestratorId: string, phaseId: string) => void
  _advanceWorkflow: (orchestratorId: string) => void
  updateOrchestratorConfig: (orchestratorId: string, patch: Partial<import('../../shared/orchestrator-types').OrchestratorConfig>) => void
  _onSubAgentCompleted: (orchestratorId: string, phaseId: string, subAgentId: string) => void
  _advanceMonolithWorkflow: (orchestratorId: string) => void
  _onChildOrchestratorCompleted: (parentOrchId: string, subPlanId: string) => void
  quickRetry: (orchestratorId: string) => void
  retryWithRecovery: (orchestratorId: string) => void
  approveRecoveryStrategy: (orchestratorId: string) => void
  rejectRecoveryStrategy: (orchestratorId: string) => void
  cleanupProjectAgents: (projectId: string, mode: 'completed' | 'all') => void
  confirmConfiguration: (orchestratorId: string) => void
  hideAgentCards: (orchestratorId: string) => void
  toggleCardVisibility: (orchestratorId: string, cardId: string) => void
  enqueuePlan: (projectId: string, orchestratorId: string, plannerCardId: string, fileManifest: string[]) => void
  advanceQueue: (projectId: string) => void
  runStalenessCheck: (projectId: string, entryId: string) => Promise<void>
  startQueuedPlan: (projectId: string, entryId: string) => void
  reorderQueue: (projectId: string, entryId: string, newPosition: number) => void
  removeFromQueue: (projectId: string, entryId: string) => void
}

export interface AuditorSlice {
  auditors: Record<string, import('../../shared/auditor-types').AuditorEntry>
  createAuditor: (projectId: string, auditType: import('../../shared/auditor-types').AuditType) => string
  updateAuditorConfig: (auditorId: string, patch: Partial<import('../../shared/auditor-types').AuditConfig>) => void
  dismissAuditor: (id: string) => void
  startEstimate: (auditorId: string) => void
  skipEstimate: (auditorId: string) => void
  startAudit: (auditorId: string) => void
  triageFinding: (auditorId: string, findingId: string, triage: import('../../shared/auditor-types').FindingTriage) => void
  bulkTriageFindings: (auditorId: string, findingIds: string[], triage: import('../../shared/auditor-types').FindingTriage) => void
  generatePlan: (auditorId: string) => void
  rejectPlan: (auditorId: string) => void
  executeWithOrchestrator: (auditorId: string) => void
  exportToVault: (auditorId: string) => Promise<void>
  reAudit: (auditorId: string) => string
}

// ─── Composed Store Type ───

export type OrbiterStore =
  CardSlice &
  ProjectSlice &
  TerminalSlice &
  EditorSlice &
  BrowserSlice &
  DatabaseSlice &
  GroupSlice &
  ConnectionSlice &
  CanvasSlice &
  FocusModeSlice &
  SessionSlice &
  TutorialSlice &
  OrchestratorSlice &
  AuditorSlice

// Re-export commonly used types for convenience
export type { CardState, CardEvent, CLIEvent, ConversationMessage, SpawnConfig, BrowserState, EditorState, TerminalState, FocusModeTab, PermissionMode } from '../../shared/types'
export type { DatabaseConfig, DatabaseConnectionStatus, QueryResult } from '../../shared/database-types'
export type { AgentTemplate } from '../../shared/agent-template-types'
