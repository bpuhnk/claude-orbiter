// ─── Orchestrator Brain ───
// Engine-agnostic brain abstraction for the orchestrator.
// The brain is a visible ClaudeCard on canvas (SDK or CLI), connected to the orchestrator with an edge.

import type { AgentTemplate } from '../../../shared/agent-template-types'
import type {
  ExecutionStrategy,
  OrchestratorConfig,
  OrchestratorEntry,
  PhaseDefinition,
  RecoveryStrategy,
} from '../../../shared/orchestrator-types'
import type { OrbiterStore } from '../orbiter-store-types'
import { watchCard, watchCardReady } from './orchestrator-watcher'
import { extractLastAssistantText, extractAllAssistantText } from './workflow-engine'

// ─── Interface ───

export interface OrchestratorBrain {
  cardId: string
  invoke(prompt: string, onProgress?: (description: string) => void): Promise<string>
  destroy(): Promise<void>
}

// ─── Brain Factory ───

export async function createBrain(
  get: () => OrbiterStore,
  config: OrchestratorConfig,
  orchId: string,
  projectId: string | undefined,
  initialPrompt?: string,
): Promise<OrchestratorBrain> {
  // Load system prompt from skill file
  const systemSkill = await window.api.loadSkill('orchestrator-system')
  const systemPrompt = systemSkill?.body || ''

  const brainTools = ['Read', 'Glob', 'Grep']
  const brainTemplate: AgentTemplate = {
    id: `orch-brain-${orchId}`,
    name: 'Brain: Orchestrator',
    icon: '\u{1F9E0}',
    model: config.model,
    systemPrompt,
    tools: brainTools,
    permissionMode: 'default',
    isBuiltIn: false,
    category: 'Analysis',
    description: 'Orchestrator brain — coordinates multi-agent workflow',
    maxTurns: 50,
    // Restrict CLI to only these tools so it never prompts for Bash/Write/Edit
    // (the brain is non-interactive — permission prompts would hang forever)
    extraArgs: ['--tools', brainTools.join(',')],
  }

  if (config.engineType === 'cli') {
    return createCliBrain(get, brainTemplate, projectId, initialPrompt)
  }
  return createSdkBrain(get, brainTemplate, projectId)
}

// ─── SDK Brain ───

async function createSdkBrain(
  get: () => OrbiterStore,
  template: AgentTemplate,
  projectId: string | undefined,
): Promise<OrchestratorBrain> {
  const cardId = get().spawnAgentCard(template, projectId, { silent: true })

  let ready = false

  return {
    cardId,
    async invoke(prompt: string, onProgress?: (description: string) => void): Promise<string> {
      if (!ready) {
        const card = get().cards[cardId]
        if (card && (card.status === 'idle' || card.status === 'error')) {
          ready = true
        } else {
          await new Promise<void>((resolve) => watchCardReady(cardId, () => { ready = true; resolve() }))
        }
      }
      return new Promise<string>((resolve) => {
        let lastDesc = ''

        // Poll for activity changes to report progress
        const progressInterval = onProgress ? setInterval(() => {
          const card = get().cards[cardId]
          if (!card) return
          const desc = extractProgressDescription(card, get)
          if (desc && desc !== lastDesc) {
            lastDesc = desc
            onProgress(desc)
          }
        }, 1000) : null

        watchCard(cardId, () => {
          if (progressInterval) clearInterval(progressInterval)
          const card = get().cards[cardId]
          resolve(extractLastAssistantText(card?.messages || []) || '')
        }, () => {
          if (progressInterval) clearInterval(progressInterval)
          const card = get().cards[cardId]
          const text = extractLastAssistantText(card?.messages || [])
          reject(new Error(text || 'Brain agent errored'))
        })
        get().sendCardMessage(cardId, prompt)
      })
    },
    async destroy(): Promise<void> {
      get().dismissCard(cardId)
    },
  }
}

// ─── CLI Brain ───

