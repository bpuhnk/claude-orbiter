// ─── Auditor Slice ───

import type { StateCreator } from 'zustand'
import type { OrbiterStore, AuditorSlice } from '../orbiter-store-types'
import type { AgentTemplate } from '../../../shared/agent-template-types'
import type {
  AuditorEntry,
  AuditPartition,
  AuditorActivityLogEntry,
  AuditorActivityLogEntryType,
} from '../../../shared/auditor-types'
import { DEFAULT_AUDITOR_CONFIG, AUDIT_TYPE_META } from '../../../shared/auditor-types'
import { registerCardType } from '../card-registry'
import { getRightmostEdge, NODE_GAP, incrementCardCounter, getProjectSiblingBottom } from '../lib/position'
import { logEntry as genericLogEntry } from '../lib/activity-log'
import { watchCard, watchCardReady } from '../lib/orchestrator-watcher'
import { estimateAuditCost, estimateFindingRemediationCost, sumCostRanges } from '../lib/cost-estimator'
import {
  parseScanFindings,
  deduplicateFindings,
  buildRemediationPlan,
} from '../lib/auditor-engine'
import {
  createAuditorBrain,
  analyzeAndPartition,
  buildScanAgentPrompt,
  generateRemediationPlan,
} from '../lib/auditor-llm'
import type { Brain } from '../lib/brain-factory'
import {
  exportCardsForProject,
  serializeConversation,
  slugifyForConversation,
  getProjectBasePath,
  generateAuditorFolderName,
} from '../../lib/markdown-export'

import { AuditorCard } from '../../components/Card/AuditorCard'

// Active brain instances — keyed by auditorId
const brainInstances = new Map<string, Brain>()

function destroyBrain(auditorId: string): void {
  const brain = brainInstances.get(auditorId)
  if (brain) {
    brain.destroy().catch(() => {})
    brainInstances.delete(auditorId)
  }
}

/**
 * Vault-gated conversation persistence. Writes a structured markdown conversation file
 * under `{vault}/{project-slug}/audits/{auditor-folder}/conversations/{filename}`, but
 * only if the project has a vault configured. Silent no-op otherwise (memory is still
 * freed by the prune step that follows). Errors are logged, never thrown — a failed
 * export must not block pruning. writeFile creates parent directories recursively.
 */
async function persistConversationToVault(
  exportPath: string,
  project: { id: string; name: string },
  auditor: AuditorEntry,
  filename: string,
  markdown: string,
): Promise<void> {
  try {
    const projectBase = getProjectBasePath(exportPath, project.name, project.id)
    const auditFolder = generateAuditorFolderName(auditor)
    const dir = `${projectBase}/audits/${auditFolder}/conversations`
    const write = await window.api.writeFile(`${dir}/${filename}`, markdown)
    if (!write.success) console.warn('[auditor] conversation vault write failed:', write.error)
  } catch (err) {
    console.warn('[auditor] conversation vault export threw:', err)
  }
}

/** Clamp a conversation filename to a safe length (keeps .md suffix). */
function clampFilename(name: string, maxLen = 120): string {
  if (name.length <= maxLen) return name
  const suffix = '.md'
  return name.slice(0, maxLen - suffix.length) + suffix
}

/**
 * Persist conversations for all descendant sub-agent cards (Task/Agent-tool spawned children)
 * under the same auditor folder. Walks childCardIds recursively. Caller provides the parent's
 * filename base (no .md) — each child gets `{parentBase}--child{N}-{labelSlug}.md`.
 */
function persistChildConversations(
  get: () => OrbiterStore,
  exportPath: string,
  project: { id: string; name: string },
  auditor: AuditorEntry,
  parentCardId: string,
  parentFilenameBase: string,
  scopeBase: Record<string, string | number | string[]>,
): void {
  const parent = get().cards[parentCardId]
  if (!parent || !parent.childCardIds?.length) return
  parent.childCardIds.forEach((childId, idx) => {
    const child = get().cards[childId]
    if (!child) return
    const labelSlug = slugifyForConversation(child.label || 'sub-agent', 40) || 'sub-agent'
    const filenameBase = `${parentFilenameBase}--child${idx + 1}-${labelSlug}`
    const filename = clampFilename(`${filenameBase}.md`)
    const markdown = serializeConversation(child.messages, {
      role: 'sub-agent',
      label: child.label || `Sub-agent ${idx + 1}`,
      model: child.model,
      costUsd: child.costUsd,
      tokenUsage: child.tokenUsage,
      startedAt: child.startedAt,
      completedAt: child.completedAt,
      status: child.status === 'error' ? 'error' : 'completed',
      scope: { ...scopeBase, parentCardId, subAgentIndex: idx + 1, parentToolUseId: child.parentToolUseId || '' },
    })
    void persistConversationToVault(exportPath, project, auditor, filename, markdown)
    persistChildConversations(get, exportPath, project, auditor, childId, filenameBase, scopeBase)
  })
}

