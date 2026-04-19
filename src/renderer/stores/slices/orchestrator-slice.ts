// ─── Orchestrator Slice ───

import type { StateCreator } from 'zustand'
import type { OrbiterStore, OrchestratorSlice } from '../orbiter-store-types'
import type { AgentTemplate } from '../../../shared/agent-template-types'
import type {
  OrchestratorEntry,
  PhaseDefinition,
  ActivityLogEntry,
  SubPlanDefinition,
  PlanQueueEntry,
  PlanQueueCardEntry,
} from '../../../shared/orchestrator-types'
import { DEFAULT_ORCHESTRATOR_CONFIG } from '../../../shared/orchestrator-types'
import { registerCardType } from '../card-registry'
import { getRightmostEdge, NODE_GAP, incrementCardCounter, getProjectSiblingBottom } from '../lib/position'
import {
  parsePlanToPhases,
  getReadyPhases,
  isWorkflowComplete,
  hasWorkflowError,
  buildDevPrompt,
  buildSubAgentDevPrompt,
  buildRetryMessage,
  buildReviewPrompt,
  buildFanOutReviewPrompt,
  buildReReviewMessage,
  parseReviewVerdict,
  extractReviewFeedback,
  convertStrategyToPhases,
  extractFiles,
} from '../lib/workflow-engine'
import { watchCard, watchCardReady, unwatchCard, watchOrchestrator, unwatchOrchestrator, notifyOrchestratorComplete } from '../lib/orchestrator-watcher'
import { exportCardsForProject, serializeConversation, slugifyForConversation } from '../../lib/markdown-export'
import {
  createBrain,
  buildIngestPlanPrompt,
  ingestPlan,
  generateFixInstructions,
  handleEscalation,
  generateWorkflowSummary,
  buildRecoveryPrompt,
  generateRecoveryStrategy,
  type OrchestratorBrain,
} from '../lib/orchestrator-llm'
import { estimateCost, estimateMonolithCost, estimateRecoveryCost, estimateTime } from '../lib/cost-estimator'
import { logEntry as genericLogEntry } from '../lib/activity-log'
import { sdkEventCleanups } from '../lib/event-processor'
import { OrchestratorCard } from '../../components/Card/OrchestratorCard'
import { PlanQueueCard } from '../../components/Card/PlanQueueCard'

// Active brain instances — keyed by orchestratorId
const brainInstances = new Map<string, OrchestratorBrain>()

/** Get brain for an orchestrator, falling back to parent's brain for child orchestrators. */
function getBrain(get: () => OrbiterStore, orchestratorId: string): OrchestratorBrain | undefined {
  const brain = brainInstances.get(orchestratorId)
  if (brain) return brain
  const orch = get().orchestrators[orchestratorId]
  if (orch?.parentOrchestratorId) {
    return brainInstances.get(orch.parentOrchestratorId)
  }
  return undefined
}

/**
 * Destroy and recreate the brain with a fresh session.
 * Used when the brain's session is poisoned (e.g., contains corrupt image content
 * that causes API 400 errors on every subsequent resume).
 * Returns the new brain, or undefined if orchestrator not found.
 * Caller should update brainCardId in the store if needed.
 */
async function resetBrain(get: () => OrbiterStore, orchestratorId: string): Promise<OrchestratorBrain | undefined> {
  const orch = get().orchestrators[orchestratorId]
  if (!orch) return undefined

  // Destroy the old (poisoned) brain
  destroyBrain(orchestratorId)

  // Create a fresh brain — no initialPrompt since we're mid-workflow
  const brainPos = orch.position ? { x: orch.position.x + 460, y: orch.position.y } : undefined
  const brain = await createBrain(get, orch.config, orchestratorId, orch.projectId ?? undefined, undefined, brainPos)
  brainInstances.set(orchestratorId, brain)

  return brain
}

// Debounced workflow save — one timer per orchestrator
const saveTimers = new Map<string, ReturnType<typeof setTimeout>>()
const SAVE_DEBOUNCE_MS = 2000

registerCardType({
  typeId: 'orchestratorCard',
  component: OrchestratorCard,
  dragHandle: '.drag-handle__orchestrator',
  defaultWidth: 420,
  defaultHeight: 500,
  defaultPosition: { x: 100, y: 100 },
  exists: (state, id) => !!state.orchestrators[id],
  storeKey: 'orchestrators',
})

registerCardType({
  typeId: 'planQueueCard',
  component: PlanQueueCard,
  dragHandle: '.drag-handle__planQueue',
  defaultWidth: 380,
  defaultHeight: 400,
  defaultPosition: { x: 100, y: 100 },
  exists: (state, id) => !!state.planQueueCards[id],
  storeKey: 'planQueueCards',
  groupCategory: 'workspace',
})

// ─── Helpers ───

function extractPlanTitle(planText: string): string {
  const match = planText.match(/^#\s+(.+)$/m)
  return match ? match[1].trim().slice(0, 60) : 'Orchestrator'
}

function logEntry(
  type: ActivityLogEntry['type'],
  message: string,
  phaseId: string | null = null,
  details?: string,
): ActivityLogEntry {
  return genericLogEntry(type, message, phaseId, details) as ActivityLogEntry
}

/** Archive workflow files on completion (best-effort, non-blocking). */
function archiveOnComplete(get: () => OrbiterStore, orchestratorId: string): void {
  const orch = get().orchestrators[orchestratorId]
  if (!orch) return
  const project = orch.projectId ? get().projects[orch.projectId] : null
  if (project?.path) {
    window.api.workflow.archive(project.path, orch.workflowId).catch((err: Error) => {
      console.warn('[orchestrator] Failed to archive workflow on completion:', err.message)
    })
  }
}

function updateOrch(
  state: OrbiterStore,
  orchId: string,
  patch: Partial<OrchestratorEntry>,
): Partial<OrbiterStore> {
  const orch = state.orchestrators[orchId]
  if (!orch) return {}
  return { orchestrators: { ...state.orchestrators, [orchId]: { ...orch, ...patch } } }
}

function updatePhase(
  orch: OrchestratorEntry,
  phaseId: string,
  patch: Partial<PhaseDefinition>,
): PhaseDefinition[] {
  return orch.phases.map((p) => (p.id === phaseId ? { ...p, ...patch } : p))
}

/** Mark orchestrator-owned cards as 'completed' when their phase reaches a terminal state. */
function markCardsCompleted(
  cards: OrbiterStore['cards'],
  ids: (string | null | undefined)[],
): OrbiterStore['cards'] {
  let updated = cards
  for (const id of ids) {
    if (id && updated[id]) updated = { ...updated, [id]: { ...updated[id], status: 'completed' } }
  }
  return updated
}

/** Collect all card IDs owned by a phase (dev + reviewer + sub-agents). */
function getPhaseCardIds(phase: PhaseDefinition): (string | null | undefined)[] {
  return [
    phase.devCardId,
    phase.reviewerCardId,
    ...phase.subAgents.map((sa) => sa.devCardId),
  ]
}

// ─── Vault-gated conversation persistence + pruning ───

type CardRole = 'dev' | 'review' | 'sub-agent' | 'planner' | 'brain'

/** Write a conversation file to the vault. Silent no-op on error — must never block pruning. */
async function persistConversationToVault(
  exportPath: string,
  orchestratorId: string,
  filename: string,
  markdown: string,
): Promise<void> {
  try {
    const dir = `${exportPath}/conversations/${orchestratorId}`
    const res = await window.api.createFolder(dir)
    if (!res.success) {
      console.warn('[orchestrator] conversation vault folder failed:', res.error)
      return
    }
    const write = await window.api.writeFile(`${dir}/${filename}`, markdown)
    if (!write.success) console.warn('[orchestrator] conversation vault write failed:', write.error)
  } catch (err) {
    console.warn('[orchestrator] conversation vault export threw:', err)
  }
}

function clampFilename(name: string, maxLen = 120): string {
  if (name.length <= maxLen) return name
  return name.slice(0, maxLen - 3) + '.md'
}

/** Build the conversation filename for a phase card. */
function phaseConversationFilename(
  phase: PhaseDefinition,
  role: CardRole,
  opts?: { retryCount?: number; subAgentIndex?: number; errored?: boolean },
): string {
  const titleSlug = slugifyForConversation(phase.title, 50) || 'phase'
  let base = `phase-${phase.index}-${role}`
  if (role === 'sub-agent' && opts?.subAgentIndex != null) base = `phase-${phase.index}-subagent-${opts.subAgentIndex}`
  base += `--${titleSlug}`
  if (opts?.retryCount && opts.retryCount > 0) base += `--retry${opts.retryCount}`
  if (opts?.errored) base += `--error`
  return clampFilename(`${base}.md`)
}

/**
 * Persist (vault-gated) + prune a single card. Safe to call when the card may not exist.
 * `exportPath` being undefined skips persistence but still prunes.
 */
function persistAndPruneCard(
  get: () => OrbiterStore,
  cardId: string | null | undefined,
  exportPath: string | undefined,
  orchestratorId: string,
  filename: string,
  meta: {
    role: string
    label: string
    status?: string
    scope?: Record<string, string | number | string[]>
  },
  summaryText: string,
): void {
  if (!cardId) return
  const card = get().cards[cardId]
  if (!card) return
  if (exportPath) {
    const markdown = serializeConversation(card.messages, {
      role: meta.role,
      label: meta.label,
      model: card.model,
      costUsd: card.costUsd,
      tokenUsage: card.tokenUsage,
      startedAt: card.startedAt,
      completedAt: card.completedAt,
      status: meta.status,
      scope: meta.scope,
    })
    void persistConversationToVault(exportPath, orchestratorId, filename, markdown)
    const parentBase = filename.replace(/\.md$/, '')
    persistChildConversations(get, exportPath, orchestratorId, cardId, parentBase, meta.scope)
  }
  get().pruneCardMessages(cardId, summaryText)
}

/**
 * Persist conversations for all descendant sub-agent cards (Task/Agent-tool spawned children).
 * Walks childCardIds recursively. Each child gets `{parentBase}--child{N}-{labelSlug}.md`.
 */
function persistChildConversations(
  get: () => OrbiterStore,
  exportPath: string,
  orchestratorId: string,
  parentCardId: string,
  parentFilenameBase: string,
  scopeBase?: Record<string, string | number | string[]>,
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
      scope: { ...(scopeBase || {}), parentCardId, subAgentIndex: idx + 1, parentToolUseId: child.parentToolUseId || '' },
    })
    void persistConversationToVault(exportPath, orchestratorId, filename, markdown)
    persistChildConversations(get, exportPath, orchestratorId, childId, filenameBase, scopeBase)
  })
}

/** Persist + prune all cards belonging to a phase (dev, reviewer, sub-agents). */
function persistAndPrunePhaseCards(
  get: () => OrbiterStore,
  orch: OrchestratorEntry,
  phase: PhaseDefinition,
  status: 'completed' | 'error' | 'skipped',
): void {
  const project = orch.projectId ? get().projects[orch.projectId] : null
  const exportPath = project?.exportPath
  const orchestratorId = orch.id
  const scopeBase = {
    orchestratorId,
    phaseIndex: phase.index,
    phaseTitle: phase.title,
    files: phase.files,
  }

  // Dev card (non-fan-out)
  if (phase.devCardId) {
    persistAndPruneCard(
      get,
      phase.devCardId,
      exportPath,
      orchestratorId,
      phaseConversationFilename(phase, 'dev', { retryCount: phase.retryCount, errored: status === 'error' }),
      {
        role: 'phase-dev',
        label: `Phase ${phase.index} dev — ${phase.title}`,
        status,
        scope: scopeBase,
      },
      `Phase ${phase.index} dev (${status}) — ${phase.title}.`,
    )
  }

  // Reviewer card
  if (phase.reviewerCardId) {
    persistAndPruneCard(
      get,
      phase.reviewerCardId,
      exportPath,
      orchestratorId,
      phaseConversationFilename(phase, 'review', { retryCount: phase.retryCount, errored: status === 'error' }),
      {
        role: 'phase-review',
        label: `Phase ${phase.index} review — ${phase.title}`,
        status,
        scope: scopeBase,
      },
      `Phase ${phase.index} review (${status}) — ${phase.title}.`,
    )
  }

  // Sub-agents
  for (let i = 0; i < phase.subAgents.length; i++) {
    const sa = phase.subAgents[i]
    if (!sa.devCardId) continue
    persistAndPruneCard(
      get,
      sa.devCardId,
      exportPath,
      orchestratorId,
      phaseConversationFilename(phase, 'sub-agent', { subAgentIndex: i + 1, errored: status === 'error' }),
      {
        role: 'sub-agent',
        label: `Phase ${phase.index} sub-agent ${i + 1} — ${phase.title}`,
        status,
        scope: { ...scopeBase, subAgentIndex: i + 1, subAgentFiles: sa.files || [] },
      },
      `Phase ${phase.index} sub-agent ${i + 1} (${status}) — ${phase.title}.`,
    )
  }
}

/** Persist + prune the orchestrator-level planner and brain cards (at workflow completion/error). */
function persistAndPruneOrchestratorCards(
  get: () => OrbiterStore,
  orch: OrchestratorEntry,
  status: 'completed' | 'error',
): void {
  const project = orch.projectId ? get().projects[orch.projectId] : null
  const exportPath = project?.exportPath
  const orchestratorId = orch.id

  if (orch.plannerCardId) {
    persistAndPruneCard(
      get,
      orch.plannerCardId,
      exportPath,
      orchestratorId,
      'planner.md',
      {
        role: 'planner',
        label: `Planner — ${orch.label}`,
        status,
        scope: { orchestratorId, workflowId: orch.workflowId, phaseCount: orch.phases.length },
      },
      `Planner ${status}: ${orch.phases.length} phase(s).`,
    )
  }
  if (orch.brainCardId) {
    persistAndPruneCard(
      get,
      orch.brainCardId,
      exportPath,
      orchestratorId,
      'brain-planning.md',
      {
        role: 'brain-planning',
        label: `Brain — ${orch.label}`,
        status,
        scope: { orchestratorId, workflowId: orch.workflowId, phaseCount: orch.phases.length },
      },
      `Brain ${status} for workflow ${orch.workflowId}.`,
    )
  }
}

