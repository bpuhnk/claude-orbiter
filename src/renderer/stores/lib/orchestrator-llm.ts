// ─── Orchestrator Brain ───
// Orchestrator-specific brain functions. Generic brain infrastructure lives in brain-factory.ts.

import type {
  ExecutionStrategy,
  OrchestratorConfig,
  OrchestratorEntry,
  PhaseDefinition,
  RecoveryStrategy,
} from '../../../shared/orchestrator-types'
import type { OrbiterStore } from '../orbiter-store-types'
import { extractLastAssistantText, extractAllAssistantText } from './workflow-engine'

// Re-export Brain as OrchestratorBrain for backward compatibility
export type { Brain as OrchestratorBrain } from './brain-factory'
import { createBrain as createGenericBrain, type Brain } from './brain-factory'

type OrchestratorBrain = Brain

// ─── Orchestrator Brain Factory ───

export async function createBrain(
  get: () => OrbiterStore,
  config: OrchestratorConfig,
  orchId: string,
  projectId: string | undefined,
  initialPrompt?: string,
  position?: { x: number; y: number },
): Promise<Brain> {
  return createGenericBrain(get, {
    model: config.model,
    engineType: config.engineType,
    skillName: 'orchestrator-system',
    tools: ['Read', 'Glob', 'Grep'],
    brainLabel: 'Brain: Orchestrator',
    brainDescription: 'Orchestrator brain — coordinates multi-agent workflow',
    position,
  }, orchId, projectId, initialPrompt)
}

// ─── Decision Point Functions ───

export async function buildIngestPlanPrompt(
  workflowId: string,
  projectPath: string,
  monolithMode = false,
): Promise<string> {
  const planFilePath = `.orbiter/workflows/${workflowId}/plan.md`
  const skillFilePath = `.orbiter/workflows/${workflowId}/plan-ingestion-skill.md`

  // Write the skill instructions to the workflow directory so the brain can read them
  const skillName = monolithMode ? 'plan-ingestion-monolith' : 'plan-ingestion'
  const skill = await window.api.loadSkill(skillName, projectPath)
  if (skill?.body) {
    await window.api.workflow.writeContext(projectPath, workflowId, 'plan-ingestion-skill.md', skill.body)
  }

  const taskDescription = monolithMode
    ? `Analyze the implementation plan and decompose it into independent sub-plans for hierarchical orchestration.`
    : `Analyze the implementation plan and produce an ExecutionStrategy.`

  return [
    taskDescription,
    '',
    `1. Read the plan at \`${planFilePath}\``,
    `2. Read the instructions at \`${skillFilePath}\` for the expected output format`,
    `3. Use Glob, Grep, and Read to explore the codebase and understand the current state`,
    `4. Produce your ${monolithMode ? 'hierarchical ' : ''}ExecutionStrategy JSON as described in the instructions`,
    '',
    `Project path: ${projectPath}`,
  ].join('\n')
}

export async function ingestPlan(
  brain: OrchestratorBrain,
  initialPrompt: string,
  onActivity?: (text: string) => void,
  getStore?: () => OrbiterStore,
): Promise<ExecutionStrategy> {
  onActivity?.('Brain analyzing plan...')
  // For CLI: the brain was spawned with initialPrompt, so invoke() just sends
  // For SDK: invoke() sends the prompt to the engine
  const response = await brain.invoke(initialPrompt, onActivity)

  try {
    return parseStrategyFromResponse(response)
  } catch (err) {
    // JSON not in last message — search all brain card messages
    if (getStore) {
      const card = getStore().cards[brain.cardId]
      if (card) {
        const allText = extractAllAssistantText(card.messages)
        const strategy = parseStrategyFromResponse(allText)
        onActivity?.('Brain produced execution strategy (found in earlier message)')
        return strategy
      }
    }
    throw err
  }
}

