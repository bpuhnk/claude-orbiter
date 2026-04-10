// ─── Orchestrator Slice ───

import type { StateCreator } from 'zustand'
import type { OrbiterStore, OrchestratorSlice } from '../orbiter-store-types'
import type { AgentTemplate } from '../../../shared/agent-template-types'
import type {
  OrchestratorEntry,
  PhaseDefinition,
  ActivityLogEntry,
} from '../../../shared/orchestrator-types'
import { DEFAULT_ORCHESTRATOR_CONFIG } from '../../../shared/orchestrator-types'
import { registerCardType } from '../card-registry'
import { getRightmostEdge, NODE_GAP, incrementCardCounter } from '../lib/position'
import {
  parsePlanToPhases,
  getReadyPhases,
  isWorkflowComplete,
  hasWorkflowError,
  buildDevPrompt,
  buildRetryMessage,
  buildReviewPrompt,
  buildReReviewMessage,
  parseReviewVerdict,
  extractReviewFeedback,
  convertStrategyToPhases,
} from '../lib/workflow-engine'
import { watchCard, watchCardReady, unwatchCard } from '../lib/orchestrator-watcher'
import {
  createBrain,
  buildIngestPlanPrompt,
  ingestPlan,
  generateFixInstructions,
  handleEscalation,
  generateWorkflowSummary,
  type OrchestratorBrain,
} from '../lib/orchestrator-llm'
import { estimateCost, estimateTime } from '../lib/cost-estimator'
import { OrchestratorCard } from '../../components/Card/OrchestratorCard'

// Active brain instances — keyed by orchestratorId
const brainInstances = new Map<string, OrchestratorBrain>()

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

// ─── Helpers ───