/** Escalate model tier on crash: haiku → sonnet → opus. Returns same model if already at top. */
function escalateModel(currentModel: string): string {
  if (currentModel.includes('haiku')) return 'claude-sonnet-4-6'
  if (currentModel.includes('sonnet')) return 'claude-opus-4-6'
  return currentModel // already opus or unknown — keep as-is
}

const COLLAPSED_ROW_HEIGHT = 84 // ~72px ticker (3-row grid + controls) + 12px gap
const DEFAULT_COLLAPSED_HEIGHT = 72

function getSpawnPosition(
  orch: OrchestratorEntry,
  phaseIndex: number,
  isReviewer: boolean,
  cards?: Record<string, { position?: { x: number; y: number }; size?: { width: number; height: number } }>,
): { x: number; y: number } {
  const baseX = (orch.position?.x ?? 100) + 460
  const reviewerOffset = isReviewer ? 420 : 0
  const orchY = orch.position?.y ?? 100

  // If we have cards state, compute Y from actual positions of existing phase cards
  if (cards) {
    const existingCards: Array<{ y: number; h: number }> = []
    for (const phase of orch.phases) {
      const targetId = isReviewer ? phase.reviewerCardId : phase.devCardId
      if (targetId && cards[targetId]?.position) {
        const c = cards[targetId]
        existingCards.push({ y: c.position!.y, h: c.size?.height ?? DEFAULT_COLLAPSED_HEIGHT })
      }
      // Also collect sub-agent cards for the same column
      if (!isReviewer) {
        for (const sa of phase.subAgents || []) {
          if (sa.devCardId && cards[sa.devCardId]?.position) {
            const c = cards[sa.devCardId]
            existingCards.push({ y: c.position!.y, h: c.size?.height ?? DEFAULT_COLLAPSED_HEIGHT })
          }
        }
      }
    }
    if (existingCards.length > 0) {
      let maxBottom = -Infinity
      for (const ec of existingCards) {
        const bottom = ec.y + ec.h
        if (bottom > maxBottom) maxBottom = bottom
      }
      return { x: baseX + reviewerOffset, y: maxBottom + 12 }
    }
  }

  // Fallback: start at orchestrator's Y (no existing cards to stack below)
  return { x: baseX + reviewerOffset, y: orchY }
}

// ─── Slice ───

// ─── Active orchestrator check ───

const RUNNING_STATUSES = new Set(['analyzing', 'strategy-review', 'running', 'recovery-analyzing', 'recovery-review'])

function projectHasRunningOrchestrator(state: OrbiterStore, projectId: string, excludeOrchId?: string): boolean {
  return Object.values(state.orchestrators).some(
    (o) => o.projectId === projectId && o.id !== excludeOrchId && RUNNING_STATUSES.has(o.status)
  )
}

let queueEntryCounter = 0

