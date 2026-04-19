// ─── Brain Factory ───
// Engine-agnostic brain abstraction shared by orchestrator and auditor.
// The brain is a visible ClaudeCard on canvas (SDK or CLI), connected to its owner with an edge.

import type { AgentTemplate } from '../../../shared/agent-template-types'
import type { OrbiterStore } from '../orbiter-store-types'
import { watchCard, watchCardReady } from './orchestrator-watcher'
import { extractLastAssistantText } from './workflow-engine'

// ─── Interface ───

export interface BrainConfig {
  model: string
  engineType: 'sdk' | 'cli'
  skillName: string        // e.g. 'orchestrator-system' or 'auditor-system'
  tools: string[]          // e.g. ['Read', 'Glob', 'Grep']
  brainLabel: string       // e.g. 'Brain: Orchestrator' or 'Brain: Auditor'
  brainIcon?: string       // default '🧠'
  brainDescription?: string
  maxTurns?: number        // default 50
  position?: { x: number; y: number }
}

export interface Brain {
  cardId: string
  invoke(prompt: string, onProgress?: (description: string) => void): Promise<string>
  destroy(): Promise<void>
}

// ─── Factory ───

export async function createBrain(
  get: () => OrbiterStore,
  config: BrainConfig,
  ownerId: string,
  projectId: string | undefined,
  initialPrompt?: string,
): Promise<Brain> {
  const systemSkill = await window.api.loadSkill(config.skillName)
  const systemPrompt = systemSkill?.body || ''

  const brainTemplate: AgentTemplate = {
    id: `brain-${ownerId}`,
    name: config.brainLabel,
    icon: config.brainIcon || '\u{1F9E0}',
    model: config.model,
    systemPrompt,
    tools: config.tools,
    permissionMode: 'default',
    isBuiltIn: false,
    category: 'Analysis',
    description: config.brainDescription || `${config.brainLabel} — coordinates workflow`,
    maxTurns: config.maxTurns ?? 50,
    // Restrict CLI to only these tools so it never prompts for Bash/Write/Edit
    // (the brain is non-interactive — permission prompts would hang forever)
    extraArgs: ['--tools', config.tools.join(',')],
  }

  if (config.engineType === 'cli') {
    return createCliBrain(get, brainTemplate, projectId, initialPrompt, config.position)
  }
  return createSdkBrain(get, brainTemplate, projectId, config.position)
}

// ─── SDK Brain ───

async function createSdkBrain(
  get: () => OrbiterStore,
  template: AgentTemplate,
  projectId: string | undefined,
  position?: { x: number; y: number },
): Promise<Brain> {
  const cardId = get().spawnAgentCard(template, projectId, { silent: true, position })

  let ready = false
  // Serialize invokes: each brain card runs one turn at a time, so concurrent
  // callers must queue. Without this, two sendCardMessage() calls race and only
  // one watchCard waiter sees its expected turn boundary.
  let queue: Promise<unknown> = Promise.resolve()
  let destroyed = false

  const runInvoke = (prompt: string, onProgress?: (description: string) => void): Promise<string> =>
    new Promise<string>((resolve, reject) => {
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
        resolve(extractLastAssistantText(card?.messages || []) || '')
      }, () => {
        if (progressInterval) clearInterval(progressInterval)
        const card = get().cards[cardId]
        const text = extractLastAssistantText(card?.messages || [])
        reject(new Error(text || 'Brain agent errored'))
      })
      get().sendCardMessage(cardId, prompt)
    })

  return {
    cardId,
    async invoke(prompt: string, onProgress?: (description: string) => void): Promise<string> {
      const prev = queue
      let release!: () => void
      queue = new Promise<void>((r) => { release = r })
      try {
        await prev.catch(() => {})
        if (destroyed) throw new Error('Brain destroyed')
        if (!ready) {
          const card = get().cards[cardId]
          if (card && (card.status === 'idle' || card.status === 'error')) {
            ready = true
          } else {
            await new Promise<void>((resolve) => watchCardReady(cardId, () => { ready = true; resolve() }))
          }
          if (destroyed) throw new Error('Brain destroyed')
        }
        return await runInvoke(prompt, onProgress)
      } finally {
        release()
      }
    },
    async destroy(): Promise<void> {
      destroyed = true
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
  position?: { x: number; y: number },
): Promise<Brain> {
  let firstTurnHandled = !!initialPrompt
  // Serialize invokes: see note in createSdkBrain.
  let queue: Promise<unknown> = Promise.resolve()
  let destroyed = false

  return new Promise<Brain>((resolve) => {
    get().spawnCliFromTemplate(template, projectId, initialPrompt, { silent: true, position, onCreated: (cardId) => {
      const runInvoke = (prompt: string, onProgress?: (description: string) => void): Promise<string> =>
        new Promise<string>((resolveInvoke, rejectInvoke) => {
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
            firstTurnHandled = false
          } else {
            get().sendCardMessage(cardId, prompt)
          }
        })

      resolve({
        cardId,
        async invoke(prompt: string, onProgress?: (description: string) => void): Promise<string> {
          const prev = queue
          let release!: () => void
          queue = new Promise<void>((r) => { release = r })
          try {
            await prev.catch(() => {})
            if (destroyed) throw new Error('Brain destroyed')
            return await runInvoke(prompt, onProgress)
          } finally {
            release()
          }
        },
        async destroy(): Promise<void> {
          destroyed = true
          get().dismissCard(cardId)
        },
      })
    }})
  })
}

// ─── Progress Extraction ───

export function extractProgressDescription(
  card: import('../../../shared/types').CardState,
  getStore?: () => OrbiterStore,
): string | null {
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
