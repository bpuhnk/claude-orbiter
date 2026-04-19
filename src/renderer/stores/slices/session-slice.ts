// ─── Session Slice ───
// Save and restore session state.

import type { StateCreator } from 'zustand'
import type { OrbiterStore, SessionSlice, ProjectState, DatabaseCardStoreEntry, QueryCardStoreEntry, TableCardStoreEntry, SavedConnection, CardState, EditorState, TerminalState, QuickCommandsState, BrowserState, GroupEntry } from '../orbiter-store-types'
import type {
  SessionData, SerializedCard, SerializedProject, SerializedTerminal,
  SerializedQuickCommands, SerializedEditor, SerializedConnection,
  SerializedPipelineConnection, TerminalSpawnConfig,
} from '../../../shared/types'
import { getThemeByName, applyTheme } from '../../lib/theme-engine'
import { applyMonacoTheme } from '../../lib/monaco-setup'

import { setCardCounter } from '../lib/position'

export const createSessionSlice: StateCreator<OrbiterStore, [], [], SessionSlice> = (set, get) => ({
  sessionName: 'default',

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
      id: card.id, engineType: card.engineType, sessionId: card.sessionId, parentCardId: card.parentCardId,
      parentToolUseId: card.parentToolUseId, taskId: card.taskId,
      status: card.status, model: card.model, cwd: card.cwd, label: card.label,
      messages: card.messages, costUsd: card.costUsd, tokenUsage: card.tokenUsage,
      startedAt: card.startedAt, completedAt: card.completedAt,
      childCardIds: card.childCardIds, contextFiles: card.contextFiles,
      planMode: card.planMode, permissionMode: card.permissionMode,
      allowedTools: card.allowedTools.length > 0 ? card.allowedTools : undefined,
      pinnedFiles: card.pinnedFiles.length > 0 ? card.pinnedFiles : undefined,
      position: card.position, size: card.size,
      templateId: card.templateId || undefined,
      orchestratorId: card.orchestratorId || undefined,
      spawnCollapsed: card.spawnCollapsed || undefined,
      collapsed: card.collapsed || undefined,
      dockedChildIds: card.dockedChildIds.length > 0 ? card.dockedChildIds : undefined,
      activeDockedChildId: card.activeDockedChildId || undefined,
      dockedPanelWidth: card.dockedPanelWidth !== 400 ? card.dockedPanelWidth : undefined,
      filesTouched: card.filesTouched && card.filesTouched.length > 0 ? card.filesTouched : undefined,
    }))

    const serializedProjects: SerializedProject[] = realProjects.map((p) => ({
      id: p.id, name: p.name, path: p.path,
      position: p.position, size: p.size,
      docked: p.docked || undefined, dockedChildOffsets: p.dockedChildOffsets || undefined,
      exportPath: p.exportPath || undefined,
      collapsed: p.collapsed || undefined,
    }))

    const serializedTerminals: SerializedTerminal[] = await Promise.all(
      realTerminals.map(async (t) => {
        let scrollback = t.scrollback || ''
        if (t.ptyId && t.status === 'running') {
          try { scrollback = await window.api.getTerminalScrollback(t.ptyId) } catch { /* use existing */ }
        }
        return {
          id: t.id, cwd: t.cwd, shell: t.shell, model: t.model, label: t.label,
          parentProjectId: t.parentProjectId, position: t.position, size: t.size, scrollback,
          collapsed: t.collapsed || undefined,
        }
      })
    )

    const serializedConnections: SerializedConnection[] = realConnections.map((c) => ({
      source: c.source, target: c.target, toolUseId: c.toolUseId,
    }))

    const serializedQuickCommands: SerializedQuickCommands[] = realQuickCommands.map((qc) => ({
      id: qc.id, parentProjectId: qc.parentProjectId, label: qc.label,
      position: qc.position, size: qc.size,
    }))

    const serializedEditors: SerializedEditor[] = realEditors.map((e) => ({
      id: e.id, parentProjectId: e.parentProjectId,
      tabs: e.tabs.map((t) => ({ filePath: t.filePath, fileName: t.fileName })),
      activeTabIndex: e.activeTabIndex, position: e.position, size: e.size,
      dockedTo: e.dockedTo,
      collapsed: e.collapsed || undefined,
    }))

    let serializedPipelineConnections: SerializedPipelineConnection[] = []
    try {
      const { usePipelineStore } = await import('../../stores/pipeline-store')
      const pipelineState = usePipelineStore.getState()
      serializedPipelineConnections = pipelineState.connections.map((c) => ({
        sourceCardId: c.sourceCardId, targetCardId: c.targetCardId,
        mode: c.mode, transformPrompt: c.transformPrompt, maxIterations: c.maxIterations,
      }))
    } catch { /* pipeline store not available */ }

    const serializedBrowsers = realBrowsers.map((b) => ({
      id: b.id, url: b.url, label: b.label, parentProjectId: b.parentProjectId,
      linkedTerminalId: b.linkedTerminalId, position: b.position, size: b.size,
      collapsed: b.collapsed || undefined,
    }))

    const data: SessionData = {
      version: 1, name: state.sessionName, savedAt: Date.now(),
      cards: serializedCards, projects: serializedProjects,
      terminals: serializedTerminals, quickCommands: serializedQuickCommands,
      editors: serializedEditors,
      browsers: [],
      connections: serializedConnections.filter((c) =>
        !c.source.startsWith('browser-') && !c.target.startsWith('browser-')
      ),
      databases: Object.values(state.databases)
        .filter((db) => db.config?.persistSession)
        .map((db) => ({ id: db.id, config: db.config!, position: db.position, size: db.size, collapsed: db.collapsed || undefined })),
      queryCards: Object.values(state.databases)
        .filter((db) => db.config?.persistSession)
        .flatMap((db) => Object.values(state.queryCards)
          .filter((qc) => qc.parentDatabaseId === db.id)
          .map((qc) => ({
            id: qc.id, parentDatabaseId: qc.parentDatabaseId,
            tabs: qc.tabs.map((t) => ({ id: t.id, label: t.label, sql: t.sql })),
            activeTabIndex: qc.activeTabIndex, position: qc.position, size: qc.size,
          }))
        ),
      tableCards: Object.values(state.databases)
        .filter((db) => db.config?.persistSession)
        .flatMap((db) => Object.values(state.tableCards)
          .filter((tc) => tc.parentDatabaseId === db.id)
          .map((tc) => ({
            id: tc.id, parentDatabaseId: tc.parentDatabaseId,
            tableName: tc.tableName, schema: tc.schema,
            position: tc.position, size: tc.size,
          }))
        ),
      savedConnections: state.savedConnections.length > 0 ? state.savedConnections : undefined,
      groups: Object.keys(state.groups).length > 0
        ? Object.values(state.groups).map((g) => ({
            id: g.id, category: g.category, tabs: g.tabs,
            activeTabIndex: g.activeTabIndex, position: g.position, size: g.size,
          }))
        : undefined,
      orchestrators: Object.keys(state.orchestrators).length > 0
        ? Object.values(state.orchestrators).map((o) => ({
            id: o.id, label: o.label, plannerCardId: o.plannerCardId, projectId: o.projectId,
            status: o.status === 'running' ? 'paused' as const
              : (o.status === 'analyzing' || o.status === 'strategy-review') ? 'idle' as const
              : (o.status === 'recovery-analyzing' || o.status === 'recovery-review') ? 'error' as const
              : o.status,
            phases: o.phases.map((p) => ({
              ...p,
              status: (p.status === 'dev-running' || p.status === 'review-running' || p.status === 'retrying')
                ? 'pending' as const : p.status,
              devCardId: null, reviewerCardId: null,
              subAgents: (p.subAgents || []).map((sa) => ({ ...sa, devCardId: null, status: 'pending' as const })),
            })),
            rawPlan: o.rawPlan, activityLog: o.activityLog, config: o.config,
            position: o.position, size: o.size, createdAt: o.createdAt,
            workflowId: o.workflowId,
            brainCardId: null, strategy: o.strategy, brainCostUsd: o.brainCostUsd,
            visible: o.visible,
            subPlans: (o.subPlans || []).map((sp) => ({ ...sp, childOrchestratorId: null, status: 'pending' as const })),
            parentOrchestratorId: o.parentOrchestratorId,
            recoveryStrategy: null,
            hiddenChildIds: [], // agent cards don't survive session boundary
          }))
        : undefined,
      planQueues: Object.keys(state.planQueues).length > 0
        ? Object.fromEntries(
            Object.entries(state.planQueues).map(([pid, entries]) => [
              pid,
              entries.map((e) => ({
                ...e,
                // Reset active entries to queued (matching orchestrator paused-on-save)
                status: e.status === 'active' ? 'queued' as const : e.status,
              })),
            ])
          )
        : undefined,
      planQueueCards: Object.keys(state.planQueueCards).length > 0
        ? Object.values(state.planQueueCards).map((c) => ({ id: c.id, projectId: c.projectId }))
        : undefined,
      auditors: Object.keys(state.auditors).length > 0
        ? Object.values(state.auditors).map((a) => ({
            id: a.id, label: a.label, projectId: a.projectId, auditType: a.auditType,
            // Normalize transient statuses on save
            status: (a.status === 'auditing' || a.status === 'estimating' || a.status === 'planning')
              ? 'configuring' as const : a.status,
            config: a.config, partitions: [], allFindings: a.allFindings,
            activityLog: a.activityLog, costEstimate: a.costEstimate,
            plan: a.plan, orchestratorId: a.orchestratorId,
            brainCardId: null, brainCostUsd: a.brainCostUsd,
            previousAuditId: a.previousAuditId,
            position: a.position, size: a.size,
            createdAt: a.createdAt, completedAt: a.completedAt,
            errorMessage: a.errorMessage,
          }))
        : undefined,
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
    const cards: Record<string, CardState> = {}
    let maxCounter = 0

    for (const sc of data.cards) {
      const num = parseInt(sc.id.replace('card-', ''), 10)
      if (num > maxCounter) maxCounter = num
      const isSubAgent = sc.parentCardId !== null
      let restoredStatus = sc.status
      if (sc.status === 'running' || sc.status === 'spawning') {
        restoredStatus = isSubAgent ? 'completed' : 'idle'
      }
      cards[sc.id] = {
        ...sc, engineType: sc.engineType || 'cli', engineId: null, processId: '',
        streamingText: '', currentToolUse: null, planMode: sc.planMode ?? false,
        permissionMode: sc.permissionMode ?? 'default', allowedTools: sc.allowedTools ?? [],
        pinnedFiles: sc.pinnedFiles ?? [], status: restoredStatus,
        tokenUsage: { ...sc.tokenUsage, lastInput: sc.tokenUsage.lastInput ?? 0 },
        dockedChildIds: sc.dockedChildIds ?? [],
        activeDockedChildId: sc.activeDockedChildId ?? null,
        dockedPanelWidth: sc.dockedPanelWidth ?? 400,
        filesTouched: sc.filesTouched,
      }
    }

    const projects: Record<string, ProjectState> = {}
    for (const sp of data.projects) {
      const num = parseInt(sp.id.replace('project-', ''), 10)
      if (num > maxCounter) maxCounter = num
      projects[sp.id] = {
        id: sp.id, name: sp.name, path: sp.path, model: sp.model,
        position: sp.position, size: sp.size, docked: sp.docked,
        dockedChildOffsets: sp.dockedChildOffsets,
        exportPath: sp.exportPath,
        collapsed: sp.collapsed,
      }
    }

    const terminals: Record<string, TerminalState> = {}
    const terminalSpawnPromises: { id: string; config: TerminalSpawnConfig; st: any }[] = []
    for (const st of data.terminals || []) {
      const num = parseInt(st.id.replace('terminal-', ''), 10)
      if (num > maxCounter) maxCounter = num
      terminals[st.id] = {
        id: st.id, ptyId: '', cwd: st.cwd, shell: st.shell, model: st.model,
        label: st.label, parentProjectId: st.parentProjectId, status: 'running',
        position: st.position, size: st.size, scrollback: st.scrollback, createdAt: Date.now(),
        collapsed: st.collapsed,
      }
      terminalSpawnPromises.push({
        id: st.id,
        config: {
          cwd: st.cwd, shell: st.shell === 'claude' ? 'claude' : undefined,
          model: st.model, parentProjectId: st.parentProjectId || undefined, label: st.label,
        },
        st,
      })
    }

    const quickCommands: Record<string, QuickCommandsState> = {}
    for (const sqc of data.quickCommands || []) {
      const num = parseInt(sqc.id.replace('quickcmds-', ''), 10)
      if (num > maxCounter) maxCounter = num
      quickCommands[sqc.id] = {
        id: sqc.id, parentProjectId: sqc.parentProjectId, label: sqc.label,
        position: sqc.position, size: sqc.size,
      }
    }

    const editors: Record<string, EditorState> = {}
    for (const se of data.editors || []) {
      const num = parseInt(se.id.replace('editor-', ''), 10)
      if (num > maxCounter) maxCounter = num
      const imageExts = new Set(['png', 'jpg', 'jpeg', 'gif', 'svg', 'webp', 'bmp', 'ico', 'avif'])
      editors[se.id] = {
        id: se.id, parentProjectId: se.parentProjectId,
        tabs: se.tabs.map((t) => {
          const ext = t.fileName.split('.').pop()?.toLowerCase() || ''
          return { filePath: t.filePath, fileName: t.fileName, isDirty: false, language: 'plaintext', isImage: imageExts.has(ext) }
        }),
        activeTabIndex: se.activeTabIndex, position: se.position, size: se.size,
        dockedTo: se.dockedTo,
        collapsed: se.collapsed,
      }
    }

    const browsers: Record<string, BrowserState> = {}
    for (const sb of data.browsers || []) {
      const num = parseInt(sb.id.replace('browser-', ''), 10)
      if (num > maxCounter) maxCounter = num
      browsers[sb.id] = {
        id: sb.id, url: sb.url, label: sb.label, parentProjectId: sb.parentProjectId,
        linkedTerminalId: sb.linkedTerminalId, position: sb.position, size: sb.size,
        collapsed: sb.collapsed,
      }
    }

    const restoredSavedConnections: SavedConnection[] = data.savedConnections || []

    const restoredDatabases: Record<string, DatabaseCardStoreEntry> = {}
    const restoredQueryCards: Record<string, QueryCardStoreEntry> = {}
    const restoredTableCards: Record<string, TableCardStoreEntry> = {}

    if (data.databases) {
      for (const sdb of data.databases) {
        restoredDatabases[sdb.id] = {
          id: sdb.id, config: sdb.config, status: 'disconnected',
          connectionId: null, serverVersion: null, latencyMs: null, error: null,
          position: sdb.position, size: sdb.size,
          collapsed: sdb.collapsed,
        }
      }
    }
    if (data.queryCards) {
      for (const sqc of data.queryCards) {
        if (restoredDatabases[sqc.parentDatabaseId]) {
          restoredQueryCards[sqc.id] = {
            id: sqc.id, parentDatabaseId: sqc.parentDatabaseId, connectionId: '',
            tabs: (sqc.tabs || []).map((t: { id: string; label: string; sql: string }) => ({
              id: t.id, label: t.label, sql: t.sql, result: null, error: null, isExecuting: false,
            })),
            activeTabIndex: sqc.activeTabIndex, position: sqc.position, size: sqc.size,
          }
        }
      }
    }
    if (data.tableCards) {
      for (const stc of data.tableCards) {
        if (restoredDatabases[stc.parentDatabaseId]) {
          restoredTableCards[stc.id] = {
            id: stc.id, parentDatabaseId: stc.parentDatabaseId, connectionId: '',
            tableName: stc.tableName, schema: stc.schema,
            position: stc.position, size: stc.size,
          }
        }
      }
    }

    // Restore groups — validate that all referenced tab.cardId values exist
    const restoredGroups: Record<string, GroupEntry> = {}
    if (data.groups) {
      const allEntities = { ...projects, ...cards, ...terminals, ...quickCommands, ...editors, ...browsers, ...restoredDatabases }
      for (const sg of data.groups) {
        const validTabs = sg.tabs.filter((t) => allEntities[t.cardId])
        if (validTabs.length >= 2) {
          restoredGroups[sg.id] = {
            id: sg.id, category: sg.category, tabs: validTabs,
            activeTabIndex: Math.min(sg.activeTabIndex, validTabs.length - 1),
            position: sg.position, size: sg.size,
          }
        }
      }
    }

    // Restore orchestrators
    const restoredOrchestrators: Record<string, import('../../../shared/orchestrator-types').OrchestratorEntry> = {}
    if ((data as any).orchestrators) {
      for (const so of (data as any).orchestrators) {
        // Backward compat: ensure new fields have defaults for old sessions
        so.subPlans = so.subPlans ?? []
        so.parentOrchestratorId = so.parentOrchestratorId ?? null
        so.recoveryStrategy = so.recoveryStrategy ?? null
        so.hiddenChildIds = so.hiddenChildIds ?? []
        if (so.config) {
          so.config.monolithMode = so.config.monolithMode ?? false
          so.config.maxParallelSubPlans = so.config.maxParallelSubPlans ?? 2
          so.config.autoCleanup = so.config.autoCleanup ?? false
          so.config.useAgentTeams = so.config.useAgentTeams ?? false
        }
        for (const p of so.phases ?? []) {
          p.subAgents = p.subAgents ?? []
        }
        restoredOrchestrators[so.id] = so
      }
    }

    // Enrich orchestrators with disk-persisted workflow data
    for (const orch of Object.values(restoredOrchestrators)) {
      if (orch.projectId && projects[orch.projectId]?.path) {
        try {
          const diskData = await window.api.workflow.load(
            projects[orch.projectId].path,
            orch.workflowId || orch.id,
          ) as Record<string, unknown> | null
          if (diskData) {
            if (Array.isArray(diskData.phases)) {
              orch.phases = diskData.phases as typeof orch.phases
              for (const p of orch.phases) { p.subAgents = p.subAgents ?? [] }
            }
            if (Array.isArray(diskData.activityLog)) orch.activityLog = diskData.activityLog as typeof orch.activityLog
            if (diskData.strategy !== undefined) orch.strategy = diskData.strategy as typeof orch.strategy
            if (typeof diskData.brainCostUsd === 'number') orch.brainCostUsd = diskData.brainCostUsd
            if (typeof diskData.rawPlan === 'string') orch.rawPlan = diskData.rawPlan
            // Use disk status if it was saved more recently than the session
            if (typeof diskData.savedAt === 'number' && diskData.savedAt > ((data as any).savedAt || 0)) {
              if (typeof diskData.status === 'string') {
                // Normalize transient statuses that shouldn't survive a restart
                const ds = diskData.status as string
                orch.status = (
                  ds === 'running' ? 'paused'
                  : ds === 'analyzing' || ds === 'strategy-review' ? 'idle'
                  : ds === 'recovery-analyzing' || ds === 'recovery-review' ? 'error'
                  : ds
                ) as typeof orch.status
              }
            }
          }
        } catch { /* disk read failed — use session data as-is */ }
      }
    }

    // Update counter — use a module-level workaround since cardCounter is let
    // The position module exports cardCounter as let, we need to set it
    setCardCounter(maxCounter)

    // Restore plan queues
    const restoredPlanQueues: Record<string, import('../../../shared/orchestrator-types').PlanQueueEntry[]> =
      (data as any).planQueues ?? {}
    const restoredPlanQueueCards: Record<string, import('../../../shared/orchestrator-types').PlanQueueCardEntry> = {}
    if ((data as any).planQueueCards) {
      for (const c of (data as any).planQueueCards) {
        restoredPlanQueueCards[c.id] = c
      }
    }

    // Restore auditors
    const restoredAuditors: Record<string, import('../../../shared/auditor-types').AuditorEntry> = {}
    if ((data as any).auditors) {
      for (const sa of (data as any).auditors) {
        sa.partitions = sa.partitions ?? []
        sa.allFindings = sa.allFindings ?? []
        sa.activityLog = sa.activityLog ?? []
        sa.errorMessage = sa.errorMessage ?? null
        restoredAuditors[sa.id] = sa
      }
    }

    set({
      cards, projects, terminals, quickCommands, editors, browsers,
      databases: restoredDatabases, queryCards: restoredQueryCards,
      tableCards: restoredTableCards, savedConnections: restoredSavedConnections,
      groups: restoredGroups,
      orchestrators: restoredOrchestrators,
      planQueues: restoredPlanQueues,
      planQueueCards: restoredPlanQueueCards,
      auditors: restoredAuditors,
      connections: data.connections, selectedCardId: null,
      sessionName: data.name || 'default',
      globalFontScale: data.globalFontScale ?? 1,
      fontScales: data.fontScales ?? {},
      activeThemeName: data.activeThemeName ?? 'Orbiter Dark',
    })

    // Restore pipeline connections
    if (data.pipelineConnections && data.pipelineConnections.length > 0) {
      import('../../stores/pipeline-store').then(({ usePipelineStore }) => {
        const pipelineStore = usePipelineStore.getState()
        for (const pc of data.pipelineConnections!) {
          if (cards[pc.sourceCardId] && cards[pc.targetCardId]) {
            pipelineStore.addConnection({
              sourceCardId: pc.sourceCardId, targetCardId: pc.targetCardId,
              mode: pc.mode as import('../../../shared/handoff-types').HandoffMode,
              transformPrompt: pc.transformPrompt, maxIterations: pc.maxIterations,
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
    if (theme) { applyTheme(theme); applyMonacoTheme(theme) }

    // Spawn new PTYs for restored terminals
    for (const { id, config } of terminalSpawnPromises) {
      window.api.spawnTerminal(config).then((ptyId) => {
        set((state) => {
          const t = state.terminals[id]
          if (!t) return state
          return { terminals: { ...state.terminals, [id]: { ...t, ptyId, status: 'running' } } }
        })
      }).catch((err) => {
        console.error(`[Session] Failed to restart terminal ${id}:`, err)
        set((state) => {
          const t = state.terminals[id]
          if (!t) return state
          return { terminals: { ...state.terminals, [id]: { ...t, status: 'stopped' } } }
        })
      })
    }

    // Auto-reconnect databases with persisted credentials
    for (const db of Object.values(restoredDatabases)) {
      if (db.config && db.config.persistCredentials) {
        window.api.db.connect({ config: db.config, cardId: db.id }).then((result) => {
          set((state) => {
            const updated = { ...state.databases[db.id], status: 'connected' as const, connectionId: result.connectionId, serverVersion: result.serverVersion, latencyMs: result.latencyMs, error: null }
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
    }

    return true
  },
})