export const createOrchestratorSlice: StateCreator<OrbiterStore, [], [], OrchestratorSlice> = (set, get) => ({
  orchestrators: {},
  planQueues: {},
  planQueueCards: {},

  createOrchestrator: (plannerCardId, projectId) => {
    const id = `orchestrator-${incrementCardCounter()}`
    const state = get()

    const resolvedProjectId = projectId
      || (plannerCardId ? state.cards[plannerCardId]?.parentCardId : null)
      || null
    const project = resolvedProjectId ? state.projects[resolvedProjectId] : null
    const plannerCard = plannerCardId ? state.cards[plannerCardId] : null

    let position: { x: number; y: number }
    if (plannerCardId) {
      position = plannerCard?.position
        ? { x: plannerCard.position.x + 460, y: plannerCard.position.y }
        : { x: 200, y: 100 }
    } else if (resolvedProjectId && project?.position) {
      // Stack below existing siblings connected to this project
      const maxBottom = getProjectSiblingBottom(state, resolvedProjectId)
      if (maxBottom > 0) {
        position = { x: project.position.x + 440, y: maxBottom + NODE_GAP }
      } else {
        position = { x: project.position.x + 440, y: project.position.y }
      }
    } else {
      const edge = getRightmostEdge(state)
      position = edge ? { x: edge.x + NODE_GAP, y: edge.y } : { x: 100, y: 100 }
    }
    const inheritedEngineType = plannerCard?.engineType === 'cli' ? 'cli' as const : 'sdk' as const

    const entry: OrchestratorEntry = {
      id,
      label: 'Orchestrator',
      plannerCardId: plannerCardId ?? null,
      projectId: resolvedProjectId,
      status: 'configuring',
      phases: [],
      rawPlan: '',
      activityLog: [],
      config: {
        ...DEFAULT_ORCHESTRATOR_CONFIG,
        devModel: project?.model || DEFAULT_ORCHESTRATOR_CONFIG.devModel,
        engineType: inheritedEngineType,
      },
      position,
      createdAt: Date.now(),
      workflowId: id,
      brainCardId: null,
      strategy: null,
      brainCostUsd: 0,
      visible: false,
      subPlans: [],
      parentOrchestratorId: null,
      recoveryStrategy: null,
      hiddenChildIds: [],
    }

    // Orchestrator starts invisible — brain activity renders on the planner card.
    // Connection and visibility are created in approveStrategy when user approves.
    set((s) => ({
      orchestrators: { ...s.orchestrators, [id]: entry },
      // Link planner card to orchestrator for brain mode rendering
      ...(plannerCardId && s.cards[plannerCardId]
        ? { cards: { ...s.cards, [plannerCardId]: { ...s.cards[plannerCardId], orchestratorId: id } } }
        : {}),
    }))

    return id
  },

  updateOrchestratorConfig: (orchestratorId, patch) => {
    const orch = get().orchestrators[orchestratorId]
    if (!orch) return
    set((s) => updateOrch(s, orchestratorId, {
      config: { ...orch.config, ...patch },
    }))
  },

  dismissOrchestrator: (id) => {
    const orch = get().orchestrators[id]
    if (!orch) return

    // Collect direct child card IDs from phases (dev, reviewer, sub-agents, brain)
    const directChildIds = new Set<string>()
    for (const phase of orch.phases) {
      if (phase.devCardId) { directChildIds.add(phase.devCardId); unwatchCard(phase.devCardId) }
      if (phase.reviewerCardId) { directChildIds.add(phase.reviewerCardId); unwatchCard(phase.reviewerCardId) }
      for (const sa of phase.subAgents || []) {
        if (sa.devCardId) { directChildIds.add(sa.devCardId); unwatchCard(sa.devCardId) }
      }
    }
    if (orch.brainCardId) directChildIds.add(orch.brainCardId)

    // Seed with cards reachable via outgoing connections from the orchestrator itself.
    // After session restore, phase devCardId/reviewerCardId are null but connections survive,
    // so this ensures orphaned agent cards are still collected for cleanup.
    const cards = get().cards
    const connections = get().connections
    for (const conn of connections) {
      if (conn.source === id && cards[conn.target]) {
        directChildIds.add(conn.target)
      }
    }

    // Walk card.childCardIds and connections to collect the full descendant tree
    const allCardIds = new Set<string>(directChildIds)
    const queue = [...directChildIds]
    while (queue.length > 0) {
      const cid = queue.pop()!
      const card = cards[cid]
      if (card) {
        for (const childId of card.childCardIds) {
          if (!allCardIds.has(childId)) { allCardIds.add(childId); queue.push(childId) }
        }
      }
      // Also follow outgoing connections from this card
      for (const conn of connections) {
        if (conn.source === cid && !allCardIds.has(conn.target) && cards[conn.target]) {
          allCardIds.add(conn.target)
          queue.push(conn.target)
        }
      }
    }

    // Clean up child orchestrators (monolith mode) — wrapped in try/catch
    // so failures don't prevent this orchestrator from being removed
    for (const sp of orch.subPlans || []) {
      if (sp.childOrchestratorId) {
        try {
          unwatchOrchestrator(sp.childOrchestratorId)
          get().dismissOrchestrator(sp.childOrchestratorId)
        } catch (err) {
          console.error('[Orchestrator] Failed to dismiss child orchestrator:', sp.childOrchestratorId, err)
        }
      }
    }

    // Destroy brain if active and cancel pending save
    destroyBrain(id)
    cancelWorkflowSave(id)

    // Stop processes for all descendant cards
    for (const cardId of allCardIds) {
      const card = get().cards[cardId]
      if (!card) continue
      if (card.engineType === 'sdk' && card.engineId) {
        window.api.sdkDestroy(card.engineId).catch(() => {})
      } else if (card.processId && (card.status === 'running' || card.status === 'idle')) {
        window.api.stopClaude(card.processId)
      }
    }

    // Archive workflow files (keep plan, failure log, workflow.json; delete intermediates)
    const archiveProject = orch.projectId ? get().projects[orch.projectId] : null
    if (archiveProject?.path && orch.status !== 'error' && orch.status !== 'paused') {
      window.api.workflow.archive(archiveProject.path, orch.workflowId).catch((err: Error) => {
        console.warn('[orchestrator] Failed to archive workflow:', err.message)
      })
    }

    // Remove orchestrator, all descendant cards, and their connections
    // Use fresh state via set(fn) to avoid overwriting changes from recursive child dismissals
    set((s) => {
      const { [id]: _, ...remainingOrchestrators } = s.orchestrators
      const newCards = { ...s.cards }
      for (const cardId of allCardIds) delete newCards[cardId]
      // Clear orchestratorId on planner card so "Implement with Orchestrator" button reappears
      if (orch.plannerCardId && newCards[orch.plannerCardId]) {
        newCards[orch.plannerCardId] = { ...newCards[orch.plannerCardId], orchestratorId: null }
      }

      // Clean up plan queue entry referencing this orchestrator
      const updatedQueues = { ...s.planQueues }
      if (orch.projectId && updatedQueues[orch.projectId]) {
        updatedQueues[orch.projectId] = updatedQueues[orch.projectId]
          .filter((e) => e.orchestratorId !== id)
          .map((e, i) => ({ ...e, position: i }))
      }

      return {
        orchestrators: remainingOrchestrators,
        cards: newCards,
        planQueues: updatedQueues,
        connections: s.connections.filter((c) =>
          c.source !== id && c.target !== id &&
          !allCardIds.has(c.source) && !allCardIds.has(c.target)
        ),
        ...(s.selectedCardId === id || allCardIds.has(s.selectedCardId ?? '') ? { selectedCardId: null } : {}),
      }
    })
  },

  receivePlan: (orchestratorId, planText) => {
    const orch = get().orchestrators[orchestratorId]
    if (!orch) return

    // Buffer the plan without starting analysis — user configures first
    set((s) => updateOrch(s, orchestratorId, {
      rawPlan: planText,
      label: extractPlanTitle(planText),
      activityLog: [
        ...orch.activityLog,
        logEntry('plan-received', `Plan received`),
      ],
    }))
  },

  confirmConfiguration: (orchestratorId) => {
    const orch = get().orchestrators[orchestratorId]
    if (!orch || !orch.rawPlan) return

    // Queue check: if project has another running orchestrator, queue instead of starting.
    // Skip if this orchestrator is already in the queue as 'active' (being started via startQueuedPlan).
    if (orch.projectId && orch.status === 'configuring' && projectHasRunningOrchestrator(get(), orch.projectId, orchestratorId)) {
      const existingEntry = (get().planQueues[orch.projectId] || []).find(
        (e) => e.orchestratorId === orchestratorId && e.status === 'active'
      )
      if (!existingEntry) {
        const fileManifest = extractFiles(orch.rawPlan)
        get().enqueuePlan(orch.projectId, orchestratorId, orch.plannerCardId || '', fileManifest)
        return
      }
    }

    // Clean up old brain card if retrying after error
    if (orch.brainCardId) {
      const oldBrainCard = get().cards[orch.brainCardId]
      if (oldBrainCard) get().dismissCard(orch.brainCardId)
    }
    destroyBrain(orchestratorId)

    // Transition to analyzing and start brain
    set((s) => updateOrch(s, orchestratorId, {
      status: 'analyzing',
      brainCardId: null,
      activityLog: [
        ...orch.activityLog,
        logEntry('brain-analyzing', 'Brain analyzing plan...'),
      ],
    }))

    const project = orch.projectId ? get().projects[orch.projectId] : null
    const projectPath = project?.path || '~'

    // Write plan + skill to disk, build the initial prompt, THEN create brain
    // For CLI: the prompt is passed as initialPrompt so the brain starts working on first turn
    // For SDK: the prompt is sent via invoke() after engine ready
    const setupPromise = (async () => {
      if (projectPath !== '~') {
        await window.api.workflow.writeContext(projectPath, orch.id, 'plan.md', orch.rawPlan)
      }
      return buildIngestPlanPrompt(orch.id, projectPath, orch.config.monolithMode)
    })()

    setupPromise.then(async (initialPrompt) => {
      const currentOrch = get().orchestrators[orchestratorId]
      const brainPos = currentOrch?.position ? { x: currentOrch.position.x + 460, y: currentOrch.position.y } : undefined
      const brain = await createBrain(get, orch.config, orchestratorId, orch.projectId ?? undefined, initialPrompt, brainPos)
      brainInstances.set(orchestratorId, brain)

      // Store brainCardId (card is hidden from canvas but still exists for engine communication)
      set((s) => updateOrch(s, orchestratorId, { brainCardId: brain.cardId }))

      const onActivity = (text: string) => {
        const o = get().orchestrators[orchestratorId]
        if (o) {
          set((s) => updateOrch(s, orchestratorId, {
            activityLog: [...o.activityLog, logEntry('brain-analyzing', text)],
          }))
        }
      }

      return ingestPlan(brain, initialPrompt, onActivity, get)
    })
      .then((strategy) => {
        if (!strategy) return // brain creation returned early (orchestrator dismissed)
        const freshOrch = get().orchestrators[orchestratorId]
        if (!freshOrch || freshOrch.status !== 'analyzing') return

        // Compute cost and time estimates (use monolith estimator if sub-plans present)
        const isMonolith = freshOrch.config.monolithMode && strategy.subPlans && strategy.subPlans.length > 0
        const costEst = isMonolith ? estimateMonolithCost(strategy) : estimateCost(strategy)
        const timeEst = estimateTime(strategy)
        strategy.costEstimate = costEst
        strategy.timeEstimate = timeEst

        set((s) => updateOrch(s, orchestratorId, {
          strategy,
          status: freshOrch.config.autoApproveStrategy ? 'running' : 'strategy-review',
          activityLog: [
            ...freshOrch.activityLog,
            logEntry('brain-strategy', `Strategy: ${strategy.phases.length} phases, ${strategy.parallelGroups.length} parallel groups, ~$${costEst.totalCostRange.low.toFixed(2)} - $${costEst.totalCostRange.high.toFixed(2)}`),
          ],
        }))

        scheduleWorkflowSave(get, orchestratorId)

        // Auto-approve if configured
        if (freshOrch.config.autoApproveStrategy) {
          get().approveStrategy(orchestratorId)
        }
      })
      .catch((err: Error) => {
        console.warn('[Orchestrator] Brain failed:', err.message)

        const freshOrch = get().orchestrators[orchestratorId]
        if (!freshOrch) return

        // Don't destroy brain card — keep it so user can read the full analysis.
        // Brain will be cleaned up on Retry (confirmConfiguration) or Dismiss (dismissOrchestrator).
        brainInstances.delete(orchestratorId)
        cancelWorkflowSave(orchestratorId)

        // Transition to error state instead of silently removing — user can see what went wrong
        set((s) => updateOrch(s, orchestratorId, {
          status: 'error',
          activityLog: [
            ...freshOrch.activityLog,
            logEntry('brain-error', `Brain failed: ${err.message}`),
          ],
        }))
      })
  },

  startWorkflow: (orchestratorId) => {
    const state = get()
    const orch = state.orchestrators[orchestratorId]
    if (!orch || orch.status !== 'idle') return

    set((s) => updateOrch(s, orchestratorId, { status: 'running' }))
    scheduleWorkflowSave(get, orchestratorId)
    get()._advanceWorkflow(orchestratorId)
  },

  pauseWorkflow: (orchestratorId) => {
    set((s) => updateOrch(s, orchestratorId, { status: 'paused' }))
    scheduleWorkflowSave(get, orchestratorId)
  },

  resumeWorkflow: (orchestratorId) => {
    const state = get()
    const orch = state.orchestrators[orchestratorId]
    if (!orch || orch.status !== 'paused') return

    set((s) => updateOrch(s, orchestratorId, { status: 'running' }))
    scheduleWorkflowSave(get, orchestratorId)
    get()._advanceWorkflow(orchestratorId)
  },

  quickRetry: (orchestratorId) => {
    const state = get()
    const orch = state.orchestrators[orchestratorId]
    if (!orch || orch.status !== 'error') return

    // Reset errored phases to pending with fresh retry count and escalated model
    // Null devCardId/reviewerCardId so new cards are spawned (old cards stay on canvas as history)
    const resetPhases = orch.phases.map((p) => {
      if (p.status !== 'error') return p
      const escalated = escalateModel(p.agentModel || orch.config.devModel)
      const modelChanged = escalated !== (p.agentModel || orch.config.devModel)
      return { ...p, status: 'pending' as const, retryCount: 0, devCardId: null, reviewerCardId: null, ...(modelChanged ? { agentModel: escalated } : {}) }
    })

    // Also reset errored sub-plans for monolith mode
    const resetSubPlans = orch.subPlans.map((sp) =>
      sp.status === 'error'
        ? { ...sp, status: 'pending' as const, childOrchestratorId: null }
        : sp
    )

    set((s) => updateOrch(s, orchestratorId, {
      status: 'running',
      phases: resetPhases,
      subPlans: resetSubPlans,
      activityLog: [...orch.activityLog, logEntry('retry-from-error', 'Quick retry \u2014 errored phases reset to pending')],
    }))
    scheduleWorkflowSave(get, orchestratorId)

    // Resume execution based on mode
    if (orch.subPlans.length > 0) {
      get()._advanceMonolithWorkflow(orchestratorId)
    } else {
      get()._advanceWorkflow(orchestratorId)
    }
  },

  retryWithRecovery: (orchestratorId) => {
    const state = get()
    const orch = state.orchestrators[orchestratorId]
    if (!orch || orch.status !== 'error') return

    const projectId = orch.projectId
    const project = projectId ? state.projects[projectId] : null
    const projectPath = project?.path
    if (!projectPath) {
      // No project path — fall back to quick retry
      get().quickRetry(orchestratorId)
      return
    }

    // Set recovery-analyzing status
    set((s) => updateOrch(s, orchestratorId, {
      status: 'recovery-analyzing',
      activityLog: [...orch.activityLog, logEntry('recovery-analyzing', 'Brain re-analyzing workflow for recovery...')],
    }))

    // Always create a fresh brain for recovery (avoids context bloat from original workflow)
    ;(async () => {
      try {
        // Destroy old brain if exists
        destroyBrain(orchestratorId)

        const recoveryBrainPos = orch.position ? { x: orch.position.x + 460, y: orch.position.y } : undefined
        const brain = await createBrain(get, orch.config, orchestratorId, projectId ?? undefined, undefined, recoveryBrainPos)
        brainInstances.set(orchestratorId, brain)

        // Position brain card next to orchestrator
        const orchState = get().orchestrators[orchestratorId]
        if (!orchState) return // Orchestrator dismissed during brain creation

        set((s) => {
          const updates: Record<string, unknown> = { brainCardId: brain.cardId }
          const orchPos = orchState.position
          if (orchPos && s.cards[brain.cardId]) {
            return {
              ...updateOrch(s, orchestratorId, updates as Partial<OrchestratorEntry>),
              cards: { ...s.cards, [brain.cardId]: { ...s.cards[brain.cardId], position: { x: orchPos.x + 400, y: orchPos.y } } },
              connections: [...s.connections, { source: orchestratorId, target: brain.cardId, toolUseId: `orch-brain-recovery-${orchestratorId}` }],
            }
          }
          return updateOrch(s, orchestratorId, updates as Partial<OrchestratorEntry>)
        })

        const prompt = await buildRecoveryPrompt(orchState, projectPath)
        const onActivity = (text: string) => {
          set((s) => updateOrch(s, orchestratorId, {
            activityLog: [...(s.orchestrators[orchestratorId]?.activityLog || []), logEntry('brain-analyzing', text)],
          }))
        }

        const recovery = await generateRecoveryStrategy(brain, prompt, onActivity, get)

        // Calculate cost spent so far from completed phases
        const latestOrch = get().orchestrators[orchestratorId]
        const costSpentSoFar = (latestOrch?.phases || [])
          .filter((p) => p.status === 'done' || p.status === 'skipped')
          .reduce((sum, p) => sum + p.devCostUsd + p.reviewCostUsd, 0)
          + (latestOrch?.brainCostUsd || 0)

        // Estimate recovery costs
        const costEstimate = estimateRecoveryCost(recovery.recoveryPhases, recovery.agentManifest)
        const timeEstimate = estimateTime({ phases: recovery.recoveryPhases, parallelGroups: recovery.parallelGroups, agentManifest: recovery.agentManifest, costEstimate, timeEstimate: { estimatedMinutes: 0, parallelGroupEstimates: [] }, brainReasoning: '' })

        recovery.costEstimate = costEstimate
        recovery.timeEstimate = timeEstimate
        recovery.costSpentSoFar = costSpentSoFar

        set((s) => updateOrch(s, orchestratorId, {
          status: 'recovery-review',
          recoveryStrategy: recovery,
          activityLog: [...(s.orchestrators[orchestratorId]?.activityLog || []), logEntry('recovery-strategy', 'Recovery strategy ready for review')],
        }))
        scheduleWorkflowSave(get, orchestratorId)
      } catch (err) {
        console.error('[orchestrator] Recovery analysis failed:', err)
        const errMsg = err instanceof Error ? err.message : String(err)
        // Reset brain in case session is poisoned (e.g., corrupt image in history)
        const freshBrain = await resetBrain(get, orchestratorId).catch(() => undefined)
        set((s) => updateOrch(s, orchestratorId, {
          status: 'error',
          ...(freshBrain ? { brainCardId: freshBrain.cardId } : {}),
          activityLog: [...(s.orchestrators[orchestratorId]?.activityLog || []),
            logEntry('error', `Recovery analysis failed: ${errMsg}`)],
        }))
      }
    })()
  },

  approveRecoveryStrategy: (orchestratorId) => {
    const orch = get().orchestrators[orchestratorId]
    if (!orch || !orch.recoveryStrategy) return

    const recovery = orch.recoveryStrategy
    const recoveryPhases = convertStrategyToPhases(
      { phases: recovery.recoveryPhases, parallelGroups: recovery.parallelGroups, agentManifest: recovery.agentManifest, costEstimate: recovery.costEstimate, timeEstimate: recovery.timeEstimate, brainReasoning: recovery.brainReasoning },
      orch.config.maxRetries,
    )

    // Merge: keep completed phases, replace errored/pending with recovery phases
    const completedPhases = orch.phases.filter((p) => p.status === 'done' || p.status === 'skipped')
    const allPhases = [...completedPhases, ...recoveryPhases]

    set((s) => updateOrch(s, orchestratorId, {
      status: 'running',
      phases: allPhases,
      recoveryStrategy: null,
      activityLog: [...orch.activityLog, logEntry('strategy-approved', `Recovery strategy approved \u2014 ${recoveryPhases.length} recovery phases`)],
    }))
    scheduleWorkflowSave(get, orchestratorId)
    get()._advanceWorkflow(orchestratorId)
  },

  rejectRecoveryStrategy: (orchestratorId) => {
    const orch = get().orchestrators[orchestratorId]
    if (!orch) return

    set((s) => updateOrch(s, orchestratorId, {
      status: 'error',
      recoveryStrategy: null,
      activityLog: [...orch.activityLog, logEntry('brain-decision', 'Recovery strategy rejected')],
    }))
    scheduleWorkflowSave(get, orchestratorId)
  },

  approveStrategy: (orchestratorId) => {
    const orch = get().orchestrators[orchestratorId]
    if (!orch || !orch.strategy) return

    const isMonolith = orch.config.monolithMode && orch.strategy.subPlans && orch.strategy.subPlans.length > 0
    const phases = convertStrategyToPhases(orch.strategy, orch.config.maxRetries)

    // For monolith mode, convert sub-plans to SubPlanDefinition[]
    const subPlans: SubPlanDefinition[] = isMonolith
      ? orch.strategy.subPlans!.map((sp) => ({
          id: sp.id,
          title: sp.title,
          description: sp.description,
          dependsOn: sp.dependsOn,
          childOrchestratorId: null,
          status: 'pending' as const,
          phases: sp.phases,
        }))
      : []

    const logMsg = isMonolith
      ? `Strategy approved — ${subPlans.length} sub-plans (monolith mode)`
      : `Strategy approved — ${phases.length} phases, starting execution`

    set((s) => {
      const orchUpdate = updateOrch(s, orchestratorId, {
        status: 'running',
        visible: true,
        phases: isMonolith ? [] : phases, // Monolith: phases live inside child orchestrators
        subPlans,
        activityLog: [
          ...orch.activityLog,
          logEntry('strategy-approved', logMsg),
        ],
      })

      // Create planner→orchestrator connection now that orchestrator is visible
      const newConnections = orch.plannerCardId
        ? [...s.connections, { source: orch.plannerCardId, target: orchestratorId, toolUseId: `orch-link-${orchestratorId}` }]
        : s.connections

      // Auto-collapse the planner card
      const plannerUpdate = orch.plannerCardId && s.cards[orch.plannerCardId]
        ? { cards: { ...s.cards, [orch.plannerCardId]: { ...s.cards[orch.plannerCardId], spawnCollapsed: true } } }
        : {}

      return {
        ...orchUpdate,
        ...plannerUpdate,
        connections: newConnections,
        zoomToNodeId: orchestratorId,
      }
    })
    scheduleWorkflowSave(get, orchestratorId)

    if (isMonolith) {
      get()._advanceMonolithWorkflow(orchestratorId)
    } else {
      get()._advanceWorkflow(orchestratorId)
    }
  },

  rejectStrategy: (orchestratorId) => {
    const orch = get().orchestrators[orchestratorId]
    if (!orch) return

    // Clean up brain and cancel saves
    destroyBrain(orchestratorId)
    cancelWorkflowSave(orchestratorId)

    // Remove invisible orchestrator and clear planner link
    const { [orchestratorId]: _, ...remaining } = get().orchestrators
    set((s) => ({
      orchestrators: remaining,
      connections: s.connections.filter((c) => c.source !== orchestratorId && c.target !== orchestratorId),
      ...(orch.plannerCardId && s.cards[orch.plannerCardId]
        ? { cards: { ...s.cards, [orch.plannerCardId]: { ...s.cards[orch.plannerCardId], orchestratorId: null } } }
        : {}),
    }))
  },

  _advanceWorkflow: (orchestratorId) => {
    const state = get()
    const orch = state.orchestrators[orchestratorId]
    if (!orch || orch.status !== 'running') return

    // Safety net: if strategy produced 0 phases, mark as error instead of hanging
    if (orch.phases.length === 0) {
      set((s) => updateOrch(s, orchestratorId, {
        status: 'error',
        activityLog: [...orch.activityLog, logEntry('error', 'Workflow has no phases to execute')],
      }))
      scheduleWorkflowSave(get, orchestratorId)
      return
    }

    if (isWorkflowComplete(orch.phases)) {
      // Generate summary via brain before marking complete
      const brain = getBrain(get, orchestratorId)
      if (brain) {
        generateWorkflowSummary(brain, orch.phases, (text) => {
          const o = get().orchestrators[orchestratorId]
          if (o) set((s) => updateOrch(s, orchestratorId, {
            activityLog: [...o.activityLog, logEntry('brain-summary', text)],
          }))
        }).then((summary) => {
          const freshOrch = get().orchestrators[orchestratorId]
          if (!freshOrch) return
          set((s) => ({
            ...updateOrch(s, orchestratorId, {
              status: 'completed',
              activityLog: [
                ...freshOrch.activityLog,
                logEntry('brain-summary', summary),
                logEntry('workflow-completed', 'All phases completed successfully'),
              ],
            }),
            cards: markCardsCompleted(s.cards, [freshOrch.plannerCardId, freshOrch.brainCardId]),
          }))
          persistAndPruneOrchestratorCards(get, freshOrch, 'completed')
          destroyBrain(orchestratorId)
          scheduleWorkflowSave(get, orchestratorId)
          notifyOrchestratorComplete(orchestratorId)
          archiveOnComplete(get, orchestratorId)
          if (freshOrch.config.autoCleanup) get().hideAgentCards(orchestratorId)
          if (freshOrch.projectId && !freshOrch.parentOrchestratorId) get().advanceQueue(freshOrch.projectId)
        }).catch(() => {
          // Brain summary failed — complete without it
          const freshOrch = get().orchestrators[orchestratorId]
          if (!freshOrch) return
          set((s) => ({
            ...updateOrch(s, orchestratorId, {
              status: 'completed',
              activityLog: [...freshOrch.activityLog, logEntry('workflow-completed', 'All phases completed successfully')],
            }),
            cards: markCardsCompleted(s.cards, [freshOrch.plannerCardId, freshOrch.brainCardId]),
          }))
          persistAndPruneOrchestratorCards(get, freshOrch, 'completed')
          destroyBrain(orchestratorId)
          scheduleWorkflowSave(get, orchestratorId)
          notifyOrchestratorComplete(orchestratorId)
          archiveOnComplete(get, orchestratorId)
          if (freshOrch.config.autoCleanup) get().hideAgentCards(orchestratorId)
          if (freshOrch.projectId && !freshOrch.parentOrchestratorId) get().advanceQueue(freshOrch.projectId)
        })
      } else {
        set((s) => ({
          ...updateOrch(s, orchestratorId, {
            status: 'completed',
            activityLog: [...orch.activityLog, logEntry('workflow-completed', 'All phases completed successfully')],
          }),
          cards: markCardsCompleted(s.cards, [orch.plannerCardId, orch.brainCardId]),
        }))
        persistAndPruneOrchestratorCards(get, orch, 'completed')
        scheduleWorkflowSave(get, orchestratorId)
        notifyOrchestratorComplete(orchestratorId)
        archiveOnComplete(get, orchestratorId)
        if (orch.config.autoCleanup) get().hideAgentCards(orchestratorId)
        if (orch.projectId && !orch.parentOrchestratorId) get().advanceQueue(orch.projectId)
      }
      return
    }

    if (hasWorkflowError(orch.phases)) {
      set((s) => ({
        ...updateOrch(s, orchestratorId, {
          status: 'error',
          activityLog: [...orch.activityLog, logEntry('error', 'Workflow stopped due to phase errors')],
        }),
        cards: markCardsCompleted(s.cards, [orch.plannerCardId, orch.brainCardId]),
      }))
      persistAndPruneOrchestratorCards(get, orch, 'error')
      scheduleWorkflowSave(get, orchestratorId)
      return
    }

    // Spawn ALL ready phases concurrently (parallel execution)
    const readyPhases = getReadyPhases(orch.phases)
    for (const phase of readyPhases) {
      spawnDevForPhase(get, set, orchestratorId, phase.id)
    }
  },

  _onDevCompleted: (orchestratorId, phaseId) => {
    const state = get()
    const orch = state.orchestrators[orchestratorId]
    if (!orch) return

    const phase = orch.phases.find((p) => p.id === phaseId)
    if (!phase || !phase.devCardId) return

    const devCard = state.cards[phase.devCardId]
    const updatedPhases = updatePhase(orch, phaseId, {
      status: 'dev-complete',
      devCostUsd: devCard?.costUsd || 0,
    })

    set((s) => updateOrch(s, orchestratorId, {
      phases: updatedPhases,
      activityLog: [...orch.activityLog, logEntry('dev-completed', `Dev completed for "${phase.title}"`, phaseId)],
    }))
    scheduleWorkflowSave(get, orchestratorId)

    if (orch.config.reviewEnabled) {
      if (phase.retryCount > 0 && phase.reviewerCardId) {
        retryReviewerForPhase(get, set, orchestratorId, phaseId)
      } else {
        spawnReviewerForPhase(get, set, orchestratorId, phaseId)
      }
    } else {
      // Skip review — mark done and advance
      const freshOrch = get().orchestrators[orchestratorId]
      if (!freshOrch) return
      set((s) => ({
        ...updateOrch(s, orchestratorId, {
          phases: updatePhase(freshOrch, phaseId, { status: 'done', completedAt: Date.now() }),
          activityLog: [...freshOrch.activityLog, logEntry('phase-completed', `Phase "${phase.title}" completed (review skipped)`, phaseId)],
        }),
        cards: markCardsCompleted(s.cards, getPhaseCardIds(phase)),
      }))
      const doneOrch = get().orchestrators[orchestratorId]
      const donePhase = doneOrch?.phases.find((p) => p.id === phaseId)
      if (doneOrch && donePhase) persistAndPrunePhaseCards(get, doneOrch, donePhase, 'completed')
      get()._advanceWorkflow(orchestratorId)
    }
  },

  _onDevErrored: (orchestratorId, phaseId) => {
    const state = get()
    const orch = state.orchestrators[orchestratorId]
    if (!orch) return

    const phase = orch.phases.find((p) => p.id === phaseId)
    if (!phase) return

    const devCard = phase.devCardId ? state.cards[phase.devCardId] : null
    const devCost = devCard?.costUsd || 0

    // Repeated-crash detection: check if a previous attempt on this phase also crashed.
    // If so, escalating the model won't help — it's likely an environment/data issue
    // (corrupt file, bad API response, missing dependency). Stop throwing agents at it.
    const previousCrashOnSamePhase = orch.activityLog.some(
      (entry) => entry.phaseId === phaseId && entry.type === 'error' && (
        entry.message.includes('crashed') || entry.message.includes('crashed/OOM') ||
        entry.message.includes('failed immediately')
      )
    )

    if (previousCrashOnSamePhase) {
      set((s) => ({
        ...updateOrch(s, orchestratorId, {
          phases: updatePhase(orch, phaseId, {
            status: 'error',
            devCostUsd: (phase.devCostUsd || 0) + devCost,
          }),
          activityLog: [
            ...orch.activityLog,
            logEntry('error', `Dev agent for "${phase.title}" crashed again — repeated failure, likely environment/data issue (not model capability). Stopping retries.`, phaseId),
          ],
        }),
        cards: markCardsCompleted(s.cards, getPhaseCardIds(phase)),
      }))
      const errOrch = get().orchestrators[orchestratorId]
      const errPhase = errOrch?.phases.find((p) => p.id === phaseId)
      if (errOrch && errPhase) persistAndPrunePhaseCards(get, errOrch, errPhase, 'error')
      scheduleWorkflowSave(get, orchestratorId)
      get()._advanceWorkflow(orchestratorId)
      return
    }

    // Escalate model on first crash: haiku → sonnet → opus
    const escalatedModel = escalateModel(phase.agentModel || orch.config.devModel)
    const modelChanged = escalatedModel !== (phase.agentModel || orch.config.devModel)
    const escalationNote = modelChanged
      ? ` — escalating to ${escalatedModel.split('-').filter((_, i) => i <= 1).join(' ')}`
      : ''

    // If retries remain, retry with escalated model and a fresh card
    if (phase.retryCount < phase.maxRetries) {
      // Prune the crashed dev card before we orphan it by nulling devCardId
      const project = orch.projectId ? state.projects[orch.projectId] : null
      persistAndPruneCard(
        get,
        phase.devCardId,
        project?.exportPath,
        orchestratorId,
        phaseConversationFilename(phase, 'dev', { retryCount: phase.retryCount, errored: true }),
        {
          role: 'phase-dev',
          label: `Phase ${phase.index} dev (crashed) — ${phase.title}`,
          status: 'error',
          scope: { orchestratorId, phaseIndex: phase.index, phaseTitle: phase.title, files: phase.files },
        },
        `Phase ${phase.index} dev crashed — ${phase.title}. Retrying.`,
      )
      set((s) => updateOrch(s, orchestratorId, {
        phases: updatePhase(orch, phaseId, {
          status: 'retrying',
          devCostUsd: (phase.devCostUsd || 0) + devCost,
          retryCount: phase.retryCount + 1,
          devCardId: null,
          ...(modelChanged ? { agentModel: escalatedModel } : {}),
        }),
        activityLog: [
          ...orch.activityLog,
          logEntry('error', `Dev agent crashed/OOM for "${phase.title}"${escalationNote} — retrying (${phase.retryCount + 1}/${phase.maxRetries})`, phaseId),
        ],
      }))
      scheduleWorkflowSave(get, orchestratorId)
      spawnDevForPhase(get, set, orchestratorId, phaseId, 'The previous dev agent crashed or ran out of context. Please complete the remaining work.')
    } else {
      // No retries left — mark phase as error and let workflow error handling decide
      set((s) => ({
        ...updateOrch(s, orchestratorId, {
          phases: updatePhase(orch, phaseId, {
            status: 'error',
            devCostUsd: (phase.devCostUsd || 0) + devCost,
          }),
          activityLog: [
            ...orch.activityLog,
            logEntry('error', `Dev agent errored for "${phase.title}" — no retries remaining`, phaseId),
          ],
        }),
        cards: markCardsCompleted(s.cards, getPhaseCardIds(phase)),
      }))
      const errOrch2 = get().orchestrators[orchestratorId]
      const errPhase2 = errOrch2?.phases.find((p) => p.id === phaseId)
      if (errOrch2 && errPhase2) persistAndPrunePhaseCards(get, errOrch2, errPhase2, 'error')
      scheduleWorkflowSave(get, orchestratorId)
      get()._advanceWorkflow(orchestratorId)
    }
  },

  _onSubAgentCompleted: (orchestratorId, phaseId, subAgentId) => {
    const state = get()
    const orch = state.orchestrators[orchestratorId]
    if (!orch) return

    const phase = orch.phases.find((p) => p.id === phaseId)
    if (!phase) return

    const subAgent = phase.subAgents.find((sa) => sa.id === subAgentId)
    if (!subAgent || !subAgent.devCardId) return

    const devCard = state.cards[subAgent.devCardId]
    const updatedSubAgents = phase.subAgents.map((sa) =>
      sa.id === subAgentId ? { ...sa, status: 'complete' as const, devCostUsd: devCard?.costUsd || 0 } : sa
    )

    const allComplete = updatedSubAgents.every((sa) => sa.status === 'complete')

    set((s) => {
      const freshOrch = s.orchestrators[orchestratorId]
      if (!freshOrch) return s
      return updateOrch(s, orchestratorId, {
        phases: freshOrch.phases.map((p) =>
          p.id === phaseId
            ? {
                ...p,
                subAgents: updatedSubAgents,
                status: allComplete ? 'dev-complete' as const : p.status,
                devCostUsd: updatedSubAgents.reduce((sum, sa) => sum + sa.devCostUsd, 0),
              }
            : p
        ),
        activityLog: [
          ...freshOrch.activityLog,
          logEntry('subagent-completed', `Sub-agent ${subAgentId} completed${allComplete ? ' — all sub-agents done' : ''}`, phaseId),
        ],
      })
    })
    scheduleWorkflowSave(get, orchestratorId)

    if (allComplete) {
      // All sub-agents done — proceed to review (same as single-dev path)
      if (orch.config.reviewEnabled) {
        spawnReviewerForPhase(get, set, orchestratorId, phaseId)
      } else {
        const freshOrch = get().orchestrators[orchestratorId]
        if (!freshOrch) return
        set((s) => ({
          ...updateOrch(s, orchestratorId, {
            phases: updatePhase(freshOrch, phaseId, { status: 'done', completedAt: Date.now() }),
            activityLog: [...freshOrch.activityLog, logEntry('phase-completed', `Phase "${phase.title}" completed (review skipped)`, phaseId)],
          }),
          cards: markCardsCompleted(s.cards, getPhaseCardIds(phase)),
        }))
        const doneOrch = get().orchestrators[orchestratorId]
        const donePhase = doneOrch?.phases.find((p) => p.id === phaseId)
        if (doneOrch && donePhase) persistAndPrunePhaseCards(get, doneOrch, donePhase, 'completed')
        get()._advanceWorkflow(orchestratorId)
      }
    }
  },

  _advanceMonolithWorkflow: (orchestratorId) => {
    const state = get()
    const orch = state.orchestrators[orchestratorId]
    if (!orch || orch.status !== 'running') return

    // Check if all sub-plans are done
    const allDone = orch.subPlans.every((sp) => sp.status === 'completed' || sp.status === 'skipped')
    if (allDone && orch.subPlans.length > 0) {
      set((s) => ({
        ...updateOrch(s, orchestratorId, {
          status: 'completed',
          activityLog: [...orch.activityLog, logEntry('workflow-completed', 'All sub-plans completed')],
        }),
        cards: markCardsCompleted(s.cards, [orch.plannerCardId, orch.brainCardId]),
      }))
      persistAndPruneOrchestratorCards(get, orch, 'completed')
      destroyBrain(orchestratorId)
      scheduleWorkflowSave(get, orchestratorId)
      notifyOrchestratorComplete(orchestratorId)
      archiveOnComplete(get, orchestratorId)
      if (orch.config.autoCleanup) get().hideAgentCards(orchestratorId)
      if (orch.projectId && !orch.parentOrchestratorId) get().advanceQueue(orch.projectId)
      return
    }

    const hasError = orch.subPlans.some((sp) => sp.status === 'error')
    if (hasError && !orch.subPlans.some((sp) => sp.status === 'running')) {
      set((s) => ({
        ...updateOrch(s, orchestratorId, {
          status: 'error',
          activityLog: [...orch.activityLog, logEntry('error', 'Monolith workflow stopped due to sub-plan errors')],
        }),
        cards: markCardsCompleted(s.cards, [orch.plannerCardId, orch.brainCardId]),
      }))
      persistAndPruneOrchestratorCards(get, orch, 'error')
      scheduleWorkflowSave(get, orchestratorId)
      return
    }

    // Find ready sub-plans (dependencies met)
    const runningCount = orch.subPlans.filter((sp) => sp.status === 'running').length
    const readySubPlans = orch.subPlans.filter((sp) => {
      if (sp.status !== 'pending') return false
      return sp.dependsOn.every((depId) => {
        const dep = orch.subPlans.find((d) => d.id === depId)
        return dep?.status === 'completed' || dep?.status === 'skipped'
      })
    })

    const slotsAvailable = orch.config.maxParallelSubPlans - runningCount
    const toSpawn = readySubPlans.slice(0, slotsAvailable)

    for (const subPlan of toSpawn) {
      spawnChildOrchestrator(get, set, orchestratorId, subPlan.id)
    }
  },

  _onChildOrchestratorCompleted: (parentOrchId, subPlanId) => {
    const orch = get().orchestrators[parentOrchId]
    if (!orch) return

    const subPlan = orch.subPlans.find((sp) => sp.id === subPlanId)
    if (!subPlan || !subPlan.childOrchestratorId) return

    const childOrch = get().orchestrators[subPlan.childOrchestratorId]
    const childStatus = childOrch?.status === 'completed' ? 'completed' as const : 'error' as const

    set((s) => {
      const freshOrch = s.orchestrators[parentOrchId]
      if (!freshOrch) return s
      return updateOrch(s, parentOrchId, {
        subPlans: freshOrch.subPlans.map((sp) =>
          sp.id === subPlanId ? { ...sp, status: childStatus } : sp
        ),
        activityLog: [
          ...freshOrch.activityLog,
          logEntry('subplan-completed', `Sub-plan "${subPlan.title}" ${childStatus}`, null),
        ],
      })
    })
    scheduleWorkflowSave(get, parentOrchId)

    get()._advanceMonolithWorkflow(parentOrchId)
  },

  _onReviewCompleted: (orchestratorId, phaseId) => {
    const state = get()
    const orch = state.orchestrators[orchestratorId]
    if (!orch) return

    const phase = orch.phases.find((p) => p.id === phaseId)
    if (!phase || !phase.reviewerCardId) return

    const reviewerCard = state.cards[phase.reviewerCardId]
    const verdict = reviewerCard ? parseReviewVerdict(reviewerCard.messages) : 'pass-with-notes'
    const feedback = reviewerCard ? extractReviewFeedback(reviewerCard.messages) : ''

    const reviewCost = reviewerCard?.costUsd || 0

    if (verdict === 'pass' || verdict === 'pass-with-notes') {
      set((s) => {
        const freshOrch = s.orchestrators[orchestratorId]
        if (!freshOrch) return s
        return {
          ...updateOrch(s, orchestratorId, {
            phases: updatePhase(freshOrch, phaseId, {
              status: 'done',
              reviewVerdict: verdict,
              completedAt: Date.now(),
              reviewCostUsd: reviewCost,
            }),
            activityLog: [
              ...freshOrch.activityLog,
              logEntry('review-verdict', `Review: ${verdict === 'pass' ? 'PASS' : 'PASS (with notes)'}`, phaseId),
              logEntry('phase-completed', `Phase "${phase.title}" completed`, phaseId),
            ],
          }),
          cards: markCardsCompleted(s.cards, getPhaseCardIds(phase)),
        }
      })
      const passOrch = get().orchestrators[orchestratorId]
      const passPhase = passOrch?.phases.find((p) => p.id === phaseId)
      if (passOrch && passPhase) persistAndPrunePhaseCards(get, passOrch, passPhase, 'completed')
      scheduleWorkflowSave(get, orchestratorId)
      get()._advanceWorkflow(orchestratorId)
    } else {
      // Review failed — capture failure snapshot and append to failure log
      const failProject = orch.projectId ? state.projects[orch.projectId] : null
      if (failProject?.path) {
        window.api.workflow.capturePhaseFailure(failProject.path, orch.workflowId, phase.index).catch((err: Error) => {
          console.warn('[orchestrator] Failed to capture phase failure:', err.message)
        })
        // Append to failure-log.md
        const failureEntry = [
          `## Phase ${phase.index}: "${phase.title}" — FAIL (retry ${phase.retryCount + 1}/${phase.maxRetries})`,
          `Timestamp: ${new Date().toISOString()}`,
          `Dev Card: ${phase.devCardId || 'unknown'}`,
          `Files: ${phase.files.join(', ')}`,
          `Review Feedback: ${feedback}`,
          '',
        ].join('\n')
        window.api.workflow.readContext(failProject.path, orch.workflowId, 'failure-log.md').then((existing) => {
          const content = (existing || '# Failure Log\n\n') + failureEntry + '\n'
          window.api.workflow.writeContext(failProject.path!, orch.workflowId, 'failure-log.md', content)
        }).catch(() => { /* best effort */ })
      }

      // Haiku escalation: if a Haiku dev failed review, escalate to Sonnet immediately
      // Skip brain fix-instructions (failure is likely a model capability gap, not a prompt gap)
      const isHaiku = phase.agentModel?.includes('haiku')
      if (isHaiku && phase.retryCount < phase.maxRetries) {
        set((s) => {
          const freshOrch = s.orchestrators[orchestratorId]
          if (!freshOrch) return s
          return updateOrch(s, orchestratorId, {
            phases: updatePhase(freshOrch, phaseId, {
              status: 'retrying',
              reviewVerdict: 'fail',
              retryCount: phase.retryCount + 1,
              agentModel: 'claude-sonnet-4-6',
              reviewCostUsd: (phase.reviewCostUsd || 0) + reviewCost,
            }),
            activityLog: [
              ...freshOrch.activityLog,
              logEntry('review-verdict', `Review: FAIL — escalating Haiku → Sonnet`, phaseId),
              logEntry('model-escalated', `Dev model escalated from Haiku to Sonnet`, phaseId),
            ],
          })
        })
        // Mark old Haiku dev card completed + persist+prune before spawning escalated Sonnet card
        if (phase.devCardId && state.cards[phase.devCardId]) {
          set((s) => ({ cards: markCardsCompleted(s.cards, [phase.devCardId]) }))
          const haikuProject = orch.projectId ? state.projects[orch.projectId] : null
          persistAndPruneCard(
            get,
            phase.devCardId,
            haikuProject?.exportPath,
            orchestratorId,
            phaseConversationFilename(phase, 'dev', { retryCount: phase.retryCount, errored: true }),
            {
              role: 'phase-dev',
              label: `Phase ${phase.index} dev (haiku→sonnet escalation) — ${phase.title}`,
              status: 'error',
              scope: { orchestratorId, phaseIndex: phase.index, phaseTitle: phase.title, files: phase.files },
            },
            `Phase ${phase.index} dev failed review — escalating Haiku→Sonnet.`,
          )
        }
        spawnDevForPhase(get, set, orchestratorId, phaseId, feedback)
        return
      }

      if (phase.retryCount < phase.maxRetries) {
        set((s) => {
          const freshOrch = s.orchestrators[orchestratorId]
          if (!freshOrch) return s
          return updateOrch(s, orchestratorId, {
            phases: updatePhase(freshOrch, phaseId, {
              status: 'retrying',
              reviewVerdict: 'fail',
              retryCount: phase.retryCount + 1,
              reviewCostUsd: (phase.reviewCostUsd || 0) + reviewCost,
            }),
            activityLog: [
              ...freshOrch.activityLog,
              logEntry('review-verdict', `Review: FAIL (retry ${phase.retryCount + 1}/${phase.maxRetries})`, phaseId),
            ],
          })
        })

        // Use brain for fix instructions, fall back to raw feedback
        const brain = getBrain(get, orchestratorId)
        if (brain) {
          const project = orch.projectId ? state.projects[orch.projectId] : null
          generateFixInstructions(brain, phase, feedback, project?.path || '~', orch.workflowId, (text) => {
            const o = get().orchestrators[orchestratorId]
            if (o) set((s) => updateOrch(s, orchestratorId, {
              activityLog: [...o.activityLog, logEntry('brain-fix-generated', text, phaseId)],
            }))
          }).then((fixInstructions) => {
            retryDevForPhase(get, set, orchestratorId, phaseId, fixInstructions)
          }).catch(async () => {
            // Brain failed (possibly poisoned session) — reset brain and fall back to raw feedback
            const freshBrain = await resetBrain(get, orchestratorId).catch(() => undefined)
            if (freshBrain) set((s) => updateOrch(s, orchestratorId, { brainCardId: freshBrain.cardId }))
            retryDevForPhase(get, set, orchestratorId, phaseId, feedback)
          })
        } else {
          retryDevForPhase(get, set, orchestratorId, phaseId, feedback)
        }
      } else {
        set((s) => {
          const freshOrch = s.orchestrators[orchestratorId]
          if (!freshOrch) return s
          return {
            ...updateOrch(s, orchestratorId, {
              phases: updatePhase(freshOrch, phaseId, {
                status: 'error',
                reviewVerdict: 'fail',
                reviewCostUsd: (phase.reviewCostUsd || 0) + reviewCost,
              }),
              activityLog: [
                ...freshOrch.activityLog,
                logEntry('review-verdict', `Review: FAIL (max retries exhausted)`, phaseId),
                logEntry('error', `Phase "${phase.title}" failed after ${phase.maxRetries} retries`, phaseId, feedback),
              ],
            }),
            cards: markCardsCompleted(s.cards, getPhaseCardIds(phase)),
          }
        })
        const maxRetryOrch = get().orchestrators[orchestratorId]
        const maxRetryPhase = maxRetryOrch?.phases.find((p) => p.id === phaseId)
        if (maxRetryOrch && maxRetryPhase) persistAndPrunePhaseCards(get, maxRetryOrch, maxRetryPhase, 'error')

        // Use brain for escalation decision, fall back to pause
        const brain = getBrain(get, orchestratorId)
        if (brain) {
          const escProject = orch.projectId ? state.projects[orch.projectId] : null
          handleEscalation(brain, phase, feedback, orch.workflowId, escProject?.path || '~', (text) => {
            const o = get().orchestrators[orchestratorId]
            if (o) set((s) => updateOrch(s, orchestratorId, {
              activityLog: [...o.activityLog, logEntry('brain-escalation', text, phaseId)],
            }))
          }).then((decision) => {
            const freshOrch = get().orchestrators[orchestratorId]
            if (!freshOrch) return
            if (decision.action === 'skip') {
              set((s) => ({
                ...updateOrch(s, orchestratorId, {
                  phases: updatePhase(freshOrch, phaseId, { status: 'skipped' }),
                  activityLog: [
                    ...freshOrch.activityLog,
                    logEntry('brain-escalation', `Brain: skip phase — ${decision.reason}`, phaseId),
                  ],
                }),
                cards: markCardsCompleted(s.cards, getPhaseCardIds(phase)),
              }))
              scheduleWorkflowSave(get, orchestratorId)
              get()._advanceWorkflow(orchestratorId)
            } else if (decision.action === 'abort') {
              set((s) => ({
                ...updateOrch(s, orchestratorId, {
                  status: 'error',
                  activityLog: [
                    ...freshOrch.activityLog,
                    logEntry('brain-escalation', `Brain: abort workflow — ${decision.reason}`, phaseId),
                  ],
                }),
                cards: markCardsCompleted(s.cards, getPhaseCardIds(phase)),
              }))
              const abortOrch = get().orchestrators[orchestratorId]
              if (abortOrch) persistAndPruneOrchestratorCards(get, abortOrch, 'error')
              scheduleWorkflowSave(get, orchestratorId)
            } else {
              set((s) => updateOrch(s, orchestratorId, {
                status: 'paused',
                activityLog: [
                  ...freshOrch.activityLog,
                  logEntry('brain-escalation', `Brain: pause for human intervention — ${decision.reason}`, phaseId),
                ],
              }))
              scheduleWorkflowSave(get, orchestratorId)
            }
          }).catch(async () => {
            const freshBrain = await resetBrain(get, orchestratorId).catch(() => undefined)
            if (freshBrain) set((s) => updateOrch(s, orchestratorId, { brainCardId: freshBrain.cardId }))
            set((s) => updateOrch(s, orchestratorId, { status: 'paused' }))
            scheduleWorkflowSave(get, orchestratorId)
          })
        } else {
          set((s) => updateOrch(s, orchestratorId, { status: 'paused' }))
          scheduleWorkflowSave(get, orchestratorId)
        }
      }
    }
  },

  cleanupProjectAgents: (projectId, mode) => {
    const state = get()
    const completedCardStatuses = new Set(['completed', 'error', 'stopped'])
    const completedOrchStatuses = new Set(['completed', 'error'])

    // ── Step 1: Collect orchestrators for this project (including monolith children) ──
    const orchIdsToRemove = new Set<string>()
    const collectOrchestrators = (orchId: string) => {
      const orch = state.orchestrators[orchId]
      if (!orch || orchIdsToRemove.has(orchId)) return
      if (mode === 'completed' && !completedOrchStatuses.has(orch.status)) return
      orchIdsToRemove.add(orchId)
      for (const sp of orch.subPlans || []) {
        if (sp.childOrchestratorId) collectOrchestrators(sp.childOrchestratorId)
      }
    }
    for (const [orchId, orch] of Object.entries(state.orchestrators)) {
      if (orch.projectId === projectId) collectOrchestrators(orchId)
    }

    // ── Step 2: Collect agent card IDs ──
    const cardIdsToRemove = new Set<string>()

    // 2a: Direct project→card connections (these are always agent cards, not terminals/editors/etc)
    for (const conn of state.connections) {
      if (conn.source === projectId && state.cards[conn.target]) {
        cardIdsToRemove.add(conn.target)
      }
    }

    // 2b: Cards owned by orchestrators being removed
    for (const orchId of orchIdsToRemove) {
      const orch = state.orchestrators[orchId]
      if (!orch) continue
      if (orch.plannerCardId && state.cards[orch.plannerCardId]) cardIdsToRemove.add(orch.plannerCardId)
      if (orch.brainCardId && state.cards[orch.brainCardId]) cardIdsToRemove.add(orch.brainCardId)
      for (const phase of orch.phases) {
        if (phase.devCardId && state.cards[phase.devCardId]) cardIdsToRemove.add(phase.devCardId)
        if (phase.reviewerCardId && state.cards[phase.reviewerCardId]) cardIdsToRemove.add(phase.reviewerCardId)
        for (const sa of phase.subAgents || []) {
          if (sa.devCardId && state.cards[sa.devCardId]) cardIdsToRemove.add(sa.devCardId)
        }
      }
    }

    // 2c: BFS expand through childCardIds and outgoing connections
    const queue = [...cardIdsToRemove]
    const visited = new Set(cardIdsToRemove)
    while (queue.length > 0) {
      const cid = queue.pop()!
      const card = state.cards[cid]
      if (card) {
        for (const childId of card.childCardIds) {
          if (!visited.has(childId) && state.cards[childId]) {
            visited.add(childId); cardIdsToRemove.add(childId); queue.push(childId)
          }
        }
      }
      for (const conn of state.connections) {
        if (conn.source === cid && !visited.has(conn.target) && state.cards[conn.target]) {
          visited.add(conn.target); cardIdsToRemove.add(conn.target); queue.push(conn.target)
        }
      }
    }

    // ── Step 3: Filter by mode ──
    if (mode === 'completed') {
      // Keep cards that belong to orchestrators we're NOT removing
      const activeOrchCardIds = new Set<string>()
      for (const [orchId, orch] of Object.entries(state.orchestrators)) {
        if (orchIdsToRemove.has(orchId)) continue
        if (orch.plannerCardId) activeOrchCardIds.add(orch.plannerCardId)
        if (orch.brainCardId) activeOrchCardIds.add(orch.brainCardId)
        for (const phase of orch.phases) {
          if (phase.devCardId) activeOrchCardIds.add(phase.devCardId)
          if (phase.reviewerCardId) activeOrchCardIds.add(phase.reviewerCardId)
          for (const sa of phase.subAgents || []) {
            if (sa.devCardId) activeOrchCardIds.add(sa.devCardId)
          }
        }
      }

      for (const cardId of [...cardIdsToRemove]) {
        const card = state.cards[cardId]
        if (!card) continue
        if (activeOrchCardIds.has(cardId) || !completedCardStatuses.has(card.status)) {
          cardIdsToRemove.delete(cardId)
        }
      }
    }

    // Nothing to clean up
    if (cardIdsToRemove.size === 0 && orchIdsToRemove.size === 0) return

    // ── Step 4: Stop processes and clean up watchers ──
    for (const orchId of orchIdsToRemove) {
      const orch = state.orchestrators[orchId]
      if (!orch) continue
      // Unwatch phase cards
      for (const phase of orch.phases) {
        if (phase.devCardId) unwatchCard(phase.devCardId)
        if (phase.reviewerCardId) unwatchCard(phase.reviewerCardId)
        for (const sa of phase.subAgents || []) {
          if (sa.devCardId) unwatchCard(sa.devCardId)
        }
      }
      // Unwatch child orchestrators
      for (const sp of orch.subPlans || []) {
        if (sp.childOrchestratorId) unwatchOrchestrator(sp.childOrchestratorId)
      }
      destroyBrain(orchId)
      cancelWorkflowSave(orchId)
    }

    for (const cardId of cardIdsToRemove) {
      const card = state.cards[cardId]
      if (!card) continue
      if (card.engineType === 'sdk' && card.engineId) {
        window.api.sdkDestroy(card.engineId).catch(() => {})
        const cleanup = sdkEventCleanups.get(cardId)
        if (cleanup) { cleanup(); sdkEventCleanups.delete(cardId) }
      } else if (card.engineType === 'sdk') {
        const cleanup = sdkEventCleanups.get(cardId)
        if (cleanup) { cleanup(); sdkEventCleanups.delete(cardId) }
      } else if (card.processId && (card.status === 'running' || card.status === 'spawning')) {
        window.api.stopClaude(card.processId)
      }
    }

    // ── Step 4b: Export cards to vault (before state deletion) ──
    const project = state.projects[projectId]
    if (project?.exportPath) {
      // Fire-and-forget: snapshot card data now, export async
      const cardsSnapshot = { ...state.cards }
      const orchsSnapshot = { ...state.orchestrators }
      const auditorsSnapshot = { ...state.auditors }
      const connsSnapshot = [...state.connections]
      exportCardsForProject(
        projectId, project.name, project.path, project.exportPath,
        cardsSnapshot, cardIdsToRemove, orchsSnapshot, orchIdsToRemove, connsSnapshot,
        auditorsSnapshot,
      ).catch((err) => console.warn('[export] Failed to export cards:', err))
    }

    // ── Step 5: Single batched state update ──
    const allRemovedIds = new Set([...cardIdsToRemove, ...orchIdsToRemove])

    set((s) => {
      const newCards = { ...s.cards }
      for (const cardId of cardIdsToRemove) delete newCards[cardId]

      const newOrchestrators = { ...s.orchestrators }
      for (const orchId of orchIdsToRemove) delete newOrchestrators[orchId]

      // Remove parent→child references for cards whose parent survives
      for (const cardId of cardIdsToRemove) {
        const card = s.cards[cardId]
        if (card?.parentCardId && newCards[card.parentCardId]) {
          newCards[card.parentCardId] = {
            ...newCards[card.parentCardId],
            childCardIds: newCards[card.parentCardId].childCardIds.filter((id) => !cardIdsToRemove.has(id)),
          }
        }
      }

      const newConnections = s.connections.filter((c) =>
        !allRemovedIds.has(c.source) && !allRemovedIds.has(c.target)
      )

      const newBottomTabs = s.focusModeBottomTabs.filter((t) => !allRemovedIds.has(t.cardId))
      let newBottomActive = s.focusModeActiveBottomTabId
      if (newBottomActive && !newBottomTabs.find((t) => t.id === newBottomActive)) {
        newBottomActive = newBottomTabs[0]?.id || null
      }

      // Clean up groups — remove tabs for cleaned cards, dissolve nearly-empty groups
      const newGroups = { ...s.groups }
      for (const [gid, group] of Object.entries(newGroups)) {
        const filteredTabs = group.tabs.filter((t) => !cardIdsToRemove.has(t.cardId))
        if (filteredTabs.length <= 1) {
          delete newGroups[gid]
        } else if (filteredTabs.length !== group.tabs.length) {
          newGroups[gid] = {
            ...group,
            tabs: filteredTabs,
            activeTabIndex: Math.min(group.activeTabIndex, filteredTabs.length - 1),
          }
        }
      }

      return {
        cards: newCards,
        orchestrators: newOrchestrators,
        connections: newConnections,
        groups: newGroups,
        focusModeBottomTabs: newBottomTabs,
        focusModeActiveBottomTabId: newBottomActive,
        selectedCardId: allRemovedIds.has(s.selectedCardId ?? '') ? null : s.selectedCardId,
      }
    })
  },

  hideAgentCards: (orchestratorId) => {
    const orch = get().orchestrators[orchestratorId]
    if (!orch) return

    const idsToHide: string[] = []
    for (const phase of orch.phases) {
      if (phase.devCardId) idsToHide.push(phase.devCardId)
      if (phase.reviewerCardId) idsToHide.push(phase.reviewerCardId)
      for (const sa of phase.subAgents || []) {
        if (sa.devCardId) idsToHide.push(sa.devCardId)
      }
    }

    if (idsToHide.length === 0) return
    set((s) => updateOrch(s, orchestratorId, {
      hiddenChildIds: [...new Set([...orch.hiddenChildIds, ...idsToHide])],
    }))
  },

  toggleCardVisibility: (orchestratorId, cardId) => {
    const orch = get().orchestrators[orchestratorId]
    if (!orch) return

    const isHidden = orch.hiddenChildIds.includes(cardId)
    set((s) => updateOrch(s, orchestratorId, {
      hiddenChildIds: isHidden
        ? orch.hiddenChildIds.filter((id) => id !== cardId)
        : [...orch.hiddenChildIds, cardId],
    }))
  },

  // ─── Plan Queue Actions ───

  enqueuePlan: (projectId, orchestratorId, plannerCardId, fileManifest) => {
    const state = get()
    const project = state.projects[projectId]
    const projectPath = project?.path || '~'
    const queue = state.planQueues[projectId] || []

    const entryId = `queue-entry-${++queueEntryCounter}`
    const entry: PlanQueueEntry = {
      id: entryId,
      orchestratorId,
      plannerCardId,
      projectId,
      status: 'queued',
      position: queue.length,
      fileManifest,
      stalenessReport: null,
      queuedAt: Date.now(),
      gitRef: null,
    }

    // Transition orchestrator to queued status
    set((s) => ({
      ...updateOrch(s, orchestratorId, {
        status: 'queued',
        activityLog: [
          ...(s.orchestrators[orchestratorId]?.activityLog || []),
          logEntry('plan-received', `Queued (#${queue.length + 1}) — waiting for active orchestrator`),
        ],
      }),
      planQueues: {
        ...s.planQueues,
        [projectId]: [...(s.planQueues[projectId] || []), entry],
      },
    }))

    // Capture git ref asynchronously
    if (projectPath !== '~') {
      window.api.gitRevParse(projectPath).then(({ success, hash }) => {
        if (!success) return
        set((s) => {
          const q = s.planQueues[projectId]
          if (!q) return s
          return {
            planQueues: {
              ...s.planQueues,
              [projectId]: q.map((e) => e.id === entryId ? { ...e, gitRef: hash } : e),
            },
          }
        })
      })
    }

    // Auto-create queue card for this project's group if not exists
    const queueCardId = `plan-queue-${projectId}`
    if (!state.planQueueCards[queueCardId]) {
      const queueCard: PlanQueueCardEntry = { id: queueCardId, projectId }
      set((s) => ({
        planQueueCards: { ...s.planQueueCards, [queueCardId]: queueCard },
      }))

      // Add to project's group
      const groupId = state.getGroupForCard(projectId)
      if (groupId) {
        get().addTabToGroup(groupId, queueCardId)
      }
    }
  },

  advanceQueue: (projectId) => {
    const queue = get().planQueues[projectId]
    if (!queue || queue.length === 0) return

    // Mark active entry as completed
    const updatedQueue = queue.map((e) =>
      e.status === 'active' ? { ...e, status: 'completed' as const } : e
    )

    // Find next queued entry
    const next = updatedQueue
      .filter((e) => e.status === 'queued')
      .sort((a, b) => a.position - b.position)[0]

    set((s) => ({
      planQueues: { ...s.planQueues, [projectId]: updatedQueue },
    }))

    if (next) {
      get().runStalenessCheck(projectId, next.id)
    }
  },

  runStalenessCheck: async (projectId, entryId) => {
    const state = get()
    const queue = state.planQueues[projectId]
    const entry = queue?.find((e) => e.id === entryId)
    if (!entry) return

    const project = state.projects[projectId]
    const projectPath = project?.path || '~'

    let changedFiles: string[] = []
    if (entry.gitRef && projectPath !== '~') {
      const result = await window.api.gitDiffNameOnly(projectPath, entry.gitRef)
      if (result.success) changedFiles = result.files
    }

    const conflictingFiles = entry.fileManifest.filter((f) => changedFiles.includes(f))
    const hasConflicts = conflictingFiles.length > 0
    const newStatus: PlanQueueEntry['status'] = hasConflicts ? 'stale' : 'ready'

    set((s) => {
      const q = s.planQueues[projectId]
      if (!q) return s
      return {
        planQueues: {
          ...s.planQueues,
          [projectId]: q.map((e) => e.id === entryId ? {
            ...e,
            status: newStatus,
            stalenessReport: { conflictingFiles, changedFiles },
          } : e),
        },
      }
    })

    // Also update orchestrator status to reflect readiness
    const orch = get().orchestrators[entry.orchestratorId]
    if (orch && orch.status === 'queued') {
      set((s) => updateOrch(s, entry.orchestratorId, {
        activityLog: [
          ...orch.activityLog,
          logEntry('plan-received', hasConflicts
            ? `Staleness detected: ${conflictingFiles.length} file(s) changed since plan was written`
            : 'No file conflicts — ready to start'),
        ],
      }))
    }
  },

  startQueuedPlan: (projectId, entryId) => {
    const queue = get().planQueues[projectId]
    const entry = queue?.find((e) => e.id === entryId)
    if (!entry) return

    // Mark entry as active
    set((s) => ({
      planQueues: {
        ...s.planQueues,
        [projectId]: (s.planQueues[projectId] || []).map((e) =>
          e.id === entryId ? { ...e, status: 'active' as const } : e
        ),
      },
    }))

    // Transition orchestrator from queued back to configuring so confirmConfiguration can run
    const orch = get().orchestrators[entry.orchestratorId]
    if (orch) {
      set((s) => updateOrch(s, entry.orchestratorId, { status: 'configuring' }))
      get().confirmConfiguration(entry.orchestratorId)
    }
  },

  reorderQueue: (projectId, entryId, newPosition) => {
    const queue = get().planQueues[projectId]
    if (!queue) return

    const entry = queue.find((e) => e.id === entryId)
    if (!entry || entry.status === 'active' || entry.status === 'completed') return

    const others = queue.filter((e) => e.id !== entryId)
    others.splice(newPosition, 0, entry)
    const reindexed = others.map((e, i) => ({ ...e, position: i }))

    set((s) => ({
      planQueues: { ...s.planQueues, [projectId]: reindexed },
    }))
  },

  removeFromQueue: (projectId, entryId) => {
    const queue = get().planQueues[projectId]
    if (!queue) return

    const entry = queue.find((e) => e.id === entryId)
    if (!entry) return

    // Remove entry and reindex
    const remaining = queue.filter((e) => e.id !== entryId).map((e, i) => ({ ...e, position: i }))

    set((s) => ({
      planQueues: { ...s.planQueues, [projectId]: remaining },
    }))

    // Dismiss the associated orchestrator
    get().dismissOrchestrator(entry.orchestratorId)

    // If queue is now empty, remove the queue card
    if (remaining.length === 0 || remaining.every((e) => e.status === 'completed')) {
      const queueCardId = `plan-queue-${projectId}`
      const groupId = get().getGroupForCard(queueCardId)
      if (groupId) {
        const group = get().groups[groupId]
        const tabIndex = group?.tabs.findIndex((t) => t.cardId === queueCardId)
        if (tabIndex !== undefined && tabIndex >= 0) {
          get().removeTabFromGroup(groupId, tabIndex)
        }
      }
      set((s) => {
        const { [queueCardId]: _, ...rest } = s.planQueueCards
        return { planQueueCards: rest }
      })
    }
  },
})

