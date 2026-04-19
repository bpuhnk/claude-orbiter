// ─── Card Slice ───
// Claude agent card state, SDK/CLI event handling, messages, permissions.

import type { StateCreator } from 'zustand'
import type { OrbiterStore, CardSlice, CardState, ConversationMessage, SpawnConfig, PermissionMode } from '../orbiter-store-types'
import { registerCardType } from '../card-registry'
import { getRightmostEdge, NODE_GAP, incrementCardCounter, cardCounter, getZonePosition, getSubtreeBottom } from '../lib/position'
import { bufferStreamingText, flushStreamingBuffers } from '../lib/streaming-buffer'
import { processEventForCard, findCardByProcessId, findCardByToolUseId, sdkEventCleanups, pendingSubAgentEvents, pendingPermissionRetry } from '../lib/event-processor'
import { announceToScreenReader } from '../lib/ipc-init'
import type { CLIAssistantEvent } from '../../../shared/types'
import { ClaudeCard } from '../../components/Card/ClaudeCard'
import { exportCardToVault, extractFilesTouched, getProjectBasePath } from '../../lib/markdown-export'

/**
 * Build a concise text summary of prior conversation messages for session restoration.
 * Extracts user and assistant text content, skips tool use/result noise.
 * Truncates to ~8000 chars to avoid overwhelming the context.
 */
function buildConversationContext(messages: ConversationMessage[]): string {
  const parts: string[] = []
  let totalLen = 0
  const MAX_LEN = 8000

  // Iterate newest-first so we keep the most recent context on truncation
  for (let i = messages.length - 1; i >= 0; i--) {
    const msg = messages[i]
    if (msg.role === 'system') continue
    const textBlocks = msg.content
      .filter((b): b is { type: 'text'; text: string } => b.type === 'text')
      .map((b) => b.text)
    if (textBlocks.length === 0) continue

    const text = textBlocks.join('\n')
    const prefix = msg.role === 'user' ? 'User' : 'Assistant'
    const entry = `**${prefix}:** ${text}`

    if (totalLen + entry.length > MAX_LEN) {
      parts.unshift('... (older messages truncated)')
      break
    }
    parts.unshift(entry)
    totalLen += entry.length
  }

  return parts.join('\n\n')
}

registerCardType({
  typeId: 'claudeCard',
  component: ClaudeCard,
  dragHandle: '.drag-handle__claude',
  defaultWidth: 380, defaultHeight: 400,
  defaultPosition: { x: 100, y: 100 },
  exists: (state, id) => !!state.cards[id],
  canHide: true,
  storeKey: 'cards',
})

// Deferred store reference — set by orbiter-store.ts after creation
let _storeRef: { getState: () => OrbiterStore } | null = null
export function setCardSliceStoreRef(store: { getState: () => OrbiterStore }): void {
  _storeRef = store
}
function getStoreRef() {
  if (!_storeRef) throw new Error('Card slice store reference not set')
  return _storeRef
}