export async function generateFixInstructions(
  brain: OrchestratorBrain,
  phase: PhaseDefinition,
  reviewFeedback: string,
  projectPath: string,
  workflowId: string,
  onActivity?: (text: string) => void,
): Promise<string> {
  // Write review feedback to a context file
  const feedbackFile = `phase-${phase.index}-fix-context.md`
  const feedbackContent = [
    `# Fix Required: ${phase.title}`,
    '',
    `## Phase Description`,
    phase.description,
    '',
    `## Files: ${phase.files.join(', ')}`,
    `## Success Criteria: ${phase.successCriteria}`,
    `## Retry: attempt ${phase.retryCount + 1} of ${phase.maxRetries}`,
    '',
    `## Review Feedback`,
    reviewFeedback,
  ].join('\n')
  await window.api.workflow.writeContext(projectPath, workflowId, feedbackFile, feedbackContent)

  const prompt = [
    `A dev agent's implementation of phase "${phase.title}" was rejected by the reviewer.`,
    `Read the review feedback and context at \`.orbiter/workflows/${workflowId}/${feedbackFile}\`.`,
    `Examine the affected files (${phase.files.slice(0, 5).join(', ')}) to understand the current state.`,
    `Produce clear, actionable fix instructions for the next dev attempt.`,
  ].join('\n')

  onActivity?.(`Brain generating fix instructions for "${phase.title}"...`)
  const response = await brain.invoke(prompt, onActivity)
  onActivity?.(`Brain produced fix instructions for "${phase.title}"`)

  return response
}

export async function handleEscalation(
  brain: OrchestratorBrain,
  phase: PhaseDefinition,
  reviewHistory: string,
  workflowId: string,
  projectPath: string,
  onActivity?: (text: string) => void,
): Promise<{ action: 'skip' | 'pause' | 'abort'; reason: string }> {
  // Write escalation context to file
  const escalationFile = `phase-${phase.index}-escalation.md`
  const escalationContent = [
    `# Escalation: ${phase.title}`,
    '',
    `## Phase Description`,
    phase.description,
    '',
    `## Files: ${phase.files.join(', ')}`,
    `## Attempts: ${phase.retryCount} / ${phase.maxRetries}`,
    '',
    `## Review History`,
    reviewHistory,
  ].join('\n')
  await window.api.workflow.writeContext(projectPath, workflowId, escalationFile, escalationContent)

  const prompt = [
    `Phase "${phase.title}" has failed review and exhausted all ${phase.maxRetries} retry attempts.`,
    `Read the escalation context at \`.orbiter/workflows/${workflowId}/${escalationFile}\`.`,
    `Decide: skip this phase, pause for human intervention, or abort the workflow.`,
    `Respond with a JSON block: \`{ "action": "skip"|"pause"|"abort", "reason": "..." }\``,
  ].join('\n')

  onActivity?.(`Brain deciding escalation for "${phase.title}"...`)
  const response = await brain.invoke(prompt, onActivity)
  onActivity?.(`Brain escalation decision for "${phase.title}"`)

  return parseEscalationFromResponse(response)
}

export async function generateWorkflowSummary(
  brain: OrchestratorBrain,
  phases: PhaseDefinition[],
  onActivity?: (text: string) => void,
): Promise<string> {
  const phaseList = phases.map((p) =>
    `- Phase ${p.index + 1}: "${p.title}" — ${p.status}${p.reviewVerdict ? ` (review: ${p.reviewVerdict})` : ''}`
  ).join('\n')

  const prompt = [
    `The workflow is complete. Summarize the results:`,
    '',
    phaseList,
    '',
    `Provide: overall result, key changes, any issues, and recommendations. Keep it concise (10-20 lines).`,
  ].join('\n')

  onActivity?.('Brain generating workflow summary...')
  const response = await brain.invoke(prompt)
  onActivity?.('Brain produced workflow summary')

  return response
}

// ─── Recovery Functions ───