// ─── Internal Helpers (not exported on slice, use get/set directly) ───

function spawnDevForPhase(
  get: () => OrbiterStore,
  set: (fn: (s: OrbiterStore) => Partial<OrbiterStore>) => void,
  orchestratorId: string,
  phaseId: string,
  retryFeedback?: string,
): void {
  const state = get()
  const orch = state.orchestrators[orchestratorId]
  if (!orch) return

  const phase = orch.phases.find((p) => p.id === phaseId)
  if (!phase) return

  // Capture baseline snapshot before phase starts
  const project = orch.projectId ? state.projects[orch.projectId] : null
  const projectPath = project?.path || '~'
  if (projectPath !== '~') {
    window.api.workflow.capturePhaseBaseline(projectPath, orch.workflowId, phase.index, phase.files).catch((err: Error) => {
      console.warn('[orchestrator] Failed to capture phase baseline:', err.message)
    })
  }

  // Fan-out: spawn multiple sub-agents instead of single dev
  if (phase.subAgents.length > 0) {
    spawnSubAgentsForPhase(get, set, orchestratorId, phaseId, retryFeedback)
    return
  }

  const template: AgentTemplate = {
    id: `orch-dev-${phase.id}`,
    name: `Dev: ${phase.title}`,
    icon: '\u{1F528}',
    model: phase.agentModel || orch.config.devModel,
    systemPrompt: '',
    tools: ['Read', 'Edit', 'Write', 'Bash', 'Glob', 'Grep'],
    permissionMode: 'acceptEdits',
    isBuiltIn: false,
    category: 'Coding',
    description: `Orchestrator dev agent for ${phase.title}`,
    maxTurns: 50,
  }

  const devPrompt = buildDevPrompt(phase, orch.rawPlan, projectPath, retryFeedback)
  const spawnPos = getSpawnPosition(orch, phase.index, false, state.cards)

  const wireUpDevCard = (cardId: string) => {
    set((s) => {
      const freshOrch = s.orchestrators[orchestratorId]
      if (!freshOrch) return s
      const card = s.cards[cardId]
      return {
        orchestrators: {
          ...s.orchestrators,
          [orchestratorId]: {
            ...freshOrch,
            phases: updatePhase(freshOrch, phaseId, {
              status: 'dev-running',
              devCardId: cardId,
              startedAt: Date.now(),
            }),
            activityLog: [
              ...freshOrch.activityLog,
              logEntry('phase-started', `Phase "${phase.title}" started`, phaseId),
              logEntry('dev-spawned', `Dev agent spawned (${cardId})`, phaseId),
            ],
          },
        },
        // On retry, chain from previous reviewer for lifecycle visualization
        connections: [...s.connections, {
          source: (retryFeedback && phase.reviewerCardId) ? phase.reviewerCardId : orchestratorId,
          target: cardId,
          toolUseId: `orch-dev-${phase.id}-r${phase.retryCount}`,
        }],
        ...(card ? { cards: { ...s.cards, [cardId]: { ...card, position: spawnPos, spawnCollapsed: true } } } : {}),
      }
    })
    scheduleWorkflowSave(get, orchestratorId)
  }

  if (orch.config.engineType === 'cli') {
    // CLI path: write context file, spawn with initial prompt referencing it
    const contextFilename = `phase-${phase.index}.md`
    window.api.workflow.writeContext(projectPath, orch.workflowId, contextFilename, devPrompt).then(() => {
      const cliPrompt = `Read .orbiter/workflows/${orch.workflowId}/${contextFilename} and implement it. When done, summarize what you changed.`
      get().spawnCliFromTemplate(template, orch.projectId ?? undefined, cliPrompt, {
        silent: true,
        onCreated: (cardId) => {
          wireUpDevCard(cardId)
          // CLI cards start as 'idle' — notifyCardReady never fires for CLI,
          // so register watchCard directly (prompt is already being processed)
          watchCard(cardId, () => {
            get()._onDevCompleted(orchestratorId, phaseId)
          }, () => {
            get()._onDevErrored(orchestratorId, phaseId)
          })
        },
      })
    }).catch((err: Error) => {
      console.error('[Orchestrator] Failed to write CLI context file:', err.message)
    })
  } else {
    // SDK path: spawn card, send message directly
    const cardId = get().spawnAgentCard(template, orch.projectId ?? undefined, { silent: true })
    wireUpDevCard(cardId)

    watchCardReady(cardId, () => {
      get().sendCardMessage(cardId, devPrompt)
      watchCard(cardId, () => {
        get()._onDevCompleted(orchestratorId, phaseId)
      }, () => {
        get()._onDevErrored(orchestratorId, phaseId)
      })
    })
  }
}