export const createCardSlice: StateCreator<OrbiterStore, [], [], CardSlice> = (set, get) => ({
  cards: {},
  _pendingResume: null,
  _pendingCliTemplates: [],

  createSdkChat: (projectId) => {
    const cardId = `chat-${incrementCardCounter()}`
    const state = get()
    const project = projectId ? state.projects[projectId] : null
    const position = project?.position
      ? (() => {
          // Find sibling Claude cards (only cards in the cards store, not editors/terminals/browsers)
          const siblingCards = Object.values(state.cards)
            .filter((c) => state.connections.some((conn) => conn.source === projectId && conn.target === c.id))
          let maxBottom = 0
          for (const sib of siblingCards) {
            const bottom = getSubtreeBottom(state, sib.id, 400)
            if (bottom > maxBottom) maxBottom = bottom
          }
          if (siblingCards.length > 0 && maxBottom > 0) {
            return { x: project.position!.x + 440, y: maxBottom + NODE_GAP }
          }
          return { x: project.position!.x + 440, y: project.position!.y }
        })()
      : (() => { const edge = getRightmostEdge(state); return { x: edge ? edge.x + NODE_GAP : 100, y: edge ? edge.y : 100 } })()

    const newCard: CardState = {
      id: cardId, engineType: 'sdk', engineId: null, processId: '', sessionId: null,
      parentCardId: null, parentToolUseId: null, taskId: null,
      status: 'spawning', model: project?.model || 'claude-sonnet-4-6',
      cwd: project?.path || '~', label: 'Chat',
      messages: [], streamingText: '', currentToolUse: null, costUsd: 0,
      tokenUsage: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, lastInput: 0 },
      startedAt: Date.now(), completedAt: null, childCardIds: [],
      contextFiles: [], pinnedFiles: [], planMode: false,
      permissionMode: 'default', allowedTools: [], position,
      dockedChildIds: [], activeDockedChildId: null, dockedPanelWidth: 400,
    }

    const newConnections = project
      ? [...state.connections, { source: projectId!, target: cardId, toolUseId: `sdk-chat-${cardId}` }]
      : state.connections

    set((s) => ({
      cards: { ...s.cards, [cardId]: newCard },
      connections: newConnections, selectedCardId: cardId, zoomToNodeId: cardId,
    }))

    window.api.sdkCreate({ model: newCard.model, cwd: project?.path }).then(({ engineId }) => {
      set((s) => {
        const card = s.cards[cardId]
        if (!card) return s
        return { cards: { ...s.cards, [cardId]: { ...card, engineId, status: 'idle' } } }
      })
      const cleanup = window.api.onSdkEvent(engineId, (event) => {
        getStoreRef().getState().handleSdkEvent(cardId, event)
      })
      sdkEventCleanups.set(cardId, cleanup)
    }).catch((err: Error) => {
      set((s) => {
        const card = s.cards[cardId]
        if (!card) return s
        return { cards: { ...s.cards, [cardId]: { ...card, status: 'error' } } }
      })
      console.error('[SDK] Failed to create engine:', err)
    })
  },

  spawnAgentCard: (template, projectId, options) => {
    const silent = options?.silent ?? false
    const cardId = `agent-${incrementCardCounter()}`
    const state = get()
    const project = projectId ? state.projects[projectId] : null
    const position = options?.position
      ? options.position
      : project?.position
        ? (() => {
            const siblingCards = Object.values(state.cards)
              .filter((c) => state.connections.some((conn) => conn.source === projectId && conn.target === c.id))
            let maxBottom = 0
            for (const sib of siblingCards) {
              const bottom = getSubtreeBottom(state, sib.id, 400)
              if (bottom > maxBottom) maxBottom = bottom
            }
            if (siblingCards.length > 0 && maxBottom > 0) {
              return { x: project.position!.x + 440, y: maxBottom + NODE_GAP }
            }
            return { x: project.position!.x + 440, y: project.position!.y }
          })()
        : (() => { const edge = getRightmostEdge(state); return { x: edge ? edge.x + NODE_GAP : 100, y: edge ? edge.y : 100 } })()

    const defaultModel = project?.model || template.model

    const newCard: CardState = {
      id: cardId, engineType: 'sdk', engineId: null, processId: '', sessionId: null,
      parentCardId: null, parentToolUseId: null, taskId: null,
      status: 'spawning', model: defaultModel,
      cwd: project?.path || '~', label: template.name, icon: template.icon,
      templateId: template.id,
      messages: [], streamingText: '', currentToolUse: null, costUsd: 0,
      tokenUsage: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, lastInput: 0 },
      startedAt: Date.now(), completedAt: null, childCardIds: [],
      contextFiles: [], pinnedFiles: [],
      planMode: template.planMode || false,
      permissionMode: template.permissionMode,
      allowedTools: template.tools, position,
      dockedChildIds: [], activeDockedChildId: null, dockedPanelWidth: 400,
    }

    // Skip project connection for silent/orchestrator-spawned cards (they get orch→dev connections instead)
    const newConnections = (project && !silent)
      ? [...state.connections, { source: projectId!, target: cardId, toolUseId: `sdk-agent-${cardId}` }]
      : state.connections

    set((s) => ({
      cards: { ...s.cards, [cardId]: newCard },
      connections: newConnections,
      ...(silent ? {} : { selectedCardId: cardId, zoomToNodeId: cardId }),
    }))

    window.api.sdkCreate({
      model: template.model, systemPrompt: template.systemPrompt || undefined,
      cwd: project?.path, allowedTools: template.tools,
      permissionMode: template.permissionMode, maxTurns: template.maxTurns,
    }).then(({ engineId }) => {
      set((s) => {
        const card = s.cards[cardId]
        if (!card) return s
        return { cards: { ...s.cards, [cardId]: { ...card, engineId, status: 'idle' } } }
      })
      import('../lib/orchestrator-watcher').then(({ notifyCardReady }) => notifyCardReady(cardId))
      const cleanup = window.api.onSdkEvent(engineId, (event) => {
        getStoreRef().getState().handleSdkEvent(cardId, event)
      })
      sdkEventCleanups.set(cardId, cleanup)

      if (template.id === 'planner' && project) {
        window.api.sdkAddPermissionRule(engineId, {
          toolName: 'Write', pattern: `${project.path}/plans/**`,
          decision: 'allow', description: 'Allow Write to plans/ directory',
        })
        window.api.sdkAddPermissionRule(engineId, {
          toolName: 'Edit', pattern: `${project.path}/plans/**`,
          decision: 'allow', description: 'Allow Edit in plans/ directory',
        })
      }
    }).catch((err: Error) => {
      console.error('[SDK] Failed to create agent engine:', err.message, err)
      set((s) => {
        const card = s.cards[cardId]
        if (!card) return s
        const errorMsg: ConversationMessage = {
          id: `err-${Date.now()}`, role: 'system',
          content: [{ type: 'text', text: `Failed to create engine: ${err.message}` }],
          timestamp: Date.now(),
        }
        return { cards: { ...s.cards, [cardId]: { ...card, status: 'idle', messages: [errorMsg] } } }
      })
    })

    import('../../stores/template-store').then(({ useTemplateStore }) => {
      useTemplateStore.getState().recordUse(template.id)
    })

    return cardId
  },

  spawnCliFromTemplate: (template, projectId, initialPrompt, options) => {
    const state = get()
    const project = projectId ? state.projects[projectId] : null

    set((s) => ({
      _pendingCliTemplates: [...s._pendingCliTemplates, { template, projectId, onCreated: options?.onCreated, silent: options?.silent, position: options?.position }],
    }))

    const config: SpawnConfig = {
      cwd: project?.path || state.projects[Object.keys(state.projects)[0]]?.path || process.cwd?.() || '~',
      model: template.model || project?.model,
      systemPrompt: template.systemPrompt || undefined,
      permissionMode: template.permissionMode,
      allowedTools: template.tools.length > 0 ? template.tools : undefined,
      extraArgs: template.extraArgs,
      prompt: initialPrompt || undefined,
    }

    window.api.spawnClaude(config)

    import('../../stores/template-store').then(({ useTemplateStore }) => {
      useTemplateStore.getState().recordUse(template.id)
    })
  },

  handleSdkEvent: (cardId, event) => {
    const state = get()
    const card = state.cards[cardId]
    if (!card) return

    switch (event.type) {
      case 'text_delta':
        if (event.text) bufferStreamingText(cardId, event.text)
        break

      case 'text_complete': {
        flushStreamingBuffers()
        const currentCard = get().cards[cardId]
        if (!currentCard) break
        const fullText = event.text || currentCard.streamingText
        if (!fullText) break
        const newMessage: ConversationMessage = {
          id: `msg-${Date.now()}`, role: 'assistant',
          content: [{ type: 'text', text: fullText }], timestamp: Date.now(),
        }
        set((s) => {
          const c = s.cards[cardId]
          if (!c) return s
          return { cards: { ...s.cards, [cardId]: { ...c, messages: [...c.messages, newMessage], streamingText: '' } } }
        })
        break
      }

      case 'usage':
        if (event.usage) {
          set((s) => {
            const c = s.cards[cardId]
            if (!c) return s
            return {
              cards: { ...s.cards, [cardId]: { ...c, tokenUsage: {
                input: event.usage!.inputTokens, output: event.usage!.outputTokens,
                cacheRead: event.usage!.cacheReadTokens || 0, cacheWrite: event.usage!.cacheWriteTokens || 0,
                lastInput: event.usage!.inputTokens,
              } } }
            }
          })
        }
        break

      case 'status':
        set((s) => {
          const c = s.cards[cardId]
          if (!c) return s
          return { cards: { ...s.cards, [cardId]: { ...c, status: (event.status as CardState['status']) || c.status } } }
        })
        if (event.status === 'idle') {
          import('../../stores/pipeline-store').then(({ usePipelineStore }) => {
            const pipelineStore = usePipelineStore.getState()
            const cards = get().cards
            const deliveries = pipelineStore.onCardCompleted(cardId, cards)
            for (const { targetCardId, message } of deliveries) {
              get().addUserMessage(targetCardId, message)
              get().sendCardMessage(targetCardId, message)
            }
            const queued = pipelineStore.dequeueFor(cardId)
            if (queued) {
              get().addUserMessage(cardId, queued.transformedMessage)
              get().sendCardMessage(cardId, queued.transformedMessage)
            }
          })
          import('../lib/orchestrator-watcher').then(({ notifyCardIdle }) => notifyCardIdle(cardId))
        } else if (event.status === 'error') {
          import('../lib/orchestrator-watcher').then(({ notifyCardError }) => notifyCardError(cardId))
        }
        break

      case 'tool_use_start':
        set((s) => {
          const c = s.cards[cardId]
          if (!c) return s
          const toolMsg: ConversationMessage = {
            id: `tool-${event.toolUseId || Date.now()}`, role: 'assistant',
            content: [{ type: 'tool_use', id: event.toolUseId || '', name: event.toolName || '', input: (event.toolInput as Record<string, unknown>) || {} }],
            timestamp: Date.now(),
          }
          return {
            cards: { ...s.cards, [cardId]: { ...c, messages: [...c.messages, toolMsg],
              currentToolUse: { id: event.toolUseId || '', name: event.toolName || '', input: (event.toolInput as Record<string, unknown>) || {}, startedAt: Date.now() },
            } }
          }
        })
        break

      case 'tool_use_result':
        set((s) => {
          const c = s.cards[cardId]
          if (!c) return s
          const resultContent = event.toolResult as { content?: string; isError?: boolean } | string
          const content = typeof resultContent === 'string' ? resultContent : resultContent?.content || ''
          const isError = typeof resultContent === 'object' ? resultContent?.isError : false
          const resultMsg: ConversationMessage = {
            id: `result-${event.toolUseId || Date.now()}`, role: 'system',
            content: [{ type: 'tool_result', toolUseId: event.toolUseId || '', content, isError }],
            timestamp: Date.now(),
          }
          return { cards: { ...s.cards, [cardId]: { ...c, messages: [...c.messages, resultMsg], currentToolUse: null } } }
        })
        break

      case 'permission_request':
        console.log('[Store] permission_request received:', event.toolName, event.toolUseId, event.permissionContent?.title)
        set((s) => {
          const c = s.cards[cardId]
          if (!c) return s
          const permMsg: ConversationMessage = {
            id: `perm-${event.toolUseId || Date.now()}`, role: 'system',
            content: [{ type: 'tool_use', id: event.toolUseId || '',
              name: `__permission_${event.toolName || ''}`,
              input: { ...((event.toolInput as Record<string, unknown>) || {}),
                __permissionContent: event.permissionContent, __engineId: c.engineId, __toolUseId: event.toolUseId,
              },
            }],
            timestamp: Date.now(),
          }
          return {
            cards: { ...s.cards, [cardId]: { ...c, messages: [...c.messages, permMsg],
              currentToolUse: { id: event.toolUseId || '', name: '__permission__', input: {}, startedAt: Date.now() },
            } }
          }
        })
        break

      case 'permission_response':
        set((s) => {
          const c = s.cards[cardId]
          if (!c) return s
          return { cards: { ...s.cards, [cardId]: { ...c, currentToolUse: null } } }
        })
        break

      case 'user_question':
        break

      case 'sub_agent_spawn': {
        if (!event.subAgent) break
        const { engineId: childEngineId, label, icon, templateId, model, tools } = event.subAgent
        const parentCard = get().cards[cardId]
        if (!parentCard) break

        const childCardId = `sub-agent-${incrementCardCounter()}`
        const childCard: CardState = {
          id: childCardId, engineType: 'sdk', engineId: childEngineId,
          processId: '', sessionId: null, parentCardId: cardId, parentToolUseId: null, taskId: null,
          status: 'running', model: model || parentCard.model, cwd: parentCard.cwd,
          label: label || 'Sub-agent', icon: icon || '🤖', templateId,
          messages: [], streamingText: '', currentToolUse: null, costUsd: 0,
          tokenUsage: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, lastInput: 0 },
          startedAt: Date.now(), completedAt: null, childCardIds: [], contextFiles: [], pinnedFiles: [],
          planMode: false, permissionMode: parentCard.permissionMode,
          allowedTools: tools || parentCard.allowedTools || [],
          spawnCollapsed: true,
          dockedChildIds: [], activeDockedChildId: null, dockedPanelWidth: 400,
        }

        // Dock tool sub-agent as side-tab on parent card (no canvas position or edge)
        set((s) => {
          const parent = s.cards[cardId]
          if (!parent) return s
          return {
            cards: {
              ...s.cards,
              [childCardId]: childCard,
              [cardId]: {
                ...parent,
                childCardIds: [...(parent.childCardIds || []), childCardId],
                dockedChildIds: [...parent.dockedChildIds, childCardId],
                activeDockedChildId: childCardId,
              },
            },
          }
        })

        const subCleanup = window.api.onSdkEvent(childEngineId, (childEvent) => {
          getStoreRef().getState().handleSdkEvent(childCardId, childEvent)
        })
        sdkEventCleanups.set(childCardId, subCleanup)
        break
      }

      case 'error':
        set((s) => {
          const c = s.cards[cardId]
          if (!c) return s
          const errorMsg: ConversationMessage = {
            id: `err-${Date.now()}`, role: 'system',
            content: [{ type: 'text', text: `Error: ${event.error}` }], timestamp: Date.now(),
          }
          return { cards: { ...s.cards, [cardId]: { ...c, messages: [...c.messages, errorMsg], streamingText: '' } } }
        })
        break
    }
  },

  handleSpawned: (processId, config) => {
    const state = get()

    if (state._pendingResume) {
      const { cardId } = state._pendingResume
      set((state) => ({
        cards: { ...state.cards, [cardId]: { ...state.cards[cardId], processId, status: 'running' } },
        _pendingResume: null,
      }))
      return
    }

    const id = `card-${incrementCardCounter()}`
    const pendingTemplate = state._pendingCliTemplates[0] || null

    const templateProject = pendingTemplate?.projectId ? state.projects[pendingTemplate.projectId] : null
    const parentProject = config.parentCardId ? state.projects[config.parentCardId] : (templateProject || null)
    const parentProjectId = pendingTemplate?.projectId || config.parentCardId || null

    let position: { x: number; y: number }
    if (pendingTemplate?.position) {
      position = pendingTemplate.position
    } else if (parentProject?.position) {
      const siblingCards = Object.values(state.cards)
        .filter((c) => state.connections.some((conn) => conn.source === parentProjectId && conn.target === c.id))
      let maxBottom = 0
      for (const sib of siblingCards) {
        const bottom = getSubtreeBottom(state, sib.id, 400)
        if (bottom > maxBottom) maxBottom = bottom
      }
      if (siblingCards.length > 0 && maxBottom > 0) {
        position = { x: parentProject.position.x + 440, y: maxBottom + NODE_GAP }
      } else {
        position = { x: parentProject.position.x + 440, y: parentProject.position.y }
      }
    } else {
      position = { x: 100 + (cardCounter - 1) * 420, y: 100 }
    }

    const dirName = config.cwd.split('/').filter(Boolean).pop() || 'Claude'
    const label = pendingTemplate ? pendingTemplate.template.name : (parentProject ? dirName : `Claude ${cardCounter}`)
    const icon = pendingTemplate?.template.icon
    const templateId = pendingTemplate?.template.id

    const card: CardState = {
      id, engineType: 'cli', engineId: null, processId, sessionId: null,
      parentCardId: parentProject ? null : (config.parentCardId || null),
      parentToolUseId: null, taskId: null,
      status: 'idle', model: config.model || 'default', cwd: config.cwd,
      label, icon, templateId,
      messages: [], streamingText: '', currentToolUse: null, costUsd: 0,
      tokenUsage: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, lastInput: 0 },
      startedAt: Date.now(), completedAt: null, childCardIds: [],
      contextFiles: [], pinnedFiles: [],
      planMode: pendingTemplate?.template.planMode || false,
      permissionMode: config.permissionMode || 'default',
      allowedTools: config.allowedTools || [], position,
      dockedChildIds: [], activeDockedChildId: null, dockedPanelWidth: 400,
    }

    // Skip project connection for orchestrator-spawned cards (they get orch→dev connections instead)
    const isOrchestratorSpawned = !!pendingTemplate?.onCreated
    const newConnections = (parentProjectId && !isOrchestratorSpawned)
      ? [...state.connections, { source: parentProjectId, target: id, toolUseId: `project-${id}` }]
      : state.connections

    const isSilent = pendingTemplate?.silent

    set((state) => ({
      cards: { ...state.cards, [id]: card },
      connections: newConnections,
      ...(isSilent ? {} : { selectedCardId: id, zoomToNodeId: id }),
      _pendingCliTemplates: pendingTemplate ? state._pendingCliTemplates.slice(1) : state._pendingCliTemplates,
    }))

    // Fire callback if the pending template registered one (e.g. orchestrator brain)
    if (pendingTemplate?.onCreated) {
      pendingTemplate.onCreated(id)
    }
  },

  handleEvent: (processId, event) => {
    if (event.type === 'system' && 'subtype' in event) {
      console.log(`[Store] system event: subtype=${(event as { subtype: string }).subtype}`, JSON.stringify(event).substring(0, 300))
    }
    if (event.type === 'assistant') {
      const ae = event as CLIAssistantEvent
      const agentBlocks = ae.message.content.filter((b) => b.type === 'tool_use' && b.name === 'Agent')
      if (agentBlocks.length > 0) {
        console.log(`[Store] assistant event has ${agentBlocks.length} Agent tool_use(s), parent_tool_use_id=${ae.parent_tool_use_id}`)
      }
    }
    if ('parent_tool_use_id' in event && (event as { parent_tool_use_id: string | null }).parent_tool_use_id !== null) {
      console.log(`[Store] event with parent_tool_use_id=${(event as { parent_tool_use_id: string }).parent_tool_use_id}, type=${event.type}`)
    }

    if (event.type === 'system' && 'subtype' in event) {
      const sysEvent = event as { subtype: string; tool_use_id?: string; status?: string; task_id?: string }
      if (sysEvent.subtype === 'task_notification' && sysEvent.tool_use_id) {
        set((state) => {
          const childCard = findCardByToolUseId(state.cards, sysEvent.tool_use_id!)
          if (!childCard) return state
          console.log(`[Store] task_notification completing card ${childCard.id} status=${sysEvent.status}`)
          const updates: Record<string, CardState> = {
            [childCard.id]: { ...state.cards[childCard.id],
              status: sysEvent.status === 'completed' ? 'completed' : 'error',
              completedAt: Date.now(), currentToolUse: null, streamingText: '',
            },
          }
          // Auto-switch docked panel to next running tool
          if (childCard.parentCardId) {
            const parent = state.cards[childCard.parentCardId]
            if (parent && parent.activeDockedChildId === childCard.id) {
              const nextActive = parent.dockedChildIds.find((id) => id !== childCard.id && state.cards[id]?.status === 'running') || null
              updates[parent.id] = { ...parent, ...updates[parent.id], activeDockedChildId: nextActive }
            }
          }
          return { cards: { ...state.cards, ...updates } }
        })
      }
    }

    const state = get()
    const parentToolUseId = 'parent_tool_use_id' in event ? (event as { parent_tool_use_id?: string | null }).parent_tool_use_id : null
    if (parentToolUseId) {
      const childCard = findCardByToolUseId(state.cards, parentToolUseId)
      if (childCard) {
        if (childCard.status === 'completed' || childCard.status === 'error') return
        processEventForCard(childCard.id, event, set as any)
        return
      }
      const buf = pendingSubAgentEvents.get(parentToolUseId) || []
      buf.push({ processId, event })
      pendingSubAgentEvents.set(parentToolUseId, buf)
      return
    }

    const card = findCardByProcessId(state.cards, processId)
    if (!card) return
    processEventForCard(card.id, event, set as any)
  },

  handleTurnComplete: (processId, code) => {
    flushStreamingBuffers()

    const prevState = get()
    const prevCard = findCardByProcessId(prevState.cards, processId)

    set((state) => {
      const card = findCardByProcessId(state.cards, processId)
      if (!card) return state
      return {
        cards: { ...state.cards, [card.id]: { ...card, status: code === 0 ? 'idle' : 'error', currentToolUse: null, streamingText: '' } }
      }
    })

    if (prevCard && pendingPermissionRetry.has(prevCard.id)) {
      pendingPermissionRetry.delete(prevCard.id)
      setTimeout(() => {
        const card = get().cards[prevCard.id]
        if (!card || (card.status !== 'idle' && card.status !== 'error')) return
        const retryMsg = 'Permission granted. Please proceed.'
        get().addUserMessage(prevCard.id, retryMsg)
        const toolArgs = card.allowedTools.flatMap((t) => ['--allowedTools', t])
        if (card.processId) {
          window.api.sendMessage(card.processId, retryMsg, toolArgs)
        } else {
          get().sendCardMessage(prevCard.id, retryMsg)
        }
      }, 150)
    }

    if (prevCard && code === 0) {
      import('../../stores/pipeline-store').then(({ usePipelineStore }) => {
        const pipelineStore = usePipelineStore.getState()
        const cards = get().cards
        const deliveries = pipelineStore.onCardCompleted(prevCard.id, cards)
        for (const { targetCardId, message } of deliveries) {
          get().addUserMessage(targetCardId, message)
          get().sendCardMessage(targetCardId, message)
        }
        const queued = pipelineStore.dequeueFor(prevCard.id)
        if (queued) {
          get().addUserMessage(prevCard.id, queued.transformedMessage)
          get().sendCardMessage(prevCard.id, queued.transformedMessage)
        }
      })
      import('../lib/orchestrator-watcher').then(({ notifyCardIdle }) => notifyCardIdle(prevCard.id))
    } else if (prevCard && code !== 0) {
      // Non-zero exit (context overflow, crash, etc.) — notify orchestrator so the
      // phase doesn't stay stuck at dev-running forever
      import('../lib/orchestrator-watcher').then(({ notifyCardError }) => notifyCardError(prevCard.id))
    }

    if (prevCard) {
      announceToScreenReader(`${prevCard.label} ${code === 0 ? 'completed' : 'encountered an error'}`)
    }
  },

  handleSubAgentSpawned: (info) => {
    const state = get()
    const parentCard = findCardByProcessId(state.cards, info.parentProcessId)
    if (!parentCard) return

    const id = `card-${incrementCardCounter()}`
    const childCard: CardState = {
      id, engineType: 'cli', engineId: null,
      processId: info.parentProcessId, sessionId: null,
      parentCardId: parentCard.id, parentToolUseId: info.toolUseId, taskId: info.taskId,
      status: 'running', model: parentCard.model, cwd: parentCard.cwd,
      label: info.description || `Sub-agent ${cardCounter}`,
      messages: [], streamingText: '', currentToolUse: null, costUsd: 0,
      tokenUsage: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, lastInput: 0 },
      startedAt: Date.now(), completedAt: null, childCardIds: [],
      contextFiles: [], pinnedFiles: [], planMode: false,
      permissionMode: parentCard.permissionMode,
      allowedTools: parentCard.allowedTools,
      dockedChildIds: [], activeDockedChildId: null, dockedPanelWidth: 400,
    }

    // Dock CLI sub-agent as side-tab on parent card (no canvas position or edge)
    set((state) => {
      const parent = state.cards[parentCard.id]
      if (!parent) return state
      return {
        cards: {
          ...state.cards,
          [id]: childCard,
          [parentCard.id]: {
            ...parent,
            childCardIds: [...parent.childCardIds, id],
            dockedChildIds: [...parent.dockedChildIds, id],
            activeDockedChildId: id,
          },
        },
      }
    })

    const buffered = pendingSubAgentEvents.get(info.toolUseId)
    if (buffered) {
      pendingSubAgentEvents.delete(info.toolUseId)
      for (const { event } of buffered) {
        processEventForCard(id, event, set as any)
      }
    }
  },

  handleSubAgentCompleted: (info) => {
    console.log('[Store] handleSubAgentCompleted:', info.toolUseId, info.status)
    set((state) => {
      const childCard = findCardByToolUseId(state.cards, info.toolUseId)
      console.log('[Store] Found child card:', childCard?.id, 'parentToolUseId:', childCard?.parentToolUseId)
      if (!childCard) return state
      const updates: Record<string, CardState> = {
        [childCard.id]: { ...childCard,
          status: info.status === 'completed' ? 'completed' : 'error',
          completedAt: Date.now(), currentToolUse: null, streamingText: '',
        },
      }
      // Auto-switch docked panel to next running tool
      if (childCard.parentCardId) {
        const parent = state.cards[childCard.parentCardId]
        if (parent && parent.activeDockedChildId === childCard.id) {
          const nextActive = parent.dockedChildIds.find((id) => id !== childCard.id && state.cards[id]?.status === 'running') || null
          updates[parent.id] = { ...parent, ...updates[parent.id], activeDockedChildId: nextActive }
        }
      }
      return { cards: { ...state.cards, ...updates } }
    })
  },

  addUserMessage: (cardId, text) => {
    set((state) => {
      const card = state.cards[cardId]
      if (!card) return state
      const msg: ConversationMessage = {
        id: `user-${Date.now()}`, role: 'user',
        content: [{ type: 'text', text }], timestamp: Date.now(),
      }
      return { cards: { ...state.cards, [cardId]: { ...card, messages: [...card.messages, msg] } } }
    })
  },

  sendCardMessage: async (cardId, message) => {
    const state = get()
    const card = state.cards[cardId]
    if (!card) return

    let fullMessage = message
    if (card.pinnedFiles.length > 0) {
      const pinnedParts: string[] = []
      for (const filePath of card.pinnedFiles) {
        try {
          const result = await window.api.readFile(filePath)
          if (result.success && result.content) {
            const name = filePath.split('/').pop() || filePath
            pinnedParts.push(`[Pinned context — ${name}]\n${result.content}\n[End pinned context]`)
          }
        } catch { /* skip */ }
      }
      if (pinnedParts.length > 0) {
        fullMessage = pinnedParts.join('\n\n') + '\n\n' + message
      }
    }

    if (card.engineType === 'sdk' && card.engineId) {
      set((s) => ({
        cards: { ...s.cards, [cardId]: { ...s.cards[cardId], status: 'running' as const } },
      }))
      window.api.sdkSendMessage(card.engineId, fullMessage)
      return
    }

    // SDK card with no engine (e.g., restored from session) — re-create the SDK engine
    if (card.engineType === 'sdk' && !card.engineId) {
      set((s) => ({
        cards: { ...s.cards, [cardId]: { ...s.cards[cardId], status: 'spawning' as const } },
      }))

      // Build conversation context from prior messages so the new engine has history
      const priorContext = buildConversationContext(card.messages)

      window.api.sdkCreate({
        model: card.model,
        cwd: card.cwd,
        allowedTools: card.allowedTools.length > 0 ? card.allowedTools : undefined,
        permissionMode: card.permissionMode,
      }).then(({ engineId }) => {
        set((s) => {
          const c = s.cards[cardId]
          if (!c) return s
          return { cards: { ...s.cards, [cardId]: { ...c, engineId, status: 'running' as const } } }
        })
        // Register SDK event handler
        const cleanup = window.api.onSdkEvent(engineId, (event) => {
          getStoreRef().getState().handleSdkEvent(cardId, event)
        })
        sdkEventCleanups.set(cardId, cleanup)
        // Re-add planner permission rules if this was a planner card
        if (card.templateId === 'planner') {
          const freshState = get()
          const conn = freshState.connections.find((c) => c.target === cardId)
          const project = conn ? freshState.projects[conn.source] : null
          if (project) {
            window.api.sdkAddPermissionRule(engineId, {
              toolName: 'Write', pattern: `${project.path}/plans/**`,
              decision: 'allow', description: 'Allow Write to plans/ directory',
            })
            window.api.sdkAddPermissionRule(engineId, {
              toolName: 'Edit', pattern: `${project.path}/plans/**`,
              decision: 'allow', description: 'Allow Edit in plans/ directory',
            })
          }
        }
        // Prepend prior conversation context to the first message
        const resumeMessage = priorContext
          ? `[Session restored — prior conversation context below]\n\n${priorContext}\n\n---\n\n${fullMessage}`
          : fullMessage
        window.api.sdkSendMessage(engineId, resumeMessage)
      }).catch((err: Error) => {
        console.error('[SDK] Failed to re-create engine for restored card:', err.message)
        set((s) => ({
          cards: { ...s.cards, [cardId]: { ...s.cards[cardId], status: 'error' as const } },
        }))
      })
      return
    }

    if (card.processId) {
      const extraArgs: string[] = []
      if (card.planMode) extraArgs.push('--permission-mode', 'plan')
      if (card.allowedTools.length > 0) {
        for (const tool of card.allowedTools) extraArgs.push('--allowedTools', tool)
      }
      window.api.sendMessage(card.processId, fullMessage, extraArgs.length > 0 ? extraArgs : undefined)
    } else {
      const conn = state.connections.find((c) => c.target === cardId)
      const project = conn ? state.projects[conn.source] : null

      const config: SpawnConfig = {
        cwd: card.cwd, model: card.model !== 'default' ? card.model : undefined,
        prompt: fullMessage, permissionMode: card.permissionMode,
        allowedTools: card.allowedTools.length > 0 ? card.allowedTools : undefined,
        parentCardId: project?.id, resumeSessionId: card.sessionId || undefined,
        extraArgs: card.planMode ? ['--permission-mode', 'plan'] : undefined,
      }

      window.api.spawnClaude(config)
      set((state) => ({
        cards: { ...state.cards, [cardId]: { ...state.cards[cardId], status: 'spawning' } },
        _pendingResume: { cardId, sessionId: card.sessionId },
      }))
    }
  },

  respondToCliPermission: (cardId, requestId, allow) => {
    const card = get().cards[cardId]
    if (!card) return

    let toolName = 'Write'
    for (const m of card.messages) {
      for (const c of m.content) {
        if (c.type === 'cli_permission' && c.requestId === requestId) toolName = c.toolName
      }
    }

    set((state) => {
      const c = state.cards[cardId]
      if (!c) return state
      const newAllowedTools = allow && !c.allowedTools.includes(toolName)
        ? [...c.allowedTools, toolName] : c.allowedTools
      return {
        cards: { ...state.cards, [cardId]: { ...c, allowedTools: newAllowedTools,
          messages: c.messages.map((m) => ({
            ...m, content: m.content.map((cont) =>
              cont.type === 'cli_permission' && cont.requestId === requestId
                ? { ...cont, resolved: true, decision: allow ? 'allow' as const : 'deny' as const } : cont
            ),
          })),
        } }
      }
    })

    if (allow) {
      const updatedCard = get().cards[cardId]
      if (!updatedCard) return

      // For sub-agent cards, the retry must go through the parent card
      // since sub-agents share the parent's CLI process and have no input box
      const isSubAgent = !!updatedCard.parentCardId
      const retryTargetId = isSubAgent ? updatedCard.parentCardId! : cardId
      const retryTarget = get().cards[retryTargetId]
      if (!retryTarget) return

      // Also propagate the allowed tool to the parent card
      if (isSubAgent && !retryTarget.allowedTools.includes(toolName)) {
        set((state) => {
          const p = state.cards[retryTargetId]
          if (!p) return state
          return { cards: { ...state.cards, [retryTargetId]: { ...p, allowedTools: [...p.allowedTools, toolName] } } }
        })
      }

      if (retryTarget.status === 'idle' || retryTarget.status === 'error') {
        const retryMsg = 'Permission granted. Please proceed with the original task.'
        get().addUserMessage(retryTargetId, retryMsg)
        get().sendCardMessage(retryTargetId, retryMsg)
      } else {
        pendingPermissionRetry.add(retryTargetId)
      }
    }
  },

  dismissCard: (cardId) => {
    const card = get().cards[cardId]
    if (!card) return

    // Collect ALL descendant cards (children, their children, etc.) via BFS
    const allDescendants = new Set<string>()
    const queue = [...(card.childCardIds || [])]
    const cards = get().cards
    const connections = get().connections
    while (queue.length > 0) {
      const cid = queue.pop()!
      if (allDescendants.has(cid)) continue
      allDescendants.add(cid)
      const child = cards[cid]
      if (child) {
        for (const grandchildId of child.childCardIds || []) queue.push(grandchildId)
      }
      // Also follow outgoing connections from this card
      for (const conn of connections) {
        if (conn.source === cid && !allDescendants.has(conn.target) && cards[conn.target]) {
          queue.push(conn.target)
        }
      }
    }

    // Stop processes and clean up SDK for this card and all descendants
    const allCardIds = [cardId, ...allDescendants]
    for (const cid of allCardIds) {
      const c = get().cards[cid]
      if (!c) continue
      if (c.engineType === 'sdk' && c.engineId) {
        window.api.sdkDestroy(c.engineId).catch(() => {})
        const cleanup = sdkEventCleanups.get(cid)
        if (cleanup) { cleanup(); sdkEventCleanups.delete(cid) }
      } else if (c.engineType === 'sdk') {
        const cleanup = sdkEventCleanups.get(cid)
        if (cleanup) { cleanup(); sdkEventCleanups.delete(cid) }
      } else if (c.processId && (c.status === 'running' || c.status === 'spawning')) {
        window.api.stopClaude(c.processId)
      }
    }

    // Dismiss linked orchestrators for this card and all descendants
    for (const cid of allCardIds) {
      const c = get().cards[cid]
      if (c?.orchestratorId) {
        const dismissOrchestrator = get().dismissOrchestrator
        if (dismissOrchestrator) dismissOrchestrator(c.orchestratorId)
      }
    }

    // Export card to vault before state deletion (fire-and-forget)
    if (card) {
      // Walk up the connection chain to find the owning project
      const state = get()
      let projectForExport: typeof state.projects[string] | null = null
      let currentId: string | null = cardId
      let depth = 0
      while (currentId) {
        const conn = state.connections.find((c) => c.target === currentId)
        if (!conn) break
        depth++
        if (state.projects[conn.source]) {
          projectForExport = state.projects[conn.source]
          break
        }
        currentId = conn.source
      }
      if (projectForExport?.exportPath) {
        // Standalone card → lands in {vault}/{project-slug}/agents/
        const agentsDir = `${getProjectBasePath(projectForExport.exportPath, projectForExport.name, projectForExport.id)}/agents`
        exportCardToVault({
          card: { ...card },
          projectId: projectForExport.id,
          projectName: projectForExport.name,
          projectPath: projectForExport.path,
          exportPath: agentsDir,
          parentCardId: card.parentCardId || null,
          depth,
        }).catch((err) => console.warn('[export] Failed to export card:', err))
      }
    }

    set((state) => {
      const card = state.cards[cardId]
      if (!card) return state
      const newCards = { ...state.cards }

      // Remove this card from its parent's childCardIds and dockedChildIds
      if (card.parentCardId && newCards[card.parentCardId]) {
        const parent = newCards[card.parentCardId]
        const newDockedIds = parent.dockedChildIds.filter((id) => id !== cardId)
        newCards[card.parentCardId] = {
          ...parent,
          childCardIds: parent.childCardIds.filter((id) => id !== cardId),
          dockedChildIds: newDockedIds,
          activeDockedChildId: parent.activeDockedChildId === cardId
            ? newDockedIds.find((id) => newCards[id]?.status === 'running') || newDockedIds[0] || null
            : parent.activeDockedChildId,
        }
      }

      // Delete this card and all descendants
      delete newCards[cardId]
      for (const cid of allDescendants) delete newCards[cid]

      const removedIds = new Set([cardId, ...allDescendants])
      const newConnections = state.connections.filter((c) => !removedIds.has(c.source) && !removedIds.has(c.target))
      const newBottomTabs = state.focusModeBottomTabs.filter((t) => !removedIds.has(t.cardId))
      let newBottomActive = state.focusModeActiveBottomTabId
      if (newBottomActive && !newBottomTabs.find((t) => t.id === newBottomActive)) {
        newBottomActive = newBottomTabs[0]?.id || null
      }
      return {
        cards: newCards, connections: newConnections,
        selectedCardId: removedIds.has(state.selectedCardId ?? '') ? null : state.selectedCardId,
        focusModeBottomTabs: newBottomTabs, focusModeActiveBottomTabId: newBottomActive,
      }
    })
  },

  resetCard: (cardId) => {
    const card = get().cards[cardId]
    if (!card) return
    if (card.processId && (card.status === 'running' || card.status === 'spawning')) {
      window.api.stopClaude(card.processId)
    }
    set((state) => {
      const c = state.cards[cardId]
      if (!c) return state
      return {
        cards: { ...state.cards, [cardId]: { ...c,
          messages: [], streamingText: '', currentToolUse: null, sessionId: null, processId: '',
          status: 'idle' as const, costUsd: 0,
          tokenUsage: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, lastInput: 0 },
          completedAt: null, startedAt: Date.now(), filesTouched: undefined,
        } }
      }
    })
  },

  /**
   * Replace the card's message buffer with a single synthetic assistant summary.
   * Snapshots filesTouched so downstream exports still show which files the card touched.
   * Preserves cost/token/childCardIds/status. Used to free memory from completed agents
   * whose full conversation was either persisted to vault or deemed unneeded.
   */
  pruneCardMessages: (cardId, summaryText) => {
    set((state) => {
      const c = state.cards[cardId]
      if (!c) return state
      const snapshottedFiles = c.filesTouched ?? extractFilesTouched(c.messages)
      const summaryMessage: ConversationMessage = {
        id: `prune-summary-${cardId}-${Date.now()}`,
        role: 'assistant',
        content: [{ type: 'text', text: summaryText }],
        timestamp: Date.now(),
      }
      return {
        cards: {
          ...state.cards,
          [cardId]: {
            ...c,
            messages: [summaryMessage],
            streamingText: '',
            currentToolUse: null,
            filesTouched: snapshottedFiles.length > 0 ? snapshottedFiles : c.filesTouched,
          },
        },
      }
    })
  },

  togglePlanMode: (cardId) => {
    set((state) => {
      const card = state.cards[cardId]
      if (!card) return state
      return { cards: { ...state.cards, [cardId]: { ...card, planMode: !card.planMode } } }
    })
  },

  setCardPermissionMode: (cardId, mode) => {
    set((state) => {
      const card = state.cards[cardId]
      if (!card) return state
      return { cards: { ...state.cards, [cardId]: { ...card, permissionMode: mode } } }
    })
  },

  setCardAllowedTools: (cardId, tools) => {
    set((state) => {
      const card = state.cards[cardId]
      if (!card) return state
      return { cards: { ...state.cards, [cardId]: { ...card, allowedTools: tools } } }
    })
  },

  addContextFile: (cardId, filePath) => {
    set((state) => {
      const card = state.cards[cardId]
      if (!card || card.contextFiles.includes(filePath)) return state
      return { cards: { ...state.cards, [cardId]: { ...card, contextFiles: [...card.contextFiles, filePath] } } }
    })
  },

  removeContextFile: (cardId, filePath) => {
    set((state) => {
      const card = state.cards[cardId]
      if (!card) return state
      return { cards: { ...state.cards, [cardId]: { ...card, contextFiles: card.contextFiles.filter((f) => f !== filePath) } } }
    })
  },

  pinFile: (cardId, filePath) => {
    set((state) => {
      const card = state.cards[cardId]
      if (!card || card.pinnedFiles.includes(filePath) || card.pinnedFiles.length >= 10) return state
      return { cards: { ...state.cards, [cardId]: { ...card, pinnedFiles: [...card.pinnedFiles, filePath] } } }
    })
  },

  unpinFile: (cardId, filePath) => {
    set((state) => {
      const card = state.cards[cardId]
      if (!card) return state
      return { cards: { ...state.cards, [cardId]: { ...card, pinnedFiles: card.pinnedFiles.filter((f) => f !== filePath) } } }
    })
  },

  unpinAllFiles: (cardId) => {
    set((state) => {
      const card = state.cards[cardId]
      if (!card) return state
      return { cards: { ...state.cards, [cardId]: { ...card, pinnedFiles: [] } } }
    })
  },

  selectDockedTool: (parentCardId, childCardId) => {
    set((state) => {
      const card = state.cards[parentCardId]
      if (!card || !card.dockedChildIds.includes(childCardId)) return state
      return { cards: { ...state.cards, [parentCardId]: { ...card, activeDockedChildId: childCardId } } }
    })
  },

  collapseDockedToolPanel: (parentCardId) => {
    set((state) => {
      const card = state.cards[parentCardId]
      if (!card) return state
      return { cards: { ...state.cards, [parentCardId]: { ...card, activeDockedChildId: null } } }
    })
  },

  undockTool: (parentCardId, childCardId) => {
    set((state) => {
      const card = state.cards[parentCardId]
      const child = state.cards[childCardId]
      if (!card || !child || !card.dockedChildIds.includes(childCardId)) return state

      const newDockedIds = card.dockedChildIds.filter((id) => id !== childCardId)
      const nextActive = card.activeDockedChildId === childCardId
        ? newDockedIds.find((id) => state.cards[id]?.status === 'running') || newDockedIds[0] || null
        : card.activeDockedChildId

      const position = getZonePosition({
        anchor: card.position || { x: 100, y: 100 },
        anchorSize: { w: 380, h: 400 },
        direction: 'down',
        offset: { x: 440, y: 0 },
        cardSize: { w: 380, h: 400 },
        siblings: (card.childCardIds || [])
          .filter((id) => !newDockedIds.includes(id) && id !== childCardId)
          .map((id) => state.cards[id]).filter(Boolean),
        siblingDefaultSize: { w: 380, h: 400 },
      })

      return {
        cards: {
          ...state.cards,
          [parentCardId]: { ...card, dockedChildIds: newDockedIds, activeDockedChildId: nextActive },
          [childCardId]: { ...child, position },
        },
        connections: [...state.connections, { source: parentCardId, target: childCardId, toolUseId: child.parentToolUseId || `sub-${child.engineId}` }],
      }
    })
  },

  setDockedToolPanelWidth: (parentCardId, width) => {
    set((state) => {
      const card = state.cards[parentCardId]
      if (!card) return state
      const clamped = Math.max(250, Math.min(700, width))
      return { cards: { ...state.cards, [parentCardId]: { ...card, dockedPanelWidth: clamped } } }
    })
  },
})
