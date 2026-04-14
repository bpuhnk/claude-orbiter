// ─── Workflow Engine — Pure Functions ───

import type { PhaseDefinition, SubAgentDefinition, ReviewVerdict, ExecutionStrategy, StrategyPhase } from '../../../shared/orchestrator-types'
import type { ConversationMessage } from '../../../shared/types'

// ─── Plan Parsing ───

interface ParsedPhase {
  id: string
  index: number
  title: string
  description: string
  files: string[]
  dependsOn: string[]
  maxRetries: number
}

const PHASE_HEADING = /^#{1,3}\s*(?:phase|step)\s+(\d+)[:\s—\-–]?\s*(.*)/i
const FILE_PATH = /[`"]([^`"]*\/[^`"]+\.\w+)[`"]/g
const SRC_PATH = /(?:^|\s)((?:src|lib|app|packages)\/\S+\.\w+)/g

export function parsePlanToPhases(rawPlan: string, defaultMaxRetries = 2): ParsedPhase[] {
  const lines = rawPlan.split('\n')
  const phases: ParsedPhase[] = []
  let current: { title: string; bodyLines: string[]; index: number } | null = null

  for (const line of lines) {
    const match = line.match(PHASE_HEADING)
    if (match) {
      if (current) {
        phases.push(buildPhase(current, phases.length, defaultMaxRetries))
      }
      current = { title: match[2].trim() || `Phase ${match[1]}`, bodyLines: [], index: parseInt(match[1], 10) }
    } else if (current) {
      current.bodyLines.push(line)
    }
  }

  if (current) {
    phases.push(buildPhase(current, phases.length, defaultMaxRetries))
  }

  if (phases.length === 0) {
    return [{
      id: 'phase-0',
      index: 0,
      title: 'Full Implementation',
      description: rawPlan.trim(),
      files: extractFiles(rawPlan),
      dependsOn: [],
      maxRetries: defaultMaxRetries,
    }]
  }

  return phases
}

function buildPhase(
  raw: { title: string; bodyLines: string[]; index: number },
  arrayIndex: number,
  defaultMaxRetries: number,
): ParsedPhase {
  const description = raw.bodyLines.join('\n').trim()
  const id = `phase-${arrayIndex}`
  return {
    id,
    index: arrayIndex,
    title: raw.title,
    description,
    files: extractFiles(description),
    dependsOn: arrayIndex > 0 ? [`phase-${arrayIndex - 1}`] : [],
    maxRetries: defaultMaxRetries,
  }
}

export function extractFiles(text: string): string[] {
  const files = new Set<string>()
  for (const m of text.matchAll(FILE_PATH)) files.add(m[1])
  for (const m of text.matchAll(SRC_PATH)) files.add(m[1])
  return [...files]
}

// ─── Phase Navigation ───

export function getNextPhase(phases: PhaseDefinition[]): PhaseDefinition | null {
  return phases.find((p) => {
    if (p.status !== 'pending') return false
    return p.dependsOn.every((depId) => {
      const dep = phases.find((d) => d.id === depId)
      return dep?.status === 'done'
    })
  }) ?? null
}

export function getReadyPhases(phases: PhaseDefinition[]): PhaseDefinition[] {
  return phases.filter((p) => {
    if (p.status !== 'pending') return false
    return p.dependsOn.every((depId) => {
      const dep = phases.find((d) => d.id === depId)
      return dep?.status === 'done' || dep?.status === 'skipped'
    })
  })
}

export function isWorkflowComplete(phases: PhaseDefinition[]): boolean {
  return phases.length > 0 && phases.every((p) => p.status === 'done' || p.status === 'skipped')
}

export function hasWorkflowError(phases: PhaseDefinition[]): boolean {
  return phases.some((p) => p.status === 'error') && !phases.some((p) =>
    p.status === 'dev-running' || p.status === 'review-running' || p.status === 'retrying'
  )
}

// ─── Prompt Building ───

export function buildDevPrompt(
  phase: PhaseDefinition,
  rawPlan: string,
  projectPath: string,
  retryFeedback?: string,
): string {
  const parts: string[] = [
    `You are implementing Phase ${phase.index + 1}: "${phase.title}" of a multi-phase plan.`,
    '',
    '## Your Task',
    phase.description,
  ]

  if (phase.files.length > 0) {
    parts.push('', '## Key Files', ...phase.files.map((f) => `- \`${f}\``))
  }

  parts.push(
    '',
    '## Full Plan (for context)',
    rawPlan,
    '',
    `## Working Directory: ${projectPath}`,
  )

  if (retryFeedback) {
    parts.push(
      '',
      '## IMPORTANT: Previous Attempt Failed Review',
      'A reviewer found issues with the previous implementation. Fix these specific problems:',
      retryFeedback,
    )
  }

  parts.push(
    '',
    '## Instructions',
    '- Implement ONLY the work described in your phase — do not implement other phases.',
    '- When done, summarize what files you changed and what you did.',
  )

  return parts.join('\n')
}

