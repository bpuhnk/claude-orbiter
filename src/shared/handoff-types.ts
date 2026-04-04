export interface HandoffConnection {
  id: string
  sourceCardId: string
  targetCardId: string
  mode: HandoffMode
  transformPrompt?: string
  maxIterations?: number
  iterationCount: number
  status: HandoffStatus
}

export type HandoffMode =
  | 'manual'
  | 'auto-on-completion'
  | 'auto-on-artifact'

export type HandoffStatus =
  | 'idle'
  | 'waiting'
  | 'delivering'
  | 'queuing'
  | 'delivered'
  | 'cancelled'
  | 'max-iterations'

export interface HandoffQueueEntry {
  id: string
  connectionId: string
  message: string
  transformedMessage: string
  sourceCardId: string
  targetCardId: string
  queuedAt: number
  status: 'queued' | 'delivering' | 'cancelled'
}

export interface PipelineState {
  id: string
  name: string
  steps: PipelineStep[]
  currentStepIndex: number
  status: 'idle' | 'running' | 'completed' | 'error' | 'paused'
  startedAt?: number
  completedAt?: number
}

export interface PipelineStep {
  cardId: string
  cardName: string
  cardIcon: string
  status: 'pending' | 'running' | 'completed' | 'error' | 'queuing' | 'skipped'
  startedAt?: number
  completedAt?: number
  iterationInfo?: {
    current: number
    max: number
  }
}

export type ArtifactType = 'plan' | 'review' | 'test-results' | 'error-analysis' | 'documentation'

export const ARTIFACT_PATTERNS: Record<ArtifactType, RegExp[]> = {
  plan: [/## (Implementation )?Plan/i, /### Step \d/i, /## Phase \d/i],
  review: [/## (Code )?Review/i, /### Findings/i, /severity:\s*(critical|high|medium|low)/i],
  'test-results': [/Tests?\s+(passed|failed)/i, /\d+ passing.*\d+ failing/i],
  'error-analysis': [/## Root Cause/i, /### Diagnosis/i],
  documentation: [/^#\s+/m],
}

export const TEMPLATE_TRANSFORMS: Record<string, string> = {
  planner: 'Implement the following plan step by step:\n\n{content}',
  reviewer: 'Address the following review findings:\n\n{content}',
  'security-auditor': 'Fix the following security issues in order of severity:\n\n{content}',
  debugger: 'The root cause has been identified. Fix the following issue:\n\n{content}',
  'test-writer': 'The following tests were written. Review and verify they pass:\n\n{content}',
  researcher: 'Based on the following research, proceed with implementation:\n\n{content}',
}

export const LOOP_EXIT_PATTERNS = [
  /REVIEW APPROVED/i,
  /all issues.*resolved/i,
  /no (remaining|outstanding) issues/i,
  /LGTM/i,
]

export function detectArtifact(text: string): ArtifactType | null {
  for (const [type, patterns] of Object.entries(ARTIFACT_PATTERNS)) {
    if (patterns.some((p) => p.test(text))) return type as ArtifactType
  }
  return null
}

export function shouldExitLoop(message: string): boolean {
  return LOOP_EXIT_PATTERNS.some((p) => p.test(message))
}