function logEntry(
  type: ActivityLogEntry['type'],
  message: string,
  phaseId: string | null = null,
  details?: string,
): ActivityLogEntry {
  return {
    id: `log-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    timestamp: Date.now(),
    type,
    phaseId,
    message,
    details,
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

function getSpawnPosition(
  orch: OrchestratorEntry,
  phaseIndex: number,
  isReviewer: boolean,
): { x: number; y: number } {
  const COLLAPSED_ROW_HEIGHT = 52 // 44px header + 8px gap
  const baseX = (orch.position?.x ?? 100) + 460
  const reviewerOffset = isReviewer ? 420 : 0
  const y = (orch.position?.y ?? 100) + phaseIndex * COLLAPSED_ROW_HEIGHT
  return { x: baseX + reviewerOffset, y }
}

// ─── Slice ───

export const createOrchestratorSlice: StateCreator<OrbiterStore, [], [], OrchestratorSlice> = (set, get) => ({
  orchestrators: {},

  createOrchestrator: (plannerCardId, projectId) => {
    const id = `orchestrator-${incrementCardCounter()}`
    const state = get()

    let position: { x: number; y: number }
    if (plannerCardId) {
      const plannerCard = state.cards[plannerCardId]
      position = plannerCard?.position
        ? { x: plannerCard.position.x + 460, y: plannerCard.position.y }
        : { x: 200, y: 100 }
    } else {
      const edge = getRightmostEdge(state)
      position = edge ? { x: edge.x + NODE_GAP, y: edge.y } : { x: 100, y: 100 }
    }

    const resolvedProjectId = projectId
      || (plannerCardId ? state.cards[plannerCardId]?.parentCardId : null)
      || null
    const project = resolvedProjectId ? state.projects[resolvedProjectId] : null
    const plannerCard = plannerCardId ? state.cards[plannerCardId] : null
    const inheritedEngineType = plannerCard?.engineType === 'cli' ? 'cli' as const : 'sdk' as const

    const entry: OrchestratorEntry = {
      id,
      label: 'Orchestrator',
      plannerCardId: plannerCardId ?? null,
      projectId: resolvedProjectId,
      status: 'waiting-for-plan',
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

  dismissOrchestrator: (id) => {
    const state = get()
    const orch = state.orchestrators[id]
    if (!orch) return

    // Collect all child card IDs (dev + reviewer agents, brain)
    const childCardIds = new Set<string>()
    for (const phase of orch.phases) {
      if (phase.devCardId) { childCardIds.add(phase.devCardId); unwatchCard(phase.devCardId) }
      if (phase.reviewerCardId) { childCardIds.add(phase.reviewerCardId); unwatchCard(phase.reviewerCardId) }
    }
    if (orch.brainCardId) childCardIds.add(orch.brainCardId)

    // Destroy brain if active and cancel pending save
    destroyBrain(id)
    cancelWorkflowSave(id)

    // Dismiss all child cards (stop processes, clean up SDK engines)
    for (const cardId of childCardIds) {
      const card = state.cards[cardId]
      if (!card) continue
      if (card.engineType === 'sdk' && card.engineId) {
        window.api.sdkDestroy(card.engineId).catch(() => {})
      } else if (card.processId && (card.status === 'running' || card.status === 'idle')) {
        window.api.stopClaude(card.processId)
      }
    }

    // Remove orchestrator, all child cards, and their connections
    const { [id]: _, ...remaining } = state.orchestrators
    const newCards = { ...state.cards }
    for (const cardId of childCardIds) delete newCards[cardId]

    set({
      orchestrators: remaining,
      cards: newCards,
      connections: state.connections.filter((c) =>
        c.source !== id && c.target !== id &&
        !childCardIds.has(c.source) && !childCardIds.has(c.target)
      ),
      ...(state.selectedCardId === id || childCardIds.has(state.selectedCardId ?? '') ? { selectedCardId: null } : {}),
    })
  },

  receivePlan: (orchestratorId, planText) => {
    const orch = get().orchestrators[orchestratorId]
    if (!orch) return

    // Set status to analyzing and store raw plan
    set((s) => updateOrch(s, orchestratorId, {
      status: 'analyzing',
      rawPlan: planText,
      activityLog: [
        ...orch.activityLog,
        logEntry('plan-received', `Plan received`),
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
        await window.api.workflow.writeContext(projectPath, orch.id, 'plan.md', planText)
      }
      return buildIngestPlanPrompt(orch.id, projectPath)
    })()

    setupPromise.then(async (initialPrompt) => {
      const brain = await createBrain(get, orch.config, orchestratorId, orch.projectId ?? undefined, initialPrompt)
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

      return ingestPlan(brain, initialPrompt, onActivity)
    })
      .then((strategy) => {
        if (!strategy) return // brain creation returned early (orchestrator dismissed)
        const freshOrch = get().orchestrators[orchestratorId]
        if (!freshOrch || freshOrch.status !== 'analyzing') return

        // Compute cost and time estimates
        const costEst = estimateCost(strategy)
        const timeEst = estimateTime(strategy)
        strategy.costEstimate = costEst
        strategy.timeEstimate = timeEst

        set((s) => updateOrch(s, orchestratorId, {
          strategy,
          status: freshOrch.config.autoApproveStrategy ? 'running' : 'strategy-review',
          activityLog: [
            ...freshOrch.activityLog,
            logEntry('brain-strategy', `Strategy: ${strategy.phases.length} phases, ${strategy.parallelGroups.length} parallel groups, ~$${costEst.totalCostUsd.toFixed(2)}`),
          ],
        }))

        scheduleWorkflowSave(get, orchestratorId)

        // Auto-approve if configured
        if (freshOrch.config.autoApproveStrategy) {
          get().approveStrategy(orchestratorId)
        }
      })
      .catch((err: Error) => {
        console.warn('[Orchestrator] Brain failed, falling back to mechanical parsing:', err.message)

        // Graceful fallback to regex parser
        const freshOrch = get().orchestrators[orchestratorId]
        if (!freshOrch) return

        const parsed = parsePlanToPhases(planText, freshOrch.config.maxRetries)
        const phases: PhaseDefinition[] = parsed.map((p, i) => ({
          ...p,
          status: 'pending' as const,
          devCardId: null,
          reviewerCardId: null,
          retryCount: 0,
          reviewVerdict: null,
          startedAt: null,
          completedAt: null,
          parallelGroup: i,
          agentModel: freshOrch.config.devModel,
          successCriteria: '',
          devCostUsd: 0,
          reviewCostUsd: 0,
        }))

        set((s) => updateOrch(s, orchestratorId, {
          status: 'idle',
          phases,
          activityLog: [
            ...freshOrch.activityLog,
            logEntry('error', `Brain failed: ${err.message}. Using mechanical plan parsing.`),
            logEntry('plan-received', `Fallback: ${phases.length} phase${phases.length === 1 ? '' : 's'} parsed`),
          ],
        }))
        scheduleWorkflowSave(get, orchestratorId)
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

  approveStrategy: (orchestratorId) => {
    const orch = get().orchestrators[orchestratorId]
    if (!orch || !orch.strategy) return

    const phases = convertStrategyToPhases(orch.strategy, orch.config.maxRetries)

    set((s) => {
      const orchUpdate = updateOrch(s, orchestratorId, {
        status: 'running',
        visible: true,
        phases,
        activityLog: [
          ...orch.activityLog,
          logEntry('strategy-approved', `Strategy approved — ${phases.length} phases, starting execution`),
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

    get()._advanceWorkflow(orchestratorId)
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
      const brain = brainInstances.get(orchestratorId)
      if (brain) {
        generateWorkflowSummary(brain, orch.phases, (text) => {
          const o = get().orchestrators[orchestratorId]
          if (o) set((s) => updateOrch(s, orchestratorId, {
            activityLog: [...o.activityLog, logEntry('brain-summary', text)],
          }))
        }).then((summary) => {
          const freshOrch = get().orchestrators[orchestratorId]
          if (!freshOrch) return
          set((s) => updateOrch(s, orchestratorId, {
            status: 'completed',
            activityLog: [
              ...freshOrch.activityLog,
              logEntry('brain-summary', summary),
              logEntry('workflow-completed', 'All phases completed successfully'),
            ],
          }))
          destroyBrain(orchestratorId)
          scheduleWorkflowSave(get, orchestratorId)
        }).catch(() => {
          // Brain summary failed — complete without it
          const freshOrch = get().orchestrators[orchestratorId]
          if (!freshOrch) return
          set((s) => updateOrch(s, orchestratorId, {
            status: 'completed',
            activityLog: [...freshOrch.activityLog, logEntry('workflow-completed', 'All phases completed successfully')],
          }))
          destroyBrain(orchestratorId)
          scheduleWorkflowSave(get, orchestratorId)
        })
      } else {
        set((s) => updateOrch(s, orchestratorId, {
          status: 'completed',
          activityLog: [...orch.activityLog, logEntry('workflow-completed', 'All phases completed successfully')],
        }))
        scheduleWorkflowSave(get, orchestratorId)
      }
      return
    }

    if (hasWorkflowError(orch.phases)) {
      set((s) => updateOrch(s, orchestratorId, {
        status: 'error',
        activityLog: [...orch.activityLog, logEntry('error', 'Workflow stopped due to phase errors')],
      }))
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
      set((s) => updateOrch(s, orchestratorId, {
        phases: updatePhase(freshOrch, phaseId, { status: 'done', completedAt: Date.now() }),
        activityLog: [...freshOrch.activityLog, logEntry('phase-completed', `Phase "${phase.title}" completed (review skipped)`, phaseId)],
      }))
      get()._advanceWorkflow(orchestratorId)
    }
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
        return updateOrch(s, orchestratorId, {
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
        })
      })
      scheduleWorkflowSave(get, orchestratorId)
      get()._advanceWorkflow(orchestratorId)
    } else {
      // Review failed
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
        const brain = brainInstances.get(orchestratorId)
        if (brain) {
          const project = orch.projectId ? state.projects[orch.projectId] : null
          generateFixInstructions(brain, phase, feedback, project?.path || '~', orch.workflowId, (text) => {
            const o = get().orchestrators[orchestratorId]
            if (o) set((s) => updateOrch(s, orchestratorId, {
              activityLog: [...o.activityLog, logEntry('brain-fix-generated', text, phaseId)],
            }))
          }).then((fixInstructions) => {
            retryDevForPhase(get, set, orchestratorId, phaseId, fixInstructions)
          }).catch(() => {
            // Brain failed — fall back to raw feedback
            retryDevForPhase(get, set, orchestratorId, phaseId, feedback)
          })
        } else {
          retryDevForPhase(get, set, orchestratorId, phaseId, feedback)
        }
      } else {
        set((s) => {
          const freshOrch = s.orchestrators[orchestratorId]
          if (!freshOrch) return s
          return updateOrch(s, orchestratorId, {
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
          })
        })

        // Use brain for escalation decision, fall back to pause
        const brain = brainInstances.get(orchestratorId)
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
              set((s) => updateOrch(s, orchestratorId, {
                phases: updatePhase(freshOrch, phaseId, { status: 'skipped' }),
                activityLog: [
                  ...freshOrch.activityLog,
                  logEntry('brain-escalation', `Brain: skip phase — ${decision.reason}`, phaseId),
                ],
              }))
              scheduleWorkflowSave(get, orchestratorId)
              get()._advanceWorkflow(orchestratorId)
            } else if (decision.action === 'abort') {
              set((s) => updateOrch(s, orchestratorId, {
                status: 'error',
                activityLog: [
                  ...freshOrch.activityLog,
                  logEntry('brain-escalation', `Brain: abort workflow — ${decision.reason}`, phaseId),
                ],
              }))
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
          }).catch(() => {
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

  const project = orch.projectId ? state.projects[orch.projectId] : null
  const projectPath = project?.path || '~'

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
  const spawnPos = getSpawnPosition(orch, phase.index, false)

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
    // Card dismissed or in unexpected state — fall back to spawning new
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
  if (!phase || !phase.devCardId) return

  const devCard = state.cards[phase.devCardId]
  if (!devCard) return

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

  const spawnPos = getSpawnPosition(orch, phase.index, true)
  const reviewPrompt = buildReviewPrompt(phase, devCard.messages)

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
        // Chain reviewer from dev card for lifecycle visualization (orch → dev → reviewer)
        connections: [...s.connections, {
          source: phase.devCardId!,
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
      })
    }).catch((err: Error) => {
      console.error('[Orchestrator] Failed to write CLI re-review context:', err.message)
      spawnReviewerForPhase(get, set, orchestratorId, phaseId)
    })
  } else {
    get().sendCardMessage(reviewerCardId, reReviewMessage)
    watchCard(reviewerCardId, () => {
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
        : s

    const data = {
      id: orch.workflowId,
      status: normalizeOrchStatus(orch.status),
      phases: orch.phases.map((p) => ({
        ...p,
        status: normalizePhaseStatus(p.status),
        devCardId: null,
        reviewerCardId: null,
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