// ─── Helpers ───

function logEntry(
  type: AuditorActivityLogEntryType,
  message: string,
  partitionId: string | null = null,
  details?: string,
): AuditorActivityLogEntry {
  return genericLogEntry(type, message, partitionId, details) as AuditorActivityLogEntry
}

function updateAuditor(
  state: OrbiterStore,
  id: string,
  patch: Partial<AuditorEntry>,
): { auditors: Record<string, AuditorEntry> } {
  const existing = state.auditors[id]
  if (!existing) return { auditors: state.auditors }
  return {
    auditors: {
      ...state.auditors,
      [id]: { ...existing, ...patch },
    },
  }
}

// ─── Slice ───

export const createAuditorSlice: StateCreator<OrbiterStore, [], [], AuditorSlice> = (set, get) => ({
  auditors: {},

  createAuditor: (projectId, auditType) => {
    const id = `auditor-${incrementCardCounter()}`
    const state = get()
    const project = state.projects[projectId]
    const meta = AUDIT_TYPE_META[auditType]

    // Detect engine type: inherit from project's existing cards, or detect CLI
    const projectCardIds = state.connections
      .filter((c) => c.source === projectId)
      .map((c) => c.target)
    const projectCard = projectCardIds
      .map((cid) => state.cards[cid])
      .find((c) => c != null)

    // If project already has cards, inherit their engine type.
    // Otherwise default to CLI — we'll verify async and fall back to SDK if needed.
    const initialEngineType = projectCard
      ? (projectCard.engineType === 'cli' ? 'cli' as const : 'sdk' as const)
      : 'cli' as const

    // Position relative to parent project, stacking below existing siblings
    let position: { x: number; y: number }
    if (project?.position) {
      const maxBottom = getProjectSiblingBottom(state, projectId)
      if (maxBottom > 0) {
        position = { x: project.position.x + 440, y: maxBottom + NODE_GAP }
      } else {
        position = { x: project.position.x + 440, y: project.position.y }
      }
    } else {
      const edge = getRightmostEdge(state)
      position = edge ? { x: edge.x + NODE_GAP, y: edge.y } : { x: 100, y: 100 }
    }

    const entry: AuditorEntry = {
      id,
      label: `${meta.label} Audit`,
      projectId,
      auditType,
      status: 'configuring',
      config: {
        ...DEFAULT_AUDITOR_CONFIG,
        auditType,
        engineType: initialEngineType,
      },
      partitions: [],
      allFindings: [],
      activityLog: [],
      costEstimate: null,
      plan: null,
      orchestratorId: null,
      brainCardId: null,
      brainCostUsd: 0,
      previousAuditId: null,
      position,
      createdAt: Date.now(),
      completedAt: null,
      errorMessage: null,
    }

    set((s) => ({
      auditors: { ...s.auditors, [id]: entry },
    }))

    // Create connection from project to auditor
    if (project) {
      set((s) => ({
        connections: [...s.connections, { source: projectId, target: id, toolUseId: `audit-${id}` }],
      }))
    }

    // If we defaulted to CLI (no existing cards to inherit from), verify CLI is installed.
    // Fall back to SDK if it's not. This runs async but resolves before the user
    // can leave the configuring step.
    if (!projectCard) {
      window.api.isCliAvailable().then((available) => {
        if (!available) {
          set((s) => updateAuditor(s, id, {
            config: { ...s.auditors[id]?.config!, engineType: 'sdk' },
          }))
        }
      }).catch(() => {
        // If detection fails, fall back to SDK
        set((s) => updateAuditor(s, id, {
          config: { ...s.auditors[id]?.config!, engineType: 'sdk' },
        }))
      })
    }

    return id
  },

  updateAuditorConfig: (auditorId, patch) => {
    set((s) => {
      const auditor = s.auditors[auditorId]
      if (!auditor) return s
      return updateAuditor(s, auditorId, {
        config: { ...auditor.config, ...patch },
      })
    })
  },

  dismissAuditor: (id) => {
    const auditor = get().auditors[id]
    destroyBrain(id)

    // Collect all child card IDs: brain, scan agents, and cards reachable via connections
    const childCardIds = new Set<string>()
    if (auditor) {
      if (auditor.brainCardId) childCardIds.add(auditor.brainCardId)
      for (const p of auditor.partitions) {
        if (p.agentCardId) childCardIds.add(p.agentCardId)
      }
    }
    // Also walk outgoing connections (catches cards not tracked in partitions)
    const connections = get().connections
    const cards = get().cards
    for (const conn of connections) {
      if (conn.source === id && cards[conn.target]) {
        childCardIds.add(conn.target)
      }
    }
    // BFS through child cards' own children and outgoing connections
    const queue = [...childCardIds]
    while (queue.length > 0) {
      const cid = queue.pop()!
      const card = cards[cid]
      if (card) {
        for (const childId of card.childCardIds) {
          if (!childCardIds.has(childId)) { childCardIds.add(childId); queue.push(childId) }
        }
      }
      for (const conn of connections) {
        if (conn.source === cid && !childCardIds.has(conn.target) && cards[conn.target]) {
          childCardIds.add(conn.target)
          queue.push(conn.target)
        }
      }
    }

    // Stop processes for all child cards
    for (const cardId of childCardIds) {
      const card = get().cards[cardId]
      if (!card) continue
      if (card.engineType === 'sdk' && card.engineId) {
        window.api.sdkDestroy(card.engineId).catch(() => {})
      } else if (card.processId && (card.status === 'running' || card.status === 'idle')) {
        window.api.stopClaude(card.processId)
      }
    }

    // Dismiss spawned orchestrator if present
    if (auditor?.orchestratorId && get().orchestrators[auditor.orchestratorId]) {
      get().dismissOrchestrator(auditor.orchestratorId)
    }

    // Export child card conversations to vault before removing
    if (auditor && childCardIds.size > 0) {
      const state = get()
      const project = state.projects[auditor.projectId]
      if (project?.exportPath) {
        const cardsSnapshot = { ...state.cards }
        const orchsSnapshot = { ...state.orchestrators }
        const auditorsSnapshot = { ...state.auditors }
        const connsSnapshot = [...state.connections]
        exportCardsForProject(
          auditor.projectId, project.name, project.path, project.exportPath,
          cardsSnapshot, childCardIds, orchsSnapshot, new Set(), connsSnapshot,
          auditorsSnapshot,
        ).catch((err) => console.warn('[auditor] Failed to export cards:', err))
      }
    }

    // Remove auditor, all child cards, and their connections
    set((s) => {
      const { [id]: _, ...rest } = s.auditors
      const newCards = { ...s.cards }
      for (const cardId of childCardIds) delete newCards[cardId]
      return {
        auditors: rest,
        cards: newCards,
        connections: s.connections.filter((c) =>
          c.source !== id && c.target !== id &&
          !childCardIds.has(c.source) && !childCardIds.has(c.target)
        ),
      }
    })
  },

  startEstimate: (auditorId) => {
    const auditor = get().auditors[auditorId]
    if (!auditor) return

    set((s) => updateAuditor(s, auditorId, {
      status: 'estimating',
      activityLog: [...auditor.activityLog, logEntry('brain-analyzing', 'Estimating audit cost...')],
    }))

    // Run async estimation
    ;(async () => {
      try {
        const project = get().projects[auditor.projectId]
        if (!project) throw new Error('Project not found')

        // Create brain to analyze project structure — position to the right of the auditor
        const brainPos = auditor.position
          ? { x: auditor.position.x + 460, y: auditor.position.y }
          : undefined
        const brain = await createAuditorBrain(get, auditor.config, auditorId, auditor.projectId, brainPos)
        brainInstances.set(auditorId, brain)

        set((s) => {
          const card = s.cards[brain.cardId]
          return {
            ...updateAuditor(s, auditorId, { brainCardId: brain.cardId }),
            connections: [...s.connections, {
              source: auditorId,
              target: brain.cardId,
              toolUseId: `audit-brain-${auditorId}`,
            }],
            ...(card ? { cards: { ...s.cards, [brain.cardId]: { ...card, spawnCollapsed: true } } } : {}),
          }
        })

        // Brain analyzes the project and partitions it
        const partitionData = await analyzeAndPartition(
          brain,
          project.path,
          auditor.config,
          (desc) => {
            set((s) => updateAuditor(s, auditorId, {
              activityLog: [...(s.auditors[auditorId]?.activityLog || []), logEntry('brain-analyzing', desc)],
            }))
          },
        )

        // Convert partition data to AuditPartition[]
        const partitions: AuditPartition[] = partitionData.map((p, i) => ({
          id: `partition-${i}`,
          directories: p.directories,
          fileCount: p.fileCount,
          lineCount: p.lineCount,
          agentCardId: null,
          status: 'pending' as const,
          findings: [],
          costUsd: 0,
        }))

        const totalLines = partitions.reduce((s, p) => s + p.lineCount, 0)

        // Compute heuristic estimate
        const costEst = estimateAuditCost({
          scanModel: auditor.config.scanModel,
          partitionCount: partitions.length,
          totalLines,
        })

        set((s) => updateAuditor(s, auditorId, {
          partitions,
          costEstimate: {
            heuristicEstimate: costEst.totalCostRange,
            preScanEstimate: null,
            estimateMethod: 'heuristic',
            breakdown: costEst.breakdown,
          },
          activityLog: [
            ...(s.auditors[auditorId]?.activityLog || []),
            logEntry('partition-created', `Created ${partitions.length} partitions (${totalLines.toLocaleString()} lines)`),
          ],
        }))

        // Vault-gated: persist brain conversation before pruning.
        const brainCard = get().cards[brain.cardId]
        if (project.exportPath && brainCard) {
          const markdown = serializeConversation(brainCard.messages, {
            role: 'brain-analysis',
            label: `${auditor.auditType} brain analysis`,
            model: brainCard.model,
            costUsd: brainCard.costUsd,
            tokenUsage: brainCard.tokenUsage,
            startedAt: brainCard.startedAt,
            completedAt: brainCard.completedAt,
            status: 'completed',
            scope: {
              auditType: auditor.auditType,
              partitionCount: partitions.length,
              totalLines,
            },
          })
          void persistConversationToVault(project.exportPath, { id: project.id, name: project.name }, auditor, 'brain-analysis.md', markdown)
        }

        // Always prune brain — its work (partitions) is now captured in auditor state.
        get().pruneCardMessages(brain.cardId, `Brain analysis complete: ${partitions.length} partition(s), ${totalLines.toLocaleString()} lines.`)
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err)
        set((s) => updateAuditor(s, auditorId, {
          status: 'error',
          errorMessage: message,
          activityLog: [...(s.auditors[auditorId]?.activityLog || []), logEntry('error', `Estimation failed: ${message}`)],
        }))
      }
    })()
  },

  skipEstimate: (auditorId) => {
    const auditor = get().auditors[auditorId]
    if (!auditor) return

    set((s) => updateAuditor(s, auditorId, {
      status: 'auditing',
      activityLog: [...auditor.activityLog, logEntry('audit-started', 'Skipped estimate — starting audit...')],
    }))

    // _startScanAgents handles the case where partitions are empty
    // by creating a single fallback partition
    _startScanAgents(get, set, auditorId)
  },

  startAudit: (auditorId) => {
    const auditor = get().auditors[auditorId]
    if (!auditor) return

    set((s) => updateAuditor(s, auditorId, {
      status: 'auditing',
      activityLog: [...auditor.activityLog, logEntry('audit-started', 'Starting audit scan...')],
    }))

    _startScanAgents(get, set, auditorId)
  },

  triageFinding: (auditorId, findingId, triage) => {
    set((s) => {
      const auditor = s.auditors[auditorId]
      if (!auditor) return s
      const updated = auditor.allFindings.map((f) =>
        f.id === findingId
          ? {
              ...f,
              triageStatus: triage,
              remediationCostEstimate: triage === 'selected'
                ? estimateFindingRemediationCost(f.severity, auditor.config.brainModel)
                : null,
            }
          : f,
      )
      return updateAuditor(s, auditorId, { allFindings: updated })
    })
  },

  bulkTriageFindings: (auditorId, findingIds, triage) => {
    const idSet = new Set(findingIds)
    set((s) => {
      const auditor = s.auditors[auditorId]
      if (!auditor) return s
      const updated = auditor.allFindings.map((f) =>
        idSet.has(f.id)
          ? {
              ...f,
              triageStatus: triage,
              remediationCostEstimate: triage === 'selected'
                ? estimateFindingRemediationCost(f.severity, auditor.config.brainModel)
                : null,
            }
          : f,
      )
      return updateAuditor(s, auditorId, { allFindings: updated })
    })
  },

  generatePlan: (auditorId) => {
    const auditor = get().auditors[auditorId]
    if (!auditor) return

    const selectedFindings = auditor.allFindings.filter((f) => f.triageStatus === 'selected')
    if (selectedFindings.length === 0) return

    set((s) => updateAuditor(s, auditorId, {
      status: 'planning',
      activityLog: [...auditor.activityLog, logEntry('plan-generated', `Generating plan for ${selectedFindings.length} findings...`)],
    }))

    ;(async () => {
      try {
        const project = get().projects[auditor.projectId]
        if (!project) throw new Error('Project not found')

        let planMarkdown: string

        // Try to use brain for refined plan, fallback to pure function
        const brain = brainInstances.get(auditorId)
        if (brain) {
          planMarkdown = await generateRemediationPlan(
            brain,
            selectedFindings,
            auditor.auditType,
            project.path,
            (desc) => {
              set((s) => updateAuditor(s, auditorId, {
                activityLog: [...(s.auditors[auditorId]?.activityLog || []), logEntry('brain-analyzing', desc)],
              }))
            },
          )
        } else {
          planMarkdown = buildRemediationPlan(selectedFindings, auditor.auditType, project.path)
        }

        // Estimate remediation cost
        const totalCost = selectedFindings.reduce((acc, f) => {
          const cost = f.remediationCostEstimate || estimateFindingRemediationCost(f.severity, auditor.config.brainModel)
          return sumCostRanges(acc, cost)
        }, { low: 0, high: 0 })

        set((s) => updateAuditor(s, auditorId, {
          status: 'plan-review',
          plan: {
            markdown: planMarkdown,
            selectedFindingIds: selectedFindings.map((f) => f.id),
            estimatedCost: totalCost,
          },
          activityLog: [
            ...(s.auditors[auditorId]?.activityLog || []),
            logEntry('plan-generated', `Plan generated: ${selectedFindings.length} findings → remediation plan`),
          ],
        }))
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err)
        set((s) => updateAuditor(s, auditorId, {
          status: 'findings-review',
          errorMessage: message,
          activityLog: [...(s.auditors[auditorId]?.activityLog || []), logEntry('error', `Plan generation failed: ${message}`)],
        }))
      }
    })()
  },

  rejectPlan: (auditorId) => {
    set((s) => updateAuditor(s, auditorId, {
      status: 'findings-review',
      plan: null,
    }))
  },

  executeWithOrchestrator: (auditorId) => {
    const auditor = get().auditors[auditorId]
    if (!auditor?.plan) return

    // Create orchestrator with the generated plan
    const orchId = get().createOrchestrator(undefined, auditor.projectId)
    // Inherit the auditor's engine type, auto-approve strategy, and make visible immediately
    // (normal planner→orchestrator flow starts invisible and renders brain on planner card,
    // but auditor has no planner — orchestrator must be visible from the start)
    get().updateOrchestratorConfig(orchId, { engineType: auditor.config.engineType, autoApproveStrategy: true })
    set((s) => {
      const orch = s.orchestrators[orchId]
      if (!orch) return s
      return { orchestrators: { ...s.orchestrators, [orchId]: { ...orch, visible: true } } }
    })
    get().receivePlan(orchId, auditor.plan.markdown)
    get().confirmConfiguration(orchId)

    // Create connection from auditor to orchestrator
    set((s) => ({
      connections: [...s.connections, { source: auditorId, target: orchId, toolUseId: `audit-execute-${auditorId}` }],
    }))

    set((s) => updateAuditor(s, auditorId, {
      status: 'executing',
      orchestratorId: orchId,
      activityLog: [
        ...(s.auditors[auditorId]?.activityLog || []),
        logEntry('orchestrator-created', `Orchestrator ${orchId} created with remediation plan`),
      ],
    }))

    // Watch orchestrator completion
    const checkInterval = setInterval(() => {
      const orch = get().orchestrators[orchId]
      if (!orch) { clearInterval(checkInterval); return }
      if (orch.status === 'completed') {
        clearInterval(checkInterval)
        const phases = orch.phases || []
        const done = phases.filter((p) => p.status === 'done' || p.status === 'review-pass').length
        set((s) => updateAuditor(s, auditorId, {
          status: 'completed',
          completedAt: Date.now(),
          activityLog: [
            ...(s.auditors[auditorId]?.activityLog || []),
            logEntry('orchestrator-completed', `Remediation complete — ${done}/${phases.length} phases succeeded`),
          ],
        }))
        destroyBrain(auditorId)
      }
      if (orch.status === 'error') {
        clearInterval(checkInterval)
        const phases = orch.phases || []
        const done = phases.filter((p) => p.status === 'done' || p.status === 'review-pass').length
        const errored = phases.filter((p) => p.status === 'error').length
        set((s) => updateAuditor(s, auditorId, {
          status: 'completed',
          completedAt: Date.now(),
          activityLog: [
            ...(s.auditors[auditorId]?.activityLog || []),
            logEntry('error', `Orchestrator error — ${done} phases done, ${errored} failed`),
          ],
        }))
      }
    }, 2000)
  },

  exportToVault: async (auditorId) => {
    const auditor = get().auditors[auditorId]
    if (!auditor) {
      console.warn('[auditor] exportToVault: auditor not found:', auditorId)
      return
    }

    const project = get().projects[auditor.projectId]
    if (!project) {
      console.warn('[auditor] exportToVault: project not found:', auditor.projectId)
      return
    }

    const meta = AUDIT_TYPE_META[auditor.auditType]
    const date = new Date().toISOString().slice(0, 10)
    const projectName = project.name || 'project'
    const exportedPaths: string[] = []

    try {
      // Build markdown export
      const lines: string[] = [
        '---',
        'type: audit',
        `auditType: ${auditor.auditType}`,
        `project: ${projectName}`,
        `date: ${date}`,
        `findingsCount: ${auditor.allFindings.length}`,
        `status: ${auditor.status}`,
        '---',
        '',
        `# ${meta.label} Audit: ${projectName}`,
        '',
        '## Summary',
      ]

      // Count by severity
      const counts: Record<string, number> = {}
      for (const f of auditor.allFindings) {
        counts[f.severity] = (counts[f.severity] || 0) + 1
      }
      const countStr = Object.entries(counts).map(([s, c]) => `${c} ${s}`).join(', ')
      lines.push(`- ${auditor.allFindings.length} findings (${countStr})`)
      lines.push('')

      // Group findings by severity
      for (const sev of ['critical', 'high', 'medium', 'low', 'info'] as const) {
        const sevFindings = auditor.allFindings.filter((f) => f.severity === sev)
        if (sevFindings.length === 0) continue
        lines.push(`## ${sev.charAt(0).toUpperCase() + sev.slice(1)} Findings`)
        lines.push('')
        for (const f of sevFindings) {
          lines.push(`### ${f.title}`)
          lines.push(`**File:** \`${f.file}${f.line ? `:${f.line}` : ''}\``)
          lines.push(`**Category:** ${f.category}`)
          lines.push(`**Status:** ${f.triageStatus}`)
          lines.push('')
          lines.push(f.description)
          lines.push('')
          if (f.recommendation) {
            lines.push(`**Recommendation:** ${f.recommendation}`)
            lines.push('')
          }
        }
      }

      const content = lines.join('\n')

      // Write to vault export path
      const exportPath = project.exportPath
      if (exportPath) {
        const dirPath = `${exportPath}/audits`
        await window.api.createFolder(dirPath)
        const filePath = `${dirPath}/${projectName}-${auditor.auditType}-${date}.md`
        await window.api.writeFile(filePath, content)
        exportedPaths.push(filePath)
      }

      // Also save as project artifact
      const artifactDir = `${project.path}/.orbiter/audits`
      await window.api.createFolder(artifactDir)
      const artifactPath = `${artifactDir}/${auditorId}.json`
      await window.api.writeFile(artifactPath, JSON.stringify({
        id: auditorId,
        auditType: auditor.auditType,
        findings: auditor.allFindings,
        date,
        status: auditor.status,
      }, null, 2))
      exportedPaths.push(artifactPath)

      const summary = exportPath
        ? `Exported to vault and saved artifact (${exportedPaths.length} files)`
        : `Saved artifact to ${artifactPath} (no vault export path configured)`

      set((s) => updateAuditor(s, auditorId, {
        activityLog: [
          ...(s.auditors[auditorId]?.activityLog || []),
          logEntry('exported', summary),
        ],
      }))
      console.log('[auditor] exportToVault:', summary)
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err)
      set((s) => updateAuditor(s, auditorId, {
        activityLog: [
          ...(s.auditors[auditorId]?.activityLog || []),
          logEntry('error', `Export failed: ${message}`),
        ],
      }))
      console.error('[auditor] exportToVault failed:', err)
    }
  },

  reAudit: (auditorId) => {
    const original = get().auditors[auditorId]
    if (!original) return auditorId

    // Create new auditor with same config, referencing the original
    const newId = get().createAuditor(original.projectId, original.auditType)
    set((s) => updateAuditor(s, newId, {
      previousAuditId: auditorId,
      config: { ...original.config },
    }))

    return newId
  },
})

