// ─── Orchestrator Brain ───
// Engine-agnostic brain abstraction for the orchestrator.
// The brain is a visible ClaudeCard on canvas (SDK or CLI), connected to the orchestrator with an edge.

import type { AgentTemplate } from '../../../shared/agent-template-types'
import type {
  ExecutionStrategy,
  OrchestratorConfig,
  PhaseDefinition,
} from '../../../shared/orchestrator-types'
import type { OrbiterStore } from '../orbiter-store-types'
import { watchCard, watchCardReady } from './orchestrator-watcher'
import { extractLastAssistantText } from './workflow-engine'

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

  const brainTemplate: AgentTemplate = {
    id: `orch-brain-${orchId}`,
    name: 'Brain: Orchestrator',
    icon: '\u{1F9E0}',
    model: config.model,
    systemPrompt,
    tools: ['Read', 'Glob', 'Grep'],
    permissionMode: 'default',
    isBuiltIn: false,
    category: 'Analysis',
    description: 'Orchestrator brain — coordinates multi-agent workflow',
    maxTurns: 50,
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
          return new Promise<string>((resolveInvoke) => {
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
): Promise<ExecutionStrategy> {
  onActivity?.('Brain analyzing plan...')
  // For CLI: the brain was spawned with initialPrompt, so invoke() just sends
  // For SDK: invoke() sends the prompt to the engine
  const response = await brain.invoke(initialPrompt, onActivity)
  onActivity?.('Brain produced execution strategy')

  return parseStrategyFromResponse(response)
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

// ─── Response Parsers ───

function parseStrategyFromResponse(response: string): ExecutionStrategy {
  const jsonMatch = response.match(/```json\s*([\s\S]*?)```/)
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
    costEstimate: { brainCostUsd: 0, devCostUsd: 0, reviewCostUsd: 0, totalCostUsd: 0, breakdown: [] },
    timeEstimate: { estimatedMinutes: 0, parallelGroupEstimates: [] },
    brainReasoning: parsed.brainReasoning || '',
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
