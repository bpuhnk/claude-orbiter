import { create } from 'zustand'
import type {
  HandoffConnection,
  HandoffQueueEntry,
  PipelineState,
  PipelineStep,
  HandoffMode,
} from '../../shared/handoff-types'
import {
  TEMPLATE_TRANSFORMS,
  detectArtifact,
  shouldExitLoop,
} from '../../shared/handoff-types'
import type { CardState, ConversationMessage } from '../../shared/types'

const MAX_FAN_OUT = 5

interface PipelineStore {
  connections: HandoffConnection[]
  queues: HandoffQueueEntry[]
  pipelines: PipelineState[]

  // Connection CRUD
  addConnection: (conn: Omit<HandoffConnection, 'id' | 'iterationCount' | 'status'>) => HandoffConnection
  removeConnection: (connectionId: string) => void
  getConnectionsFrom: (cardId: string) => HandoffConnection[]
  getConnectionsTo: (cardId: string) => HandoffConnection[]

  // Orchestration
  onCardCompleted: (cardId: string, cards: Record<string, CardState>) => Array<{ targetCardId: string; message: string }>
  manualHandoff: (sourceCardId: string, targetCardId: string, message: string, cards: Record<string, CardState>) => { targetCardId: string; message: string } | null
  cancelQueuedHandoff: (queueEntryId: string) => void
  dequeueFor: (cardId: string) => HandoffQueueEntry | null

  // Pipeline state
  getPipeline: (cardId: string) => PipelineState | null
  updatePipelineStep: (cardId: string, status: PipelineStep['status']) => void
}

let connectionCounter = 0
let queueCounter = 0

/**
 * Build a neutral context message from a card's conversation history.
 * Includes file artifacts and the most substantial output — no directives.
 * The destination card's system prompt determines what to do with it.
 */
function extractLastAssistantText(card: CardState): string {
  const messages = card.messages || []

  // Collect files written/edited during the session
  const writtenFiles = extractWrittenFiles(messages)
  // Find the most substantial assistant text (not a short conversational reply)
  const substantiveText = findMostSubstantiveText(messages)
  // Fall back to last assistant message
  const lastText = findLastAssistantText(messages)

  const parts: string[] = []

  if (writtenFiles.length > 0) {
    const fileList = writtenFiles.map((f) => `- ${f}`).join('\n')
    parts.push(`The following file(s) were produced:\n${fileList}`)
  }

  // Prefer the substantive text if it's meaningfully longer than the last message
  const output = substantiveText && substantiveText.length > (lastText.length * 1.5) && substantiveText.length > 200
    ? substantiveText
    : lastText

  if (output) {
    parts.push(`Output from the previous agent (${card.label || card.templateId || 'unknown'}):\n\n${output}`)
  }

  return parts.join('\n\n') || lastText
}

/** Scan all messages for Write/Edit tool_use blocks */
function extractWrittenFiles(messages: CardState['messages']): string[] {
  const files = new Set<string>()
  for (const msg of messages) {
    for (const block of msg.content) {
      if (block.type === 'tool_use' && (block.name === 'Write' || block.name === 'Edit')) {
        const filePath = (block.input as { file_path?: string }).file_path
        if (filePath) {
          files.add(filePath)
        }
      }
    }
  }
  return [...files]
}

/** Find the longest assistant text block (likely the main output, not small conversational replies) */
function findMostSubstantiveText(messages: CardState['messages']): string {
  let longest = ''
  for (const msg of messages) {
    if (msg.role !== 'assistant') continue
    for (const block of msg.content) {
      if (block.type === 'text' && block.text.length > longest.length) {
        longest = block.text
      }
    }
  }
  return longest
}

/** Get the text from the last assistant message */
function findLastAssistantText(messages: CardState['messages']): string {
  const lastAssistant = [...messages].reverse().find((m) => m.role === 'assistant')
  if (!lastAssistant) return ''
  return lastAssistant.content
    .filter((c) => c.type === 'text')
    .map((c) => (c as { text: string }).text)
    .join('\n\n')
}

function applyTransform(content: string, transformPrompt?: string): string {
  if (!transformPrompt) return content
  return transformPrompt.replace('{content}', content)
}

