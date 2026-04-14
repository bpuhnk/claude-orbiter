// ─── Orchestrator Card Types ───

export type PhaseStatus =
  | 'pending'
  | 'dev-running'
  | 'dev-complete'
  | 'review-running'
  | 'review-pass'
  | 'review-fail'
  | 'retrying'
  | 'done'
  | 'error'
  | 'skipped'

export type OrchestratorStatus =
  | 'idle'
  | 'configuring'
  | 'waiting-for-plan'
  | 'analyzing'
  | 'strategy-review'
  | 'running'
  | 'paused'
  | 'completed'
  | 'queued'
  | 'error'
  | 'recovery-analyzing'
  | 'recovery-review'

export type ReviewVerdict = 'pass' | 'fail' | 'pass-with-notes'

export interface SubAgentDefinition {
  id: string // e.g. "phase-0-sub-0"
  files: string[]
  description: string
  devCardId: string | null
  status: 'pending' | 'running' | 'complete' | 'error'
  devCostUsd: number
}

export interface PhaseDefinition {
  id: string
  index: number
  title: string
  description: string
  files: string[]
  dependsOn: string[]
  status: PhaseStatus
  devCardId: string | null
  reviewerCardId: string | null
  retryCount: number
  maxRetries: number
  reviewVerdict: ReviewVerdict | null
  startedAt: number | null
  completedAt: number | null
  parallelGroup: number
  agentModel: string
  successCriteria: string
  devCostUsd: number
  reviewCostUsd: number
  subAgents: SubAgentDefinition[]
}

export interface OrchestratorConfig {
  autoTrigger: boolean
  reviewEnabled: boolean
  maxRetries: number
  devModel: string
  reviewModel: string
  model: string
  autoApproveStrategy: boolean
  engineType: 'sdk' | 'cli'
  monolithMode: boolean
  maxParallelSubPlans: number
  autoCleanup: boolean
  useAgentTeams: boolean
}

export type ActivityLogEntryType =
  | 'plan-received'
  | 'phase-started'
  | 'dev-spawned'
  | 'dev-completed'
  | 'reviewer-spawned'
  | 'review-completed'
  | 'review-verdict'
  | 'retry'
  | 'phase-completed'
  | 'workflow-completed'
  | 'error'
  | 'brain-analyzing'
  | 'brain-strategy'
  | 'strategy-approved'
  | 'brain-decision'
  | 'brain-fix-generated'
  | 'brain-escalation'
  | 'brain-summary'
  | 'subagent-spawned'
  | 'subagent-completed'
  | 'subplan-started'
  | 'subplan-completed'
  | 'retry-from-error'
  | 'recovery-analyzing'
  | 'recovery-strategy'
  | 'brain-error'

export interface ActivityLogEntry {
  id: string
  timestamp: number
  type: ActivityLogEntryType
  phaseId: string | null
  message: string
  details?: string
}

export type SubPlanStatus = 'pending' | 'running' | 'completed' | 'error' | 'skipped'

export interface SubPlanDefinition {
  id: string
  title: string
  description: string
  dependsOn: string[]
  childOrchestratorId: string | null
  status: SubPlanStatus
  phases: StrategyPhase[]
}

export type ImportantIndicatorType =
  | 'database-migration'
  | 'api-key'
  | 'destructive-operation'
  | 'external-service'
  | 'breaking-change'

export interface ImportantIndicator {
  type: ImportantIndicatorType
  description: string
  severity: 'info' | 'warning' | 'critical'
}

export interface CompletedPhaseSummary {
  phaseId: string
  title: string
  status: 'done' | 'skipped'
  devCostUsd: number
  reviewCostUsd: number
}

export interface ErrorPhaseSummary {
  phaseId: string
  title: string
  retryCount: number
  maxRetries: number
  lastReviewFeedback: string | null
  escalationReason: string | null
}

export interface RecoveryStrategy {
  completedPhases: CompletedPhaseSummary[]
  errorContext: ErrorPhaseSummary[]
  recoveryPhases: StrategyPhase[]
  parallelGroups: ParallelGroup[]
  agentManifest: AgentManifest
  costEstimate: CostEstimate
  timeEstimate: TimeEstimate
  importantIndicators: ImportantIndicator[]
  brainReasoning: string
  costSpentSoFar: number
}