export function buildRetryMessage(
  retryFeedback: string,
  retryCount: number,
  maxRetries: number,
): string {
  const parts: string[] = [
    `## Review Failed — Retry ${retryCount}/${maxRetries}`,
    '',
    'Your previous implementation was reviewed and rejected. Fix the following issues:',
    '',
    retryFeedback,
    '',
    '## Instructions',
    '- Fix ONLY the issues identified above.',
    '- Do not redo work that was already correct.',
    '- When done, summarize what you changed.',
  ]
  return parts.join('\n')
}

export function buildReviewPrompt(
  phase: PhaseDefinition,
  devMessages: ConversationMessage[],
): string {
  const modifiedFiles = extractModifiedFiles(devMessages)
  const devSummary = extractLastAssistantText(devMessages)

  const parts: string[] = [
    `You are reviewing the implementation of Phase ${phase.index + 1}: "${phase.title}".`,
    '',
    '## Phase Requirements',
    phase.description,
  ]

  if (modifiedFiles.length > 0) {
    parts.push('', '## Files Modified by Developer', ...modifiedFiles.map((f) => `- \`${f}\``))
  }

  if (devSummary) {
    parts.push('', '## Developer Summary', devSummary)
  }

  parts.push(
    '',
    '## Review Instructions',
    '1. Read the modified files to verify correctness.',
    '2. Check that the implementation matches the phase requirements.',
    '3. Look for bugs, missing edge cases, or incomplete implementation.',
    '4. Provide your verdict in this exact format:',
    '',
    '   `VERDICT: PASS` — if the implementation is correct and complete.',
    '   `VERDICT: FAIL` — if there are issues. List each issue clearly.',
    '',
    'You MUST include exactly one VERDICT line in your response.',
  )

  return parts.join('\n')
}

// ─── Fan-Out Sub-Agent Prompts ───

export function buildSubAgentDevPrompt(
  phase: PhaseDefinition,
  subAgent: SubAgentDefinition,
  rawPlan: string,
  projectPath: string,
  retryFeedback?: string,
): string {
  const otherAgents = phase.subAgents.filter((sa) => sa.id !== subAgent.id)
  const parts: string[] = [
    `You are implementing a portion of Phase ${phase.index + 1}: "${phase.title}" of a multi-phase plan.`,
    '',
    '## Your Task',
    subAgent.description,
    '',
    '## Your Assigned Files',
    'You are responsible for ONLY these files:',
    ...subAgent.files.map((f) => `- \`${f}\``),
  ]

  if (otherAgents.length > 0) {
    parts.push(
      '',
      '## Other Agents Working in Parallel',
      'Other agents are handling the remaining files for this phase. Do NOT modify their files:',
      ...otherAgents.flatMap((oa) => [
        `- Agent "${oa.id}": ${oa.files.map((f) => `\`${f}\``).join(', ')}`,
      ]),
    )
  }

  parts.push(
    '',
    '## Full Phase Description',
    phase.description,
    '',
    '## Full Plan (for context)',
    rawPlan,
    '',
    `## Working Directory: ${projectPath}`,
  )

  if (retryFeedback) {
    parts.push(
      '',
      '## IMPORTANT: Previous Attempt Failed Review',
      'A reviewer found issues with your implementation. Fix these specific problems:',
      retryFeedback,
    )
  }

  parts.push(
    '',
    '## Instructions',
    '- Implement ONLY the work for your assigned files — do not touch other agents\' files.',
    '- When done, summarize what files you changed and what you did.',
  )

  return parts.join('\n')
}

export function buildFanOutReviewPrompt(
  phase: PhaseDefinition,
  subAgentMessages: { subAgent: SubAgentDefinition; messages: ConversationMessage[] }[],
): string {
  const parts: string[] = [
    `You are reviewing the implementation of Phase ${phase.index + 1}: "${phase.title}".`,
    `This phase was implemented by ${subAgentMessages.length} parallel agents, each owning a subset of files.`,
    '',
    '## Phase Requirements',
    phase.description,
  ]

  for (const { subAgent, messages } of subAgentMessages) {
    const modifiedFiles = extractModifiedFiles(messages)
    const devSummary = extractLastAssistantText(messages)

    parts.push(
      '',
      `## Agent: ${subAgent.id}`,
      `**Assigned files:** ${subAgent.files.map((f) => `\`${f}\``).join(', ')}`,
      `**Task:** ${subAgent.description}`,
    )

    if (modifiedFiles.length > 0) {
      parts.push('', '**Files Modified:**', ...modifiedFiles.map((f) => `- \`${f}\``))
    }

    if (devSummary) {
      parts.push('', '**Developer Summary:**', devSummary)
    }
  }

  parts.push(
    '',
    '## Review Instructions',
    '1. Read ALL modified files from ALL agents to verify correctness.',
    '2. Check that each agent\'s implementation matches the phase requirements.',
    '3. **Critically: check for integration issues between agents** — conflicting imports, incompatible interfaces, missing cross-references.',
    '4. Look for bugs, missing edge cases, or incomplete implementation.',
    '5. Provide your verdict in this exact format:',
    '',
    '   `VERDICT: PASS` — if the implementation is correct and complete.',
    '   `VERDICT: FAIL` — if there are issues. List each issue clearly, specifying which agent\'s files are affected.',
    '',
    'You MUST include exactly one VERDICT line in your response.',
  )

  return parts.join('\n')
}

