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
  | 'waiting-for-plan'
  | 'analyzing'
  | 'strategy-review'
  | 'running'
  | 'paused'
  | 'completed'
  | 'error'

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

export interface CostBreakdownEntry {
  label: string
  model: string
  estimatedInputTokens: number
  estimatedOutputTokens: number
  costUsd: number
}

export interface CostEstimate {
  brainCostUsd: number
  devCostUsd: number
  reviewCostUsd: number
  totalCostUsd: number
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