export async function buildRecoveryPrompt(
  orch: OrchestratorEntry,
  projectPath: string,
): Promise<string> {
  const workflowId = orch.workflowId
  const skillFilePath = `.orbiter/workflows/${workflowId}/recovery-skill.md`
  const contextFilePath = `.orbiter/workflows/${workflowId}/recovery-context.md`

  // Write the recovery skill instructions
  const skill = await window.api.loadSkill('recovery-plan-ingestion', projectPath)
  if (skill?.body) {
    await window.api.workflow.writeContext(projectPath, workflowId, 'recovery-skill.md', skill.body)
  }

  // Build recovery context file
  const completedPhases = orch.phases.filter((p) => p.status === 'done' || p.status === 'skipped')
  const erroredPhases = orch.phases.filter((p) => p.status === 'error')
  const pendingPhases = orch.phases.filter((p) => p.status === 'pending')

  const contextLines: string[] = [
    `# Recovery Context`,
    '',
    `## Original Plan`,
    orch.rawPlan ? orch.rawPlan.slice(0, 2000) : '(no raw plan available)',
    '',
    `## Completed Phases (${completedPhases.length})`,
  ]

  for (const p of completedPhases) {
    contextLines.push(`- **${p.title}** (${p.id}): ${p.status}, files: ${p.files.join(', ')}, dev cost: $${p.devCostUsd.toFixed(3)}, review cost: $${p.reviewCostUsd.toFixed(3)}`)
  }

  contextLines.push('', `## Errored Phases (${erroredPhases.length})`)
  for (const p of erroredPhases) {
    contextLines.push(`- **${p.title}** (${p.id}): retries ${p.retryCount}/${p.maxRetries}, files: ${p.files.join(', ')}`)
    contextLines.push(`  - See \`failure-log.md\` for detailed review feedback`)
    contextLines.push(`  - Baseline manifest: \`phase-${p.index}-baseline.manifest.json\``)
    contextLines.push(`  - Failure manifest: \`phase-${p.index}-failure.manifest.json\``)
    contextLines.push(`  - Content snapshots: \`snapshots/phase-${p.index}/\``)
  }

  contextLines.push('', `## Pending Phases (${pendingPhases.length})`)
  for (const p of pendingPhases) {
    contextLines.push(`- **${p.title}** (${p.id}): files: ${p.files.join(', ')}`)
  }

  contextLines.push('', `## Original Strategy Summary`)
  if (orch.strategy) {
    contextLines.push(`Phases: ${orch.strategy.phases.length}, Groups: ${orch.strategy.parallelGroups.length}`)
    contextLines.push(`Brain reasoning: ${orch.strategy.brainReasoning.slice(0, 500)}`)
  }

  await window.api.workflow.writeContext(projectPath, workflowId, 'recovery-context.md', contextLines.join('\n'))

  return [
    `Analyze a failed workflow and produce a RecoveryStrategy.`,
    '',
    `1. Read the recovery context at \`${contextFilePath}\``,
    `2. Read the detailed instructions at \`${skillFilePath}\``,
    `3. Read \`.orbiter/workflows/${workflowId}/failure-log.md\` for failure history`,
    `4. Use Glob, Grep, and Read to explore the codebase and understand the current state`,
    `5. Produce your RecoveryStrategy JSON (see required format below)`,
    '',
    `Project path: ${projectPath}`,
    '',
    'IMPORTANT: After your analysis, your FINAL response MUST end with a fenced JSON code block (triple-backtick json) containing this structure:',
    '',
    '  Required top-level keys: completedPhases, errorContext, recoveryPhases, parallelGroups, agentManifest, importantIndicators, brainReasoning',
    '  - completedPhases: array of { phaseId, title, status ("done"|"skipped"), devCostUsd, reviewCostUsd }',
    '  - errorContext: array of { phaseId, title, retryCount, maxRetries, lastReviewFeedback, escalationReason }',
    '  - recoveryPhases: array of { id ("recovery-phase-N"), index, title, description, files, dependsOn, parallelGroup, agentModel, estimatedTokens, successCriteria, maxRetries }',
    '  - parallelGroups: array of { groupIndex, phaseIds, description }',
    '  - agentManifest: { brainModel, brainCount, devModel, devCount, reviewModel, reviewCount, maxConcurrentAgents }',
    '  - importantIndicators: array of { type, description, severity } (type: "database-migration"|"api-key"|"destructive-operation"|"external-service"|"breaking-change"; severity: "info"|"warning"|"critical")',
    '  - brainReasoning: string explaining recovery decisions',
    '',
    '  Use agentModel "claude-sonnet-4-6" for dev, "claude-haiku-4-5-20251001" for review.',
    '  Recovery phase IDs must be "recovery-phase-0", "recovery-phase-1", etc.',
  ].join('\n')
}

