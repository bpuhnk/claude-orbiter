// ─── CLI Event Processor ───
// Processes CLI events for card state updates. Extracted from orbiter-store.ts
// to keep the card slice focused on state management.

import type {
  CardState,
  CLIEvent,
  CLIAssistantEvent,
  CLIStreamEvent,
  CLIResultEvent,
  CLIRateLimitEvent,
  ConversationMessage,
  MessageContent,
} from '../../../shared/types'
import { bufferStreamingText, flushStreamingBuffers } from './streaming-buffer'

// Cleanup functions for SDK event listeners
export const sdkEventCleanups = new Map<string, () => void>()

// Buffer for sub-agent events that arrive before the child card is created
export const pendingSubAgentEvents = new Map<string, { processId: string; event: CLIEvent }[]>()

// Cards waiting to auto-send a permission retry message when their turn completes
export const pendingPermissionRetry = new Set<string>()

export function findCardByProcessId(cards: Record<string, CardState>, processId: string): CardState | undefined {
  return Object.values(cards).find((c) => c.processId === processId && c.parentCardId === null)
}

export function findCardByToolUseId(cards: Record<string, CardState>, toolUseId: string): CardState | undefined {
  return Object.values(cards).find((c) => c.parentToolUseId === toolUseId)
}

type SetFn = (fn: (state: { cards: Record<string, CardState> }) => Partial<{ cards: Record<string, CardState> }>) => void