function retryDevForPhase(
  get: () => OrbiterStore,
  set: (fn: (s: OrbiterStore) => Partial<OrbiterStore>) => void,
  orchestratorId: string,
  phaseId: string,
  retryFeedback: string,
): void {
  const state = get()
  const orch = state.orchestrators[orchestratorId]
  if (!orch) return

  const phase = orch.phases.find((p) => p.id === phaseId)
  if (!phase || !phase.devCardId) {
    // No existing dev card — fall back to spawning new
    spawnDevForPhase(get, set, orchestratorId, phaseId, retryFeedback)
    return
  }

  const devCard = state.cards[phase.devCardId]
  if (!devCard || devCard.status !== 'idle') {
    // Card dismissed or in unexpected state — mark old card completed and spawn new
    if (devCard) {
      set((s) => ({ cards: markCardsCompleted(s.cards, [phase.devCardId]) }))
    }
    spawnDevForPhase(get, set, orchestratorId, phaseId, retryFeedback)
    return
  }

  const devCardId = phase.devCardId
  const retryMessage = buildRetryMessage(retryFeedback, phase.retryCount, phase.maxRetries)

  // Update phase status, add connection from reviewer → existing dev card, log activity
  set((s) => {
    const freshOrch = s.orchestrators[orchestratorId]
    if (!freshOrch) return s
    return {
      orchestrators: {
        ...s.orchestrators,
        [orchestratorId]: {
          ...freshOrch,
          phases: updatePhase(freshOrch, phaseId, { status: 'dev-running' }),
          activityLog: [
            ...freshOrch.activityLog,
            logEntry('dev-retry', `Retrying dev agent (${devCardId}) with review feedback`, phaseId),
          ],
        },
      },
      connections: phase.reviewerCardId
        ? [...s.connections, {
            source: phase.reviewerCardId,
            target: devCardId,
            toolUseId: `orch-retry-${phase.id}-r${phase.retryCount}`,
          }]
        : s.connections,
    }
  })
  scheduleWorkflowSave(get, orchestratorId)

  if (orch.config.engineType === 'cli') {
    const project = orch.projectId ? state.projects[orch.projectId] : null
    const projectPath = project?.path || '~'
    const contextFilename = `phase-${phase.index}-retry-${phase.retryCount}.md`
    window.api.workflow.writeContext(projectPath, orch.workflowId, contextFilename, retryMessage).then(() => {
      const cliRetryPrompt = `Read .orbiter/workflows/${orch.workflowId}/${contextFilename} and fix the issues described. When done, summarize what you changed.`
      get().sendCardMessage(devCardId, cliRetryPrompt)
      watchCard(devCardId, () => {
        get()._onDevCompleted(orchestratorId, phaseId)
      }, () => {
        get()._onDevErrored(orchestratorId, phaseId)
      })
    }).catch((err: Error) => {
      console.error('[Orchestrator] Failed to write CLI retry context:', err.message)
      spawnDevForPhase(get, set, orchestratorId, phaseId, retryFeedback)
    })
  } else {
    // SDK path: send message directly, re-register watcher
    get().sendCardMessage(devCardId, retryMessage)
    watchCard(devCardId, () => {
      get()._onDevCompleted(orchestratorId, phaseId)
    }, () => {
      get()._onDevErrored(orchestratorId, phaseId)
    })
  }
}