function createCliBrain(
  get: () => OrbiterStore,
  template: AgentTemplate,
  projectId: string | undefined,
  initialPrompt?: string,
): Promise<OrchestratorBrain> {
  // If initialPrompt provided, CLI starts working on first turn — don't re-send
  let firstTurnHandled = !!initialPrompt

  return new Promise<OrchestratorBrain>((resolve) => {
    get().spawnCliFromTemplate(template, projectId, initialPrompt, { silent: true, onCreated: (cardId) => {
      resolve({
        cardId,
        async invoke(prompt: string, onProgress?: (description: string) => void): Promise<string> {
          return new Promise<string>((resolveInvoke, rejectInvoke) => {
            let lastDesc = ''

            const progressInterval = onProgress ? setInterval(() => {
              const card = get().cards[cardId]
              if (!card) return
              const desc = extractProgressDescription(card, get)
              if (desc && desc !== lastDesc) {
                lastDesc = desc
                onProgress(desc)
              }
            }, 1000) : null

            watchCard(cardId, () => {
              if (progressInterval) clearInterval(progressInterval)
              const card = get().cards[cardId]
              resolveInvoke(extractLastAssistantText(card?.messages || []) || '')
            }, () => {
              if (progressInterval) clearInterval(progressInterval)
              const card = get().cards[cardId]
              const text = extractLastAssistantText(card?.messages || [])
              rejectInvoke(new Error(text || 'Brain agent errored'))
            })

            if (firstTurnHandled) {
              // CLI already running with initialPrompt — just watch for completion
              firstTurnHandled = false
            } else {
              get().sendCardMessage(cardId, prompt)
            }
          })
        },
        async destroy(): Promise<void> {
          get().dismissCard(cardId)
        },
      })
    }})
  })
}

// ─── Progress Extraction ───

function extractProgressDescription(
  card: import('../../../shared/types').CardState,
  getStore?: () => OrbiterStore,
): string | null {
  // If the brain has active child cards (sub-agents), read progress from them
  if (getStore && card.childCardIds && card.childCardIds.length > 0) {
    const store = getStore()
    for (let i = card.childCardIds.length - 1; i >= 0; i--) {
      const child = store.cards[card.childCardIds[i]]
      if (child && child.status === 'running') {
        const childDesc = describeCardActivity(child)
        if (childDesc) return childDesc
      }
    }
  }

  return describeCardActivity(card)
}

function describeCardActivity(card: { currentToolUse?: { name: string; input?: Record<string, unknown> } | null; messages: import('../../../shared/types').ConversationMessage[]; streamingText?: string }): string | null {
  // Check current tool use first (most immediate)
  if (card.currentToolUse) {
    const tool = card.currentToolUse
    const input = tool.input || {}
    if (tool.name === 'Read') return `Reading ${shortenPath(input.file_path as string) || 'file'}...`
    if (tool.name === 'Glob') return `Searching for ${(input.pattern as string) || 'files'}...`
    if (tool.name === 'Grep') return `Searching for "${(input.pattern as string) || '...'}"...`
    if (tool.name === 'Bash') return `Running command...`
    if (tool.name === 'Agent') return `Sub-agent exploring...`
    return `Using ${tool.name}...`
  }

  // Check last assistant message for tool_use blocks
  for (let i = card.messages.length - 1; i >= 0; i--) {
    const msg = card.messages[i]
    if (msg.role === 'assistant') {
      for (let j = msg.content.length - 1; j >= 0; j--) {
        const block = msg.content[j]
        if (block.type === 'tool_use') {
          const input = (block.input || {}) as Record<string, unknown>
          if (block.name === 'Read') return `Read ${shortenPath(input.file_path as string) || 'file'}`
          if (block.name === 'Glob') return `Found files matching ${input.pattern || '...'}`
          if (block.name === 'Grep') return `Searched for "${input.pattern || '...'}"`
          if (block.name === 'Agent') return `Sub-agent completed`
          return `Used ${block.name}`
        }
        if (block.type === 'text' && (block as { text: string }).text) {
          const text = (block as { text: string }).text
          return text.length > 80 ? text.slice(0, 80) + '...' : text
        }
      }
      break
    }
  }

  return null
}

function shortenPath(path: string | undefined): string | undefined {
  if (!path) return undefined
  const parts = path.split('/')
  return parts.length > 2 ? parts.slice(-2).join('/') : path
}

// Note: Brain card positioning + edge creation happens in orchestrator-slice (needs set())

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