export interface OrchestratorEntry {
  id: string
  label: string
  plannerCardId: string | null
  projectId: string | null
  status: OrchestratorStatus
  phases: PhaseDefinition[]
  rawPlan: string
  activityLog: ActivityLogEntry[]
  config: OrchestratorConfig
  position?: { x: number; y: number }
  size?: { width: number; height: number }
  createdAt: number
  workflowId: string
  brainCardId: string | null
  strategy: ExecutionStrategy | null
  brainCostUsd: number
  visible: boolean
  subPlans: SubPlanDefinition[]
  parentOrchestratorId: string | null
  recoveryStrategy: RecoveryStrategy | null
  hiddenChildIds: string[]
}

export const DEFAULT_ORCHESTRATOR_CONFIG: OrchestratorConfig = {
  autoTrigger: false,
  reviewEnabled: true,
  maxRetries: 2,
  devModel: 'claude-sonnet-4-6',
  reviewModel: 'claude-haiku-4-5-20251001',
  model: 'claude-opus-4-6',
  autoApproveStrategy: false,
  engineType: 'sdk',
  monolithMode: false,
  maxParallelSubPlans: 2,
  autoCleanup: false,
  useAgentTeams: false,
}

// ─── Brain / Strategy Types ───

export interface StrategySubAgent {
  files: string[]
  description: string
}

export interface StrategyPhase {
  id: string
  index: number
  title: string
  description: string
  files: string[]
  dependsOn: string[]
  parallelGroup: number
  agentModel: string
  estimatedTokens: number
  successCriteria: string
  maxRetries: number
  subAgents?: StrategySubAgent[]
}

export interface ParallelGroup {
  groupIndex: number
  phaseIds: string[]
  description: string
}

export interface AgentManifest {
  brainModel: string
  brainCount: number
  devModel: string
  devCount: number
  reviewModel: string
  reviewCount: number
  maxConcurrentAgents: number
}

export interface CostRange {
  low: number   // optimistic: first-try success, 0.8x multiplier
  high: number  // pessimistic: max retries, 1.3x + retry overhead
}

export interface CostBreakdownEntry {
  label: string
  model: string
  estimatedInputTokens: number
  estimatedOutputTokens: number
  costRange: CostRange
}

export interface CostEstimate {
  brainCostUsd: number
  devCostRange: CostRange
  reviewCostRange: CostRange
  totalCostRange: CostRange
  breakdown: CostBreakdownEntry[]
}

export interface TimeEstimate {
  estimatedMinutes: number
  parallelGroupEstimates: { groupIndex: number; estimatedMinutes: number }[]
}

export interface SubPlanStrategy {
  id: string
  title: string
  description: string
  dependsOn: string[]
  phases: StrategyPhase[]
  parallelGroups: ParallelGroup[]
}

export interface ExecutionStrategy {
  phases: StrategyPhase[]
  parallelGroups: ParallelGroup[]
  agentManifest: AgentManifest
  costEstimate: CostEstimate
  timeEstimate: TimeEstimate
  brainReasoning: string
  subPlans?: SubPlanStrategy[]
}

// ─── Plan Queue Types ───

export type PlanQueueEntryStatus = 'queued' | 'ready' | 'stale' | 'active' | 'completed'

export interface PlanQueueEntry {
  id: string
  orchestratorId: string
  plannerCardId: string
  projectId: string
  status: PlanQueueEntryStatus
  position: number
  fileManifest: string[]
  stalenessReport: {
    conflictingFiles: string[]
    changedFiles: string[]
  } | null
  queuedAt: number
  gitRef: string | null
}

export interface PlanQueueCardEntry {
  id: string
  projectId: string
  position?: { x: number; y: number }
  size?: { width: number; height: number }
}

// ─── Skills Types ───

export interface SkillFile {
  name: string
  description: string
  version: string
  role: string
  tags: string[]
  body: string
  source: 'global' | 'project'
}