function spawnReviewerForPhase(
  get: () => OrbiterStore,
  set: (fn: (s: OrbiterStore) => Partial<OrbiterStore>) => void,
  orchestratorId: string,
  phaseId: string,
): void {
  const state = get()
  const orch = state.orchestrators[orchestratorId]
  if (!orch) return

  const phase = orch.phases.find((p) => p.id === phaseId)
  if (!phase) return

  // Need at least one dev card (single-dev or sub-agents)
  if (phase.subAgents.length === 0 && !phase.devCardId) return

  const template: AgentTemplate = {
    id: `orch-reviewer-${phase.id}`,
    name: `Review: ${phase.title}`,
    icon: '\u{1F50D}',
    model: orch.config.reviewModel,
    systemPrompt: '',
    tools: ['Read', 'Glob', 'Grep'],
    permissionMode: 'default',
    isBuiltIn: false,
    category: 'Analysis',
    description: `Orchestrator reviewer for ${phase.title}`,
    maxTurns: 20,
  }

  const spawnPos = getSpawnPosition(orch, phase.index, true, state.cards)

  // Build review prompt: fan-out aggregates all sub-agent messages, single-dev uses devCardId
  let reviewPrompt: string
  if (phase.subAgents.length > 0) {
    const subAgentMessages = phase.subAgents
      .filter((sa) => sa.devCardId && state.cards[sa.devCardId])
      .map((sa) => ({ subAgent: sa, messages: state.cards[sa.devCardId!].messages }))
    reviewPrompt = buildFanOutReviewPrompt(phase, subAgentMessages)
  } else {
    const devCard = state.cards[phase.devCardId!]
    if (!devCard) return
    reviewPrompt = buildReviewPrompt(phase, devCard.messages)
  }

  const wireUpReviewerCard = (cardId: string) => {
    set((s) => {
      const freshOrch = s.orchestrators[orchestratorId]
      if (!freshOrch) return s
      const card = s.cards[cardId]
      return {
        orchestrators: {
          ...s.orchestrators,
          [orchestratorId]: {
            ...freshOrch,
            phases: updatePhase(freshOrch, phaseId, {
              status: 'review-running',
              reviewerCardId: cardId,
            }),
            activityLog: [
              ...freshOrch.activityLog,
              logEntry('reviewer-spawned', `Reviewer spawned (${cardId})`, phaseId),
            ],
          },
        },
        // Chain reviewer from dev card (or orchestrator for fan-out) for lifecycle visualization
        connections: [...s.connections, {
          source: phase.subAgents.length > 0 ? orchestratorId : phase.devCardId!,
          target: cardId,
          toolUseId: `dev-review-${phase.id}-r${phase.retryCount}`,
        }],
        ...(card ? { cards: { ...s.cards, [cardId]: { ...card, position: spawnPos, spawnCollapsed: true } } } : {}),
      }
    })
    scheduleWorkflowSave(get, orchestratorId)
  }

  if (orch.config.engineType === 'cli') {
    const project = orch.projectId ? state.projects[orch.projectId] : null
    const projectPath = project?.path || '~'
    const contextFilename = `phase-${phase.index}-review.md`
    window.api.workflow.writeContext(projectPath, orch.workflowId, contextFilename, reviewPrompt).then(() => {
      const cliPrompt = `Read .orbiter/workflows/${orch.workflowId}/${contextFilename} and review the implementation. Provide your verdict as described in the file.`
      get().spawnCliFromTemplate(template, orch.projectId ?? undefined, cliPrompt, {
        silent: true,
        onCreated: (cardId) => {
          wireUpReviewerCard(cardId)
          // CLI cards start as 'idle' — skip watchCardReady, register watchCard directly
          watchCard(cardId, () => {
            get()._onReviewCompleted(orchestratorId, phaseId)
          }, () => {
            // Reviewer crashed — treat as pass-with-notes (graceful degradation)
            get()._onReviewCompleted(orchestratorId, phaseId)
          })
        },
      })
    }).catch((err: Error) => {
      console.error('[Orchestrator] Failed to write CLI review context:', err.message)
    })
  } else {
    const cardId = get().spawnAgentCard(template, orch.projectId ?? undefined, { silent: true })
    wireUpReviewerCard(cardId)

    watchCardReady(cardId, () => {
      get().sendCardMessage(cardId, reviewPrompt)
      watchCard(cardId, () => {
        get()._onReviewCompleted(orchestratorId, phaseId)
      }, () => {
        get()._onReviewCompleted(orchestratorId, phaseId)
      })
    })
  }
}