export function buildReReviewMessage(
  phase: PhaseDefinition,
  devMessages: ConversationMessage[],
  retryCount: number,
): string {
  const modifiedFiles = extractModifiedFiles(devMessages)
  const devSummary = extractLastAssistantText(devMessages)

  const parts: string[] = [
    `## Re-Review Required — Retry ${retryCount}`,
    '',
    'The developer has revised their implementation based on your previous feedback.',
    'Please re-review the changes.',
  ]

  if (modifiedFiles.length > 0) {
    parts.push('', '## Files Modified', ...modifiedFiles.map((f) => `- \`${f}\``))
  }

  if (devSummary) {
    parts.push('', '## Developer Summary of Changes', devSummary)
  }

  parts.push(
    '',
    '## Instructions',
    '1. Re-read the modified files to verify the issues were fixed.',
    '2. Check that no new issues were introduced.',
    '3. Provide your verdict: `VERDICT: PASS` or `VERDICT: FAIL`.',
  )

  return parts.join('\n')
}

// ─── Review Verdict Parsing ───

const VERDICT_PASS = /verdict:\s*pass/i
const VERDICT_FAIL = /verdict:\s*fail/i
const LGTM_PATTERN = /\bLGTM\b|looks?\s+good\s+to\s+me/i
const APPROVED_PATTERN = /\bAPPROVED\b/i

export function parseReviewVerdict(reviewerMessages: ConversationMessage[]): ReviewVerdict {
  const text = extractLastAssistantText(reviewerMessages)
  if (!text) return 'pass-with-notes'

  if (VERDICT_FAIL.test(text)) return 'fail'
  if (VERDICT_PASS.test(text)) return 'pass'
  if (LGTM_PATTERN.test(text)) return 'pass'
  if (APPROVED_PATTERN.test(text)) return 'pass'

  return 'pass-with-notes'
}

export function extractReviewFeedback(reviewerMessages: ConversationMessage[]): string {
  return extractLastAssistantText(reviewerMessages) || 'No specific feedback provided.'
}

// ─── Helpers ───

export function extractLastAssistantText(messages: ConversationMessage[]): string | null {
  for (let i = messages.length - 1; i >= 0; i--) {
    if (messages[i].role === 'assistant') {
      const textParts = messages[i].content
        .filter((c): c is { type: 'text'; text: string } => c.type === 'text')
        .map((c) => c.text)
      if (textParts.length > 0) return textParts.join('\n')
    }
  }
  return null
}

/** Concatenate all assistant text blocks across all messages (for JSON block search). */
export function extractAllAssistantText(messages: ConversationMessage[]): string {
  const parts: string[] = []
  for (const msg of messages) {
    if (msg.role !== 'assistant') continue
    for (const block of msg.content) {
      if (block.type === 'text') parts.push((block as { text: string }).text)
    }
  }
  return parts.join('\n\n')
}

function extractModifiedFiles(messages: ConversationMessage[]): string[] {
  const files = new Set<string>()
  for (const msg of messages) {
    if (msg.role !== 'assistant') continue
    for (const block of msg.content) {
      if (block.type === 'tool_use' && (block.name === 'Write' || block.name === 'Edit')) {
        const filePath = (block.input as { file_path?: string }).file_path
        if (filePath) files.add(filePath)
      }
    }
  }
  return [...files]
}

// ─── Strategy Conversion ───

export function convertStrategyToPhases(strategy: ExecutionStrategy, defaultMaxRetries: number): PhaseDefinition[] {
  return strategy.phases.map((sp: StrategyPhase) => ({
    id: sp.id,
    index: sp.index,
    title: sp.title,
    description: sp.description,
    files: sp.files,
    dependsOn: sp.dependsOn,
    status: 'pending' as const,
    devCardId: null,
    reviewerCardId: null,
    retryCount: 0,
    maxRetries: sp.maxRetries ?? defaultMaxRetries,
    reviewVerdict: null,
    startedAt: null,
    completedAt: null,
    parallelGroup: sp.parallelGroup,
    agentModel: sp.agentModel,
    successCriteria: sp.successCriteria || '',
    devCostUsd: 0,
    reviewCostUsd: 0,
    subAgents: (sp.subAgents ?? []).map((sa, si) => ({
      id: `${sp.id}-sub-${si}`,
      files: sa.files,
      description: sa.description,
      devCardId: null,
      status: 'pending' as const,
      devCostUsd: 0,
    })),
  }))
}