export function processEventForCard(
  cardId: string,
  event: CLIEvent,
  set: SetFn
): void {
  switch (event.type) {
    case 'system': {
      if ('subtype' in event && event.subtype === 'init') {
        set((state) => ({
          cards: {
            ...state.cards,
            [cardId]: {
              ...state.cards[cardId],
              status: 'running',
              sessionId: (event as { session_id?: string }).session_id,
              model: (event as { model?: string }).model
            }
          }
        }))
      } else if ('subtype' in event && event.subtype === 'permission_request') {
        const permEvent = event as import('../../../shared/types').CLIPermissionRequestEvent
        const filePath = typeof permEvent.tool_input?.file_path === 'string'
          ? permEvent.tool_input.file_path as string
          : undefined
        const permMsg: ConversationMessage = {
          id: `cli-perm-${permEvent.id}`,
          role: 'system',
          content: [{
            type: 'cli_permission',
            requestId: permEvent.id,
            toolName: permEvent.tool_name,
            filePath,
            resolved: false,
          }],
          timestamp: Date.now(),
        }
        set((state) => {
          const card = state.cards[cardId]
          if (!card) return state
          return {
            cards: {
              ...state.cards,
              [cardId]: { ...card, messages: [...card.messages, permMsg] }
            }
          }
        })
      }
      break
    }

    case 'assistant': {
      const assistantEvent = event as CLIAssistantEvent
      const contents: MessageContent[] = []

      for (const block of assistantEvent.message.content) {
        if (block.type === 'text') {
          contents.push({ type: 'text', text: block.text })
        } else if (block.type === 'thinking') {
          contents.push({ type: 'thinking', thinking: block.thinking })
        } else if (block.type === 'tool_use') {
          contents.push({
            type: 'tool_use',
            id: block.id,
            name: block.name,
            input: block.input
          })
        }
      }

      if (contents.length === 0) break

      const msg: ConversationMessage = {
        id: assistantEvent.message.id,
        role: 'assistant',
        content: contents,
        timestamp: Date.now()
      }

      // Track current tool use
      const toolUseBlock = assistantEvent.message.content.find((b) => b.type === 'tool_use')
      const currentToolUse = toolUseBlock?.type === 'tool_use'
        ? { id: toolUseBlock.id, name: toolUseBlock.name, input: toolUseBlock.input, startedAt: Date.now() }
        : null

      // Update token usage
      const usage = assistantEvent.message.usage

      set((state) => {
        const card = state.cards[cardId]
        if (!card) return state

        // Merge content blocks when updating a message with the same ID
        const existingIdx = card.messages.findIndex((m) => m.id === msg.id)
        let mergedMsg = msg
        if (existingIdx >= 0) {
          const existing = card.messages[existingIdx]
          const newBlockIds = new Set(msg.content.filter((c) => 'id' in c).map((c) => (c as { id: string }).id))
          const newHasText = msg.content.some((c) => c.type === 'text')
          const newHasThinking = msg.content.some((c) => c.type === 'thinking')
          const preserved = existing.content.filter((c) => {
            if (c.type === 'text' && newHasText) return false
            if (c.type === 'thinking' && newHasThinking) return false
            if (c.type === 'tool_use' && newBlockIds.has((c as { id: string }).id)) return false
            return true
          })
          mergedMsg = { ...msg, content: [...preserved, ...msg.content] }
        }

        // If streamingText was showing but the assistant event has no text block, preserve it
        if (card.streamingText && !mergedMsg.content.some((c) => c.type === 'text')) {
          mergedMsg = { ...mergedMsg, content: [{ type: 'text' as const, text: card.streamingText }, ...mergedMsg.content] }
        }

        const messages = existingIdx >= 0
          ? card.messages.map((m, i) => i === existingIdx ? mergedMsg : m)
          : [...card.messages, mergedMsg]
        return {
          cards: {
            ...state.cards,
            [cardId]: {
              ...card,
              messages,
              streamingText: '',
              currentToolUse: currentToolUse || card.currentToolUse,
              tokenUsage: {
                input: card.tokenUsage.input + (usage?.input_tokens || 0),
                output: card.tokenUsage.output + (usage?.output_tokens || 0),
                cacheRead: card.tokenUsage.cacheRead + (usage?.cache_read_input_tokens || 0),
                cacheWrite: card.tokenUsage.cacheWrite + (usage?.cache_creation_input_tokens || 0),
                lastInput: usage?.input_tokens || card.tokenUsage.lastInput
              }
            }
          }
        }
      })
      break
    }

    case 'stream_event': {
      const streamEvent = event as CLIStreamEvent
      if (
        streamEvent.event.type === 'content_block_delta' &&
        streamEvent.event.delta?.type === 'text_delta' &&
        streamEvent.event.delta.text
      ) {
        bufferStreamingText(cardId, streamEvent.event.delta.text)
      }
      break
    }

    case 'user': {
      const userEvent = event as { message: { content: Array<{ type: string; tool_use_id?: string; content?: string | Array<{ type: string; text: string }>; is_error?: boolean }> } }
      set((state) => {
        const card = state.cards[cardId]
        if (!card) return state

        const newMessages = [...card.messages]
        for (const block of userEvent.message.content) {
          if (block.type === 'tool_result' && block.tool_use_id) {
            let resultText = ''
            if (typeof block.content === 'string') {
              resultText = block.content
            } else if (Array.isArray(block.content)) {
              resultText = block.content.map((c) => c.text || '').join('\n')
            }
            if (resultText) {
              newMessages.push({
                id: `result-${block.tool_use_id}`,
                role: 'user',
                content: [{
                  type: 'tool_result',
                  toolUseId: block.tool_use_id,
                  content: resultText.substring(0, 2000),
                  isError: block.is_error
                }],
                timestamp: Date.now()
              })

              // Detect CLI permission denial → show inline permission prompt
              const isPermissionError = block.is_error && (
                resultText.includes("haven't granted it yet") ||
                resultText.includes('requires approval') ||
                resultText.includes('requires permission') ||
                resultText.includes('not yet been allowed')
              )
              if (isPermissionError) {
                const toolName = card.currentToolUse?.name || 'Write'
                const pathMatch = resultText.match(/permissions to \w+ (?:to|from|in) ([^,\n]+?),? but/)
                  || resultText.match(/(?:file|path)[:\s]+([^\s,\n]+)/)
                const filePath = pathMatch ? pathMatch[1].trim() : undefined
                const alreadyHasPrompt = card.messages.some(
                  (m) => m.content.some((c) => c.type === 'cli_permission' && c.requestId === block.tool_use_id)
                )
                if (!alreadyHasPrompt) {
                  newMessages.push({
                    id: `cli-perm-${block.tool_use_id}`,
                    role: 'system',
                    content: [{
                      type: 'cli_permission',
                      requestId: block.tool_use_id!,
                      toolName,
                      filePath,
                      resolved: false,
                    }],
                    timestamp: Date.now() + 1,
                  })
                  // Only stop root cards — sub-agent cards share the parent process
                  // and stopping it would kill the entire tree
                  if (card.processId && !card.parentCardId) {
                    window.api.stopClaude(card.processId)
                  }
                }
              }
            }
          }
        }

        return {
          cards: {
            ...state.cards,
            [cardId]: { ...card, messages: newMessages, currentToolUse: null }
          }
        }
      })
      break
    }

    case 'rate_limit_event': {
      const rle = event as CLIRateLimitEvent
      const retrySec = typeof rle.retry_after === 'number' ? rle.retry_after : null
      const retryMsg = retrySec ? `Rate limited — retrying in ${Math.ceil(retrySec)}s` : 'Rate limited — waiting to retry...'
      set((state) => {
        const card = state.cards[cardId]
        if (!card) return state
        return {
          cards: {
            ...state.cards,
            [cardId]: {
              ...card,
              currentToolUse: {
                id: 'rate-limit',
                name: 'RateLimit',
                input: { message: retryMsg },
                startedAt: Date.now()
              }
            }
          }
        }
      })
      break
    }

    case 'result': {
      flushStreamingBuffers()
      const resultEvent = event as CLIResultEvent
      set((state) => {
        const card = state.cards[cardId]
        if (!card) return state
        return {
          cards: {
            ...state.cards,
            [cardId]: {
              ...card,
              status: resultEvent.is_error ? 'error' : 'idle',
              costUsd: resultEvent.total_cost_usd || card.costUsd,
              currentToolUse: null,
              streamingText: ''
            }
          }
        }
      })
      break
    }
  }
}