function retryReviewerForPhase(
  get: () => OrbiterStore,
  set: (fn: (s: OrbiterStore) => Partial<OrbiterStore>) => void,
  orchestratorId: string,
  phaseId: string,
): void {
  const state = get()
  const orch = state.orchestrators[orchestratorId]
  if (!orch) return

  const phase = orch.phases.find((p) => p.id === phaseId)
  if (!phase || !phase.reviewerCardId || !phase.devCardId) {
    spawnReviewerForPhase(get, set, orchestratorId, phaseId)
    return
  }

  const reviewerCard = state.cards[phase.reviewerCardId]
  if (!reviewerCard || reviewerCard.status !== 'idle') {
    // Mark old reviewer completed to prevent overlap, then spawn fresh
    if (reviewerCard) {
      set((s) => ({ cards: markCardsCompleted(s.cards, [phase.reviewerCardId]) }))
    }
    spawnReviewerForPhase(get, set, orchestratorId, phaseId)
    return
  }

  const devCard = state.cards[phase.devCardId]
  if (!devCard) {
    spawnReviewerForPhase(get, set, orchestratorId, phaseId)
    return
  }

  const reviewerCardId = phase.reviewerCardId
  const reReviewMessage = buildReReviewMessage(phase, devCard.messages, phase.retryCount)

  set((s) => {
    const freshOrch = s.orchestrators[orchestratorId]
    if (!freshOrch) return s
    return {
      orchestrators: {
        ...s.orchestrators,
        [orchestratorId]: {
          ...freshOrch,
          phases: updatePhase(freshOrch, phaseId, { status: 'review-running' }),
          activityLog: [
            ...freshOrch.activityLog,
            logEntry('reviewer-retry', `Re-reviewing with existing reviewer (${reviewerCardId})`, phaseId),
          ],
        },
      },
      connections: [...s.connections, {
        source: phase.devCardId!,
        target: reviewerCardId,
        toolUseId: `dev-rereview-${phase.id}-r${phase.retryCount}`,
      }],
    }
  })
  scheduleWorkflowSave(get, orchestratorId)

  if (orch.config.engineType === 'cli') {
    const project = orch.projectId ? state.projects[orch.projectId] : null
    const projectPath = project?.path || '~'
    const contextFilename = `phase-${phase.index}-review-retry-${phase.retryCount}.md`
    window.api.workflow.writeContext(projectPath, orch.workflowId, contextFilename, reReviewMessage).then(() => {
      const cliPrompt = `Read .orbiter/workflows/${orch.workflowId}/${contextFilename} and re-review the implementation. Provide your verdict as described in the file.`
      get().sendCardMessage(reviewerCardId, cliPrompt)
      watchCard(reviewerCardId, () => {
        get()._onReviewCompleted(orchestratorId, phaseId)
      }, () => {
        get()._onReviewCompleted(orchestratorId, phaseId)
      })
    }).catch((err: Error) => {
      console.error('[Orchestrator] Failed to write CLI re-review context:', err.message)
      spawnReviewerForPhase(get, set, orchestratorId, phaseId)
    })
  } else {
    get().sendCardMessage(reviewerCardId, reReviewMessage)
    watchCard(reviewerCardId, () => {
      get()._onReviewCompleted(orchestratorId, phaseId)
    }, () => {
      get()._onReviewCompleted(orchestratorId, phaseId)
    })
  }
}