// ─── Internal: Fan-out Scan Agents ───

function _startScanAgents(
  get: () => OrbiterStore,
  set: (fn: (s: OrbiterStore) => Partial<OrbiterStore>) => void,
  auditorId: string,
): void {
  const auditor = get().auditors[auditorId]
  if (!auditor) return

  const project = get().projects[auditor.projectId]
  if (!project) return

  const meta = AUDIT_TYPE_META[auditor.auditType]

  // Load the skill for this audit type
  ;(async () => {
    try {
      const skill = await window.api.loadSkill(meta.skillName)
      const skillBody = skill?.body || ''

      // If we don't have partitions yet (skipEstimate path), create a single partition
      let partitions = auditor.partitions
      if (partitions.length === 0) {
        partitions = [{
          id: 'partition-0',
          directories: ['.'],
          fileCount: 0,
          lineCount: 0,
          agentCardId: null,
          status: 'pending',
          findings: [],
          costUsd: 0,
        }]
        set((s) => updateAuditor(s, auditorId, { partitions }))
      }

      // Spawn scan agents for each partition
      const SCAN_CARD_HEIGHT = 84 // collapsed ticker height + gap
      for (let pi = 0; pi < partitions.length; pi++) {
        const partition = partitions[pi]
        const prompt = buildScanAgentPrompt(partition, auditor.auditType, skillBody, project.path)

        const scanTools = ['Read', 'Glob', 'Grep']
        const template: AgentTemplate = {
          id: `audit-scan-${auditorId}-${partition.id}`,
          name: `Scan: ${meta.label} (${partition.id})`,
          icon: meta.icon,
          model: auditor.config.scanModel,
          systemPrompt: `You are a ${meta.label.toLowerCase()} auditor. Analyze code for ${meta.description.toLowerCase()}.`,
          tools: scanTools,
          permissionMode: 'default',
          isBuiltIn: false,
          category: 'Audit',
          description: `${meta.label} scan agent for ${partition.directories.join(', ')}`,
          maxTurns: 30,
          extraArgs: ['--tools', scanTools.join(',')],
        }

        // Wire up partition tracking and watchers for a scan card
        const wireUpScanCard = (cardId: string) => {
          set((s) => {
            const a = s.auditors[auditorId]
            if (!a) return s
            const card = s.cards[cardId]
            const updatedPartitions = a.partitions.map((p) =>
              p.id === partition.id ? { ...p, agentCardId: cardId, status: 'running' as const } : p,
            )
            return {
              ...updateAuditor(s, auditorId, {
                partitions: updatedPartitions,
                activityLog: [...a.activityLog, logEntry('scan-agent-spawned', `Scan agent spawned for ${partition.directories.join(', ')}`, partition.id)],
              }),
              connections: [...s.connections, {
                source: auditorId,
                target: cardId,
                toolUseId: `audit-scan-${partition.id}`,
              }],
              ...(card ? { cards: { ...s.cards, [cardId]: { ...card, spawnCollapsed: true } } } : {}),
            }
          })

          // Watch for completion
          watchCard(cardId, () => {
            // Agent completed — extract findings (must happen BEFORE pruning)
            const card = get().cards[cardId]
            const findings = parseScanFindings(card?.messages || [], partition.id)
            const costUsd = card?.costUsd || 0

            set((s) => {
              const a = s.auditors[auditorId]
              if (!a) return s
              const updatedPartitions = a.partitions.map((p) =>
                p.id === partition.id
                  ? { ...p, status: 'complete' as const, findings, costUsd }
                  : p,
              )
              return updateAuditor(s, auditorId, {
                partitions: updatedPartitions,
                activityLog: [
                  ...a.activityLog,
                  logEntry('scan-agent-completed', `Scan complete: ${findings.length} findings`, partition.id),
                ],
              })
            })

            // Vault-gated: persist full conversation to vault before we drop it.
            const proj = get().projects[auditor.projectId]
            if (proj?.exportPath && card) {
              const slug = partition.directories.map((d) => slugifyForConversation(d.replace(/\//g, '-'))).join('--') || 'root'
              const parentBase = `scan-${auditor.auditType}--${slug}`
              const filename = clampFilename(`${parentBase}.md`)
              const scanScope = {
                auditType: auditor.auditType,
                partitionId: partition.id,
                directories: partition.directories,
                findingsCount: findings.length,
              }
              const markdown = serializeConversation(card.messages, {
                role: 'scan',
                label: `${auditor.auditType} scan — ${partition.directories.join(', ')}`,
                model: card.model,
                costUsd: card.costUsd,
                tokenUsage: card.tokenUsage,
                startedAt: card.startedAt,
                completedAt: card.completedAt,
                status: 'completed',
                scope: scanScope,
              })
              void persistConversationToVault(proj.exportPath, { id: proj.id, name: proj.name }, auditor, filename, markdown)
              persistChildConversations(get, proj.exportPath, { id: proj.id, name: proj.name }, auditor, cardId, parentBase, scanScope)
            }

            // Always prune to free memory (findings/cost already captured in auditor state)
            get().pruneCardMessages(cardId, `Scan complete: ${findings.length} finding(s) for ${partition.directories.join(', ')}.`)

            // Check if all partitions are done
            _checkAllPartitionsDone(get, set, auditorId)
          }, () => {
            // Agent errored
            set((s) => {
              const a = s.auditors[auditorId]
              if (!a) return s
              const updatedPartitions = a.partitions.map((p) =>
                p.id === partition.id ? { ...p, status: 'error' as const } : p,
            )
            return updateAuditor(s, auditorId, {
              partitions: updatedPartitions,
              activityLog: [
                ...a.activityLog,
                logEntry('error', `Scan agent error for ${partition.directories.join(', ')}`, partition.id),
              ],
            })
          })

          // Vault-gated persist on error as well — error context is often the most useful to review.
          const erroredCard = get().cards[cardId]
          const proj = get().projects[auditor.projectId]
          if (proj?.exportPath && erroredCard) {
            const slug = partition.directories.map((d) => slugifyForConversation(d.replace(/\//g, '-'))).join('--') || 'root'
            const parentBase = `scan-${auditor.auditType}--${slug}--error`
            const filename = clampFilename(`${parentBase}.md`)
            const errScope = {
              auditType: auditor.auditType,
              partitionId: partition.id,
              directories: partition.directories,
            }
            const markdown = serializeConversation(erroredCard.messages, {
              role: 'scan',
              label: `${auditor.auditType} scan (errored) — ${partition.directories.join(', ')}`,
              model: erroredCard.model,
              costUsd: erroredCard.costUsd,
              tokenUsage: erroredCard.tokenUsage,
              startedAt: erroredCard.startedAt,
              completedAt: erroredCard.completedAt,
              status: 'error',
              scope: errScope,
            })
            void persistConversationToVault(proj.exportPath, { id: proj.id, name: proj.name }, auditor, filename, markdown)
            persistChildConversations(get, proj.exportPath, { id: proj.id, name: proj.name }, auditor, cardId, parentBase, errScope)
          }

          // Always prune on error too — we still don't need the raw buffer in memory.
          get().pruneCardMessages(cardId, `Scan errored for ${partition.directories.join(', ')}.`)

          // Still check — we can aggregate partial results
          _checkAllPartitionsDone(get, set, auditorId)
        })
        }

        // Position scan agents to the right of the auditor, stacking vertically
        const currentAuditor = get().auditors[auditorId]
        const scanPos = currentAuditor?.position
          ? { x: currentAuditor.position.x + 460, y: currentAuditor.position.y + pi * SCAN_CARD_HEIGHT }
          : undefined

        // Write context file for audit trail
        const contextFilename = `scan-${partition.id}.md`
        if (project.path && project.path !== '~') {
          window.api.workflow.writeContext(project.path, auditorId, contextFilename, prompt)
            .catch((err: unknown) => console.warn('[auditor] Failed to write context:', err))
        }

        // Branch on engine type
        if (auditor.config.engineType === 'cli') {
          // CLI path: write context file, spawn with prompt referencing it
          const cliPrompt = project.path && project.path !== '~'
            ? `Read .orbiter/workflows/${auditorId}/${contextFilename} and execute the audit scan described. When done, report your findings.`
            : prompt
          get().spawnCliFromTemplate(template, auditor.projectId, cliPrompt, {
            silent: true,
            position: scanPos,
            onCreated: (cardId) => {
              wireUpScanCard(cardId)
            },
          })
        } else {
          // SDK path: spawn card, wait for ready, send prompt
          const cardId = get().spawnAgentCard(template, auditor.projectId, { silent: true, position: scanPos })
          wireUpScanCard(cardId)

          watchCardReady(cardId, () => {
            get().sendCardMessage(cardId, prompt)
          })
        }
      }
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err)
      set((s) => updateAuditor(s, auditorId, {
        status: 'error',
        errorMessage: message,
        activityLog: [...(s.auditors[auditorId]?.activityLog || []), logEntry('error', `Failed to start scan: ${message}`)],
      }))
    }
  })()
}

function _checkAllPartitionsDone(
  get: () => OrbiterStore,
  set: (fn: (s: OrbiterStore) => Partial<OrbiterStore>) => void,
  auditorId: string,
): void {
  const auditor = get().auditors[auditorId]
  if (!auditor) return

  const allDone = auditor.partitions.every((p) => p.status === 'complete' || p.status === 'error')
  if (!allDone) return

  // Aggregate and deduplicate findings from all partitions
  const rawFindings = auditor.partitions.flatMap((p) => p.findings)
  const deduplicated = deduplicateFindings(rawFindings)

  // Sort by severity (critical first)
  const severityOrder: Record<string, number> = { critical: 4, high: 3, medium: 2, low: 1, info: 0 }
  deduplicated.sort((a, b) => (severityOrder[b.severity] || 0) - (severityOrder[a.severity] || 0))

  set((s) => updateAuditor(s, auditorId, {
    status: 'findings-review',
    allFindings: deduplicated,
    activityLog: [
      ...(s.auditors[auditorId]?.activityLog || []),
      logEntry('findings-aggregated', `Aggregated ${deduplicated.length} findings from ${auditor.partitions.length} partitions (${rawFindings.length} raw)`),
    ],
  }))
}

// ─── Card Registration ───

registerCardType({
  typeId: 'auditorCard',
  component: AuditorCard,
  dragHandle: '.drag-handle__auditor',
  defaultWidth: 420,
  defaultHeight: 500,
  defaultPosition: { x: 100, y: 100 },
  exists: (state: OrbiterStore, id: string) => !!state.auditors[id],
  storeKey: 'auditors',
})
