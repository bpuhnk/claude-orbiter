// ─── Auditor Card Types ───

import type { CostRange, CostBreakdownEntry } from './orchestrator-types'

// ─── Enums / Unions ───

export type AuditType =
  | 'security'
  | 'performance'
  | 'architecture'
  | 'code-quality'
  | 'test-coverage'
  | 'dependency'
  | 'accessibility'

export type AuditorStatus =
  | 'idle'
  | 'configuring'
  | 'estimating'
  | 'auditing'
  | 'findings-review'
  | 'planning'
  | 'plan-review'
  | 'executing'
  | 'completed'
  | 'error'

export type FindingSeverity = 'critical' | 'high' | 'medium' | 'low' | 'info'

export type FindingTriage = 'selected' | 'acknowledged' | 'dismissed' | 'pending'

// ─── Findings ───

export interface AuditFinding {
  id: string
  severity: FindingSeverity
  category: string              // sub-category within audit type (e.g. 'xss', 'sql-injection')
  title: string
  description: string
  file: string
  line: number | null
  endLine: number | null
  recommendation: string
  partitionId: string           // which scan agent found this
  deduplicatedFrom?: string[]   // IDs of merged duplicate findings
  triageStatus: FindingTriage
  remediationCostEstimate: CostRange | null
}

// ─── Partitions ───

export interface AuditPartition {
  id: string                    // e.g. 'partition-0'
  directories: string[]         // e.g. ['src/renderer/components']
  fileCount: number
  lineCount: number
  agentCardId: string | null
  status: 'pending' | 'running' | 'complete' | 'error'
  findings: AuditFinding[]
  costUsd: number
}

// ─── Cost Estimation ───

export interface AuditCostEstimate {
  heuristicEstimate: CostRange
  preScanEstimate: CostRange | null
  estimateMethod: 'heuristic' | 'pre-scan'
  breakdown: CostBreakdownEntry[]
}

// ─── Configuration ───

export interface AuditConfig {
  auditType: AuditType
  scanModel: string
  brainModel: string
  engineType: 'sdk' | 'cli'
  maxParallelAgents: number
  skipEstimate: boolean
  includePatterns: string[]
  excludePatterns: string[]
}

export const DEFAULT_AUDITOR_CONFIG: AuditConfig = {
  auditType: 'security',
  scanModel: 'claude-haiku-4-5-20251001',
  brainModel: 'claude-sonnet-4-6',
  engineType: 'sdk',
  maxParallelAgents: 4,
  skipEstimate: false,
  includePatterns: ['**/*'],
  excludePatterns: ['node_modules/**', '.git/**', 'dist/**', 'build/**', '*.lock'],
}

// ─── Plan ───

export interface AuditPlan {
  markdown: string
  selectedFindingIds: string[]
  estimatedCost: CostRange
}

// ─── Activity Log ───

export type AuditorActivityLogEntryType =
  | 'audit-started'
  | 'partition-created'
  | 'scan-agent-spawned'
  | 'scan-agent-completed'
  | 'findings-aggregated'
  | 'finding-triaged'
  | 'plan-generated'
  | 'orchestrator-created'
  | 'orchestrator-completed'
  | 'error'
  | 'brain-analyzing'
  | 'exported'

export interface AuditorActivityLogEntry {
  id: string
  timestamp: number
  type: AuditorActivityLogEntryType
  partitionId: string | null
  message: string
  details?: string
}

// ─── Main Entry ───

export interface AuditorEntry {
  id: string
  label: string
  projectId: string
  auditType: AuditType
  status: AuditorStatus
  config: AuditConfig
  partitions: AuditPartition[]
  allFindings: AuditFinding[]
  activityLog: AuditorActivityLogEntry[]
  costEstimate: AuditCostEstimate | null
  plan: AuditPlan | null
  orchestratorId: string | null
  brainCardId: string | null
  brainCostUsd: number
  previousAuditId: string | null
  position?: { x: number; y: number }
  size?: { width: number; height: number }
  createdAt: number
  completedAt: number | null
  errorMessage: string | null
}

// ─── Audit Type Metadata ───

export interface AuditTypeMeta {
  label: string
  icon: string
  description: string
  skillName: string
}

export const AUDIT_TYPE_META: Record<AuditType, AuditTypeMeta> = {
  'security':       { label: 'Security',       icon: '\u{1F6E1}\uFE0F', description: 'Vulnerabilities, injection, auth issues',         skillName: 'audit-security' },
  'performance':    { label: 'Performance',    icon: '\u26A1',          description: 'Bottlenecks, memory leaks, slow paths',          skillName: 'audit-performance' },
  'architecture':   { label: 'Architecture',   icon: '\u{1F3D7}\uFE0F', description: 'Coupling, layering, pattern violations',          skillName: 'audit-architecture' },
  'code-quality':   { label: 'Code Quality',   icon: '\u2728',          description: 'Complexity, duplication, dead code',              skillName: 'audit-code-quality' },
  'test-coverage':  { label: 'Test Coverage',  icon: '\u{1F9EA}',       description: 'Untested paths, missing edge cases',             skillName: 'audit-test-coverage' },
  'dependency':     { label: 'Dependency',     icon: '\u{1F4E6}',       description: 'Outdated, vulnerable, or unused deps',           skillName: 'audit-dependency' },
  'accessibility':  { label: 'Accessibility',  icon: '\u267F',          description: 'WCAG violations, missing ARIA, contrast',        skillName: 'audit-accessibility' },
}

// ─── Finding Diff (for re-audit) ───

export interface FindingsDiff {
  fixed: AuditFinding[]
  new: AuditFinding[]
  unchanged: AuditFinding[]
}