export async function generateRecoveryStrategy(
  brain: OrchestratorBrain,
  prompt: string,
  onActivity?: (text: string) => void,
  getStore?: () => OrbiterStore,
): Promise<RecoveryStrategy> {
  onActivity?.('Brain analyzing failed workflow...')
  const response = await brain.invoke(prompt, onActivity)

  try {
    const recovery = parseRecoveryFromResponse(response)
    onActivity?.('Brain produced recovery strategy')
    return recovery
  } catch (err) {
    // JSON not in last message — search all brain card messages
    if (getStore) {
      const card = getStore().cards[brain.cardId]
      if (card) {
        const allText = extractAllAssistantText(card.messages)
        const recovery = parseRecoveryFromResponse(allText)
        onActivity?.('Brain produced recovery strategy (found in earlier message)')
        return recovery
      }
    }
    throw err
  }
}

// ─── Response Parsers ───

function parseStrategyFromResponse(response: string): ExecutionStrategy {
  const jsonMatch = response.match(/```json\s*([\s\S]*?)```/) || response.match(/```\s*(\{[\s\S]*?\})\s*```/)
  if (!jsonMatch) {
    throw new Error('Brain response did not contain a JSON code block')
  }

  const parsed = JSON.parse(jsonMatch[1])

  // Validate required fields
  if (!parsed.phases || !Array.isArray(parsed.phases)) {
    throw new Error('Strategy missing phases array')
  }
  if (parsed.phases.length === 0) {
    throw new Error('Strategy has 0 phases — brain produced an empty plan')
  }
  if (!parsed.parallelGroups || !Array.isArray(parsed.parallelGroups)) {
    throw new Error('Strategy missing parallelGroups array')
  }
  if (!parsed.agentManifest) {
    throw new Error('Strategy missing agentManifest')
  }

  return {
    phases: parsed.phases,
    parallelGroups: parsed.parallelGroups,
    agentManifest: parsed.agentManifest,
    costEstimate: { brainCostUsd: 0, devCostRange: { low: 0, high: 0 }, reviewCostRange: { low: 0, high: 0 }, totalCostRange: { low: 0, high: 0 }, breakdown: [] },
    timeEstimate: { estimatedMinutes: 0, parallelGroupEstimates: [] },
    brainReasoning: parsed.brainReasoning || '',
  }
}

function parseRecoveryFromResponse(response: string): RecoveryStrategy {
  // Try ```json first, then bare ``` with JSON content
  const jsonMatch = response.match(/```json\s*([\s\S]*?)```/) || response.match(/```\s*(\{[\s\S]*?\})\s*```/)
  if (!jsonMatch) {
    throw new Error('Brain response did not contain a JSON code block')
  }

  const parsed = JSON.parse(jsonMatch[1])

  if (!parsed.recoveryPhases || !Array.isArray(parsed.recoveryPhases)) {
    throw new Error('Recovery strategy missing recoveryPhases array')
  }
  if (parsed.recoveryPhases.length === 0) {
    throw new Error('Recovery strategy has 0 recovery phases')
  }

  return {
    completedPhases: parsed.completedPhases || [],
    errorContext: parsed.errorContext || [],
    recoveryPhases: parsed.recoveryPhases,
    parallelGroups: parsed.parallelGroups || [],
    agentManifest: parsed.agentManifest || {
      brainModel: 'claude-opus-4-6',
      brainCount: 1,
      devModel: 'claude-sonnet-4-6',
      devCount: parsed.recoveryPhases.length,
      reviewModel: 'claude-haiku-4-5-20251001',
      reviewCount: parsed.recoveryPhases.length,
      maxConcurrentAgents: 2,
    },
    costEstimate: { brainCostUsd: 0, devCostRange: { low: 0, high: 0 }, reviewCostRange: { low: 0, high: 0 }, totalCostRange: { low: 0, high: 0 }, breakdown: [] },
    timeEstimate: { estimatedMinutes: 0, parallelGroupEstimates: [] },
    importantIndicators: parsed.importantIndicators || [],
    brainReasoning: parsed.brainReasoning || '',
    costSpentSoFar: 0,
  }
}

function parseEscalationFromResponse(response: string): { action: 'skip' | 'pause' | 'abort'; reason: string } {
  const jsonMatch = response.match(/```json\s*([\s\S]*?)```/)
  if (jsonMatch) {
    try {
      const parsed = JSON.parse(jsonMatch[1])
      const action = parsed.action
      if (action === 'skip' || action === 'pause' || action === 'abort') {
        return { action, reason: parsed.reason || '' }
      }
    } catch { /* fall through */ }
  }

  // Default to pause if parsing fails
  return { action: 'pause', reason: 'Could not parse brain escalation response' }
}