export const usePipelineStore = create<PipelineStore>((set, get) => ({
  connections: [],
  queues: [],
  pipelines: [],

  addConnection: (partial) => {
    const conn: HandoffConnection = {
      ...partial,
      id: `handoff-${++connectionCounter}`,
      iterationCount: 0,
      status: 'idle',
    }
    set((s) => ({ connections: [...s.connections, conn] }))

    // Build/update pipeline state
    rebuildPipelines(get)

    return conn
  },

  removeConnection: (connectionId) => {
    set((s) => ({
      connections: s.connections.filter((c) => c.id !== connectionId),
      queues: s.queues.filter((q) => q.connectionId !== connectionId),
    }))
    rebuildPipelines(get)
  },

  getConnectionsFrom: (cardId) => get().connections.filter((c) => c.sourceCardId === cardId),
  getConnectionsTo: (cardId) => get().connections.filter((c) => c.targetCardId === cardId),

  onCardCompleted: (cardId, cards) => {
    const state = get()
    const card = cards[cardId]
    if (!card) return []

    const outgoing = state.connections.filter(
      (c) => c.sourceCardId === cardId && (c.mode === 'auto-on-completion' || c.mode === 'auto-on-artifact')
    )
    if (outgoing.length === 0) return []

    const text = extractLastAssistantText(card)
    if (!text) return []

    // For auto-on-artifact, check if artifact matches
    const deliveries: Array<{ targetCardId: string; message: string }> = []
    let activeCount = 0

    for (const conn of outgoing) {
      if (conn.mode === 'auto-on-artifact') {
        const artifact = detectArtifact(text)
        if (!artifact) continue
      }

      // Feedback loop check
      if (conn.maxIterations && conn.iterationCount >= conn.maxIterations) {
        set((s) => ({
          connections: s.connections.map((c) =>
            c.id === conn.id ? { ...c, status: 'max-iterations' as const } : c
          ),
        }))
        continue
      }

      // Smart exit for feedback loops
      if (conn.iterationCount > 0 && shouldExitLoop(text)) {
        set((s) => ({
          connections: s.connections.map((c) =>
            c.id === conn.id ? { ...c, status: 'max-iterations' as const } : c
          ),
        }))
        continue
      }

      const transform = conn.transformPrompt || TEMPLATE_TRANSFORMS[card.templateId || '']
      const transformed = applyTransform(text, transform)

      const targetCard = cards[conn.targetCardId]
      if (!targetCard) continue

      const targetBusy = targetCard.status === 'running' || targetCard.status === 'spawning'

      if (targetBusy || activeCount >= MAX_FAN_OUT) {
        // Queue it
        const entry: HandoffQueueEntry = {
          id: `queue-${++queueCounter}`,
          connectionId: conn.id,
          message: text,
          transformedMessage: transformed,
          sourceCardId: cardId,
          targetCardId: conn.targetCardId,
          queuedAt: Date.now(),
          status: 'queued',
        }
        set((s) => ({
          queues: [...s.queues, entry],
          connections: s.connections.map((c) =>
            c.id === conn.id ? { ...c, status: 'queuing' as const } : c
          ),
        }))
      } else {
        // Deliver immediately
        activeCount++
        deliveries.push({ targetCardId: conn.targetCardId, message: transformed })

        // Update connection state
        set((s) => ({
          connections: s.connections.map((c) =>
            c.id === conn.id
              ? { ...c, status: 'delivered' as const, iterationCount: c.iterationCount + 1 }
              : c
          ),
        }))
      }
    }

    // Update pipeline
    get().updatePipelineStep(cardId, 'completed')

    return deliveries
  },

  manualHandoff: (sourceCardId, targetCardId, message, cards) => {
    const conn = get().connections.find(
      (c) => c.sourceCardId === sourceCardId && c.targetCardId === targetCardId
    )
    const sourceCard = cards[sourceCardId]
    const transform = conn?.transformPrompt || (sourceCard?.templateId ? TEMPLATE_TRANSFORMS[sourceCard.templateId] : undefined)
    const transformed = applyTransform(message, transform)

    return { targetCardId, message: transformed }
  },

  cancelQueuedHandoff: (queueEntryId) => {
    set((s) => {
      const entry = s.queues.find((q) => q.id === queueEntryId)
      return {
        queues: s.queues.filter((q) => q.id !== queueEntryId),
        connections: entry
          ? s.connections.map((c) =>
              c.id === entry.connectionId ? { ...c, status: 'idle' as const } : c
            )
          : s.connections,
      }
    })
  },

  dequeueFor: (cardId) => {
    const state = get()
    const entry = state.queues.find((q) => q.targetCardId === cardId && q.status === 'queued')
    if (!entry) return null

    set((s) => ({
      queues: s.queues.filter((q) => q.id !== entry.id),
      connections: s.connections.map((c) =>
        c.id === entry.connectionId
          ? { ...c, status: 'delivered' as const, iterationCount: c.iterationCount + 1 }
          : c
      ),
    }))

    return entry
  },

  getPipeline: (cardId) => {
    return get().pipelines.find((p) => p.steps.some((s) => s.cardId === cardId)) || null
  },

  updatePipelineStep: (cardId, status) => {
    set((s) => ({
      pipelines: s.pipelines.map((p) => ({
        ...p,
        steps: p.steps.map((step) =>
          step.cardId === cardId
            ? {
                ...step,
                status,
                startedAt: status === 'running' ? Date.now() : step.startedAt,
                completedAt: status === 'completed' ? Date.now() : step.completedAt,
              }
            : step
        ),
        currentStepIndex: (() => {
          const idx = p.steps.findIndex((step) => step.cardId === cardId)
          return status === 'running' && idx >= 0 ? idx : p.currentStepIndex
        })(),
        status: status === 'running' ? 'running' : p.status,
      })),
    }))
  },
}))

/** Rebuild pipeline state from connections */
function rebuildPipelines(get: () => PipelineStore): void {
  // TODO: trace chains from connections to build linear pipeline views
  // For now, pipelines are built on-demand from connections
}