function destroyBrain(orchestratorId: string): void {
  const brain = brainInstances.get(orchestratorId)
  if (brain) {
    brain.destroy().catch(() => {})
    brainInstances.delete(orchestratorId)
  }
}

function scheduleWorkflowSave(get: () => OrbiterStore, orchestratorId: string): void {
  // Clear existing timer
  const existing = saveTimers.get(orchestratorId)
  if (existing) clearTimeout(existing)

  saveTimers.set(orchestratorId, setTimeout(() => {
    saveTimers.delete(orchestratorId)

    const orch = get().orchestrators[orchestratorId]
    if (!orch || !orch.projectId) return

    const project = get().projects[orch.projectId]
    if (!project?.path) return

    // Normalize status and clear card IDs for disk (same as session serialization)
    const normalizePhaseStatus = (s: PhaseDefinition['status']) =>
      (s === 'dev-running' || s === 'review-running' || s === 'retrying') ? 'pending' as const : s

    const normalizeOrchStatus = (s: OrchestratorEntry['status']) =>
      s === 'running' ? 'paused' as const
        : (s === 'analyzing' || s === 'strategy-review') ? 'idle' as const
        : (s === 'recovery-analyzing' || s === 'recovery-review') ? 'error' as const
        : s

    const data = {
      id: orch.workflowId,
      status: normalizeOrchStatus(orch.status),
      phases: orch.phases.map((p) => ({
        ...p,
        status: normalizePhaseStatus(p.status),
        devCardId: null,
        reviewerCardId: null,
        subAgents: (p.subAgents || []).map((sa) => ({ ...sa, devCardId: null, status: 'pending' as const })),
      })),
      rawPlan: orch.rawPlan,
      activityLog: orch.activityLog,
      config: orch.config,
      strategy: orch.strategy,
      brainCostUsd: orch.brainCostUsd,
      savedAt: Date.now(),
    }

    window.api.workflow.save(project.path, orch.workflowId, data).catch((err: Error) => {
      console.warn('[Orchestrator] Failed to save workflow:', err.message)
    })
  }, SAVE_DEBOUNCE_MS))
}

function cancelWorkflowSave(orchestratorId: string): void {
  const timer = saveTimers.get(orchestratorId)
  if (timer) {
    clearTimeout(timer)
    saveTimers.delete(orchestratorId)
  }
}

// ─── Fan-Out: Sub-Agent Spawning ───

function spawnSubAgentsForPhase(
  get: () => OrbiterStore,
  set: (fn: (s: OrbiterStore) => Partial<OrbiterStore>) => void,
  orchestratorId: string,
  phaseId: string,
  retryFeedback?: string,
): void {
  const state = get()
  const orch = state.orchestrators[orchestratorId]
  if (!orch) return

  const phase = orch.phases.find((p) => p.id === phaseId)
  if (!phase || phase.subAgents.length === 0) return

  const project = orch.projectId ? state.projects[orch.projectId] : null
  const projectPath = project?.path || '~'

  // On retry, reset sub-agent statuses and unwatch old cards
  if (retryFeedback) {
    for (const sa of phase.subAgents) {
      if (sa.devCardId) unwatchCard(sa.devCardId)
    }
  }

  // Mark phase as dev-running and reset sub-agents to pending
  set((s) => {
    const freshOrch = s.orchestrators[orchestratorId]
    if (!freshOrch) return s
    return updateOrch(s, orchestratorId, {
      phases: freshOrch.phases.map((p) =>
        p.id === phaseId
          ? {
              ...p,
              status: 'dev-running' as const,
              startedAt: retryFeedback ? p.startedAt : Date.now(),
              subAgents: p.subAgents.map((sa) => ({ ...sa, status: 'pending' as const, devCardId: null, devCostUsd: 0 })),
            }
          : p
      ),
      activityLog: [
        ...freshOrch.activityLog,
        logEntry(
          'phase-started',
          retryFeedback
            ? `Phase "${phase.title}" retrying (${phase.subAgents.length} parallel agents)`
            : `Phase "${phase.title}" started (${phase.subAgents.length} parallel agents)`,
          phaseId,
        ),
      ],
    })
  })

  for (let i = 0; i < phase.subAgents.length; i++) {
    const subAgent = phase.subAgents[i]

    const template: AgentTemplate = {
      id: `orch-dev-${subAgent.id}`,
      name: `Dev: ${phase.title} [${i + 1}/${phase.subAgents.length}]`,
      icon: '\u{1F528}',
      model: phase.agentModel || orch.config.devModel,
      systemPrompt: '',
      tools: ['Read', 'Edit', 'Write', 'Bash', 'Glob', 'Grep'],
      permissionMode: 'acceptEdits',
      isBuiltIn: false,
      category: 'Coding',
      description: `Sub-agent ${i + 1}: ${subAgent.description}`,
      maxTurns: 50,
    }

    const devPrompt = buildSubAgentDevPrompt(phase, subAgent, orch.rawPlan, projectPath, retryFeedback)

    // Offset sub-agent cards vertically below existing orchestrator children
    const basePos = getSpawnPosition(orch, phase.index, false, get().cards)
    const spawnPos = { x: basePos.x, y: basePos.y + i * COLLAPSED_ROW_HEIGHT }

    const wireUpSubAgentCard = (cardId: string) => {
      set((s) => {
        const freshOrch = s.orchestrators[orchestratorId]
        if (!freshOrch) return s
        const card = s.cards[cardId]
        return {
          orchestrators: {
            ...s.orchestrators,
            [orchestratorId]: {
              ...freshOrch,
              phases: freshOrch.phases.map((p) =>
                p.id === phaseId
                  ? {
                      ...p,
                      subAgents: p.subAgents.map((sa) =>
                        sa.id === subAgent.id ? { ...sa, devCardId: cardId, status: 'running' as const } : sa
                      ),
                    }
                  : p
              ),
              activityLog: [
                ...freshOrch.activityLog,
                logEntry('subagent-spawned', `Sub-agent ${subAgent.id} spawned (${cardId})`, phaseId),
              ],
            },
          },
          connections: [...s.connections, {
            source: orchestratorId,
            target: cardId,
            toolUseId: `orch-subagent-${subAgent.id}`,
          }],
          ...(card ? { cards: { ...s.cards, [cardId]: { ...card, position: spawnPos, spawnCollapsed: true } } } : {}),
        }
      })
      scheduleWorkflowSave(get, orchestratorId)
    }

    if (orch.config.engineType === 'cli') {
      const contextFilename = `phase-${phase.index}-sub-${i}.md`
      window.api.workflow.writeContext(projectPath, orch.workflowId, contextFilename, devPrompt).then(() => {
        const cliPrompt = `Read .orbiter/workflows/${orch.workflowId}/${contextFilename} and implement it. When done, summarize what you changed.`
        get().spawnCliFromTemplate(template, orch.projectId ?? undefined, cliPrompt, {
          silent: true,
          onCreated: (cardId) => {
            wireUpSubAgentCard(cardId)
            watchCard(cardId, () => {
              get()._onSubAgentCompleted(orchestratorId, phaseId, subAgent.id)
            }, () => {
              get()._onSubAgentCompleted(orchestratorId, phaseId, subAgent.id)
            })
          },
        })
      }).catch((err: Error) => {
        console.error('[Orchestrator] Failed to write CLI sub-agent context:', err.message)
      })
    } else {
      const cardId = get().spawnAgentCard(template, orch.projectId ?? undefined, { silent: true })
      wireUpSubAgentCard(cardId)

      watchCardReady(cardId, () => {
        get().sendCardMessage(cardId, devPrompt)
        watchCard(cardId, () => {
          get()._onSubAgentCompleted(orchestratorId, phaseId, subAgent.id)
        }, () => {
          get()._onSubAgentCompleted(orchestratorId, phaseId, subAgent.id)
        })
      })
    }
  }
}

// ─── Monolith Mode: Child Orchestrator Spawning ───

function spawnChildOrchestrator(
  get: () => OrbiterStore,
  set: (fn: (s: OrbiterStore) => Partial<OrbiterStore>) => void,
  parentOrchId: string,
  subPlanId: string,
): void {
  const parentOrch = get().orchestrators[parentOrchId]
  if (!parentOrch) return

  const subPlan = parentOrch.subPlans.find((sp) => sp.id === subPlanId)
  if (!subPlan) return

  // Create child orchestrator
  const childId = get().createOrchestrator(undefined, parentOrch.projectId ?? undefined)
  const childOrch = get().orchestrators[childId]
  if (!childOrch) return

  // Configure child: inherit parent's engine type, share brain via parent reference
  set((s) => {
    const freshParent = s.orchestrators[parentOrchId]
    const freshChild = s.orchestrators[childId]
    if (!freshParent || !freshChild) return s

    // Build child strategy from sub-plan phases
    const childStrategy = {
      phases: subPlan.phases,
      parallelGroups: [],
      agentManifest: {
        brainModel: parentOrch.config.model,
        brainCount: 0, // shares parent brain
        devModel: parentOrch.config.devModel,
        devCount: subPlan.phases.length,
        reviewModel: parentOrch.config.reviewModel,
        reviewCount: parentOrch.config.reviewEnabled ? subPlan.phases.length : 0,
        maxConcurrentAgents: parentOrch.config.maxParallelSubPlans,
      },
      costEstimate: { brainCostUsd: 0, devCostRange: { low: 0, high: 0 }, reviewCostRange: { low: 0, high: 0 }, totalCostRange: { low: 0, high: 0 }, breakdown: [] },
      timeEstimate: { estimatedMinutes: 0, parallelGroupEstimates: [] },
      brainReasoning: `Sub-plan of monolith workflow: ${subPlan.title}`,
    }

    return {
      orchestrators: {
        ...s.orchestrators,
        [parentOrchId]: {
          ...freshParent,
          subPlans: freshParent.subPlans.map((sp) =>
            sp.id === subPlanId ? { ...sp, childOrchestratorId: childId, status: 'running' as SubPlanDefinition['status'] } : sp
          ),
          activityLog: [
            ...freshParent.activityLog,
            logEntry('subplan-started', `Sub-plan "${subPlan.title}" started → ${childId}`, null),
          ],
        },
        [childId]: {
          ...freshChild,
          label: `Sub: ${subPlan.title}`,
          status: 'strategy-review', // skip configuring — child inherits parent config
          parentOrchestratorId: parentOrchId,
          config: {
            ...parentOrch.config,
            autoApproveStrategy: true, // child auto-approves (parent already approved)
          },
          rawPlan: subPlan.description,
          strategy: childStrategy,
          visible: true,
        },
      },
      connections: [...s.connections, {
        source: parentOrchId,
        target: childId,
        toolUseId: `orch-subplan-${subPlanId}`,
      }],
    }
  })

  // Register watcher for child completion
  watchOrchestrator(childId, () => {
    get()._onChildOrchestratorCompleted(parentOrchId, subPlanId)
  })

  // Auto-approve child strategy and start workflow
  get().approveStrategy(childId)
}
