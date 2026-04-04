import { encodingForModel } from 'js-tiktoken'
import type Anthropic from '@anthropic-ai/sdk'

// Model context windows
const MODEL_CONTEXT_WINDOWS: Record<string, number> = {
  'claude-opus-4-6': 200_000,
  'claude-sonnet-4-6': 200_000,
  'claude-haiku-4-5-20251001': 200_000,
  // Default for unknown models
  default: 200_000,
}

let encoder: ReturnType<typeof encodingForModel> | null = null

function getEncoder() {
  if (!encoder) {
    // Use cl100k_base as approximation — close enough for estimation
    encoder = encodingForModel('gpt-4')
  }
  return encoder
}

/** Estimate token count for a string */
export function estimateTokens(text: string): number {
  try {
    return getEncoder().encode(text).length
  } catch {
    // Fallback: rough character-based estimate
    return Math.ceil(text.length / 4)
  }
}

/** Estimate total tokens in a message array */
export function estimateMessageTokens(messages: Anthropic.MessageParam[]): number {
  let total = 0
  for (const msg of messages) {
    if (typeof msg.content === 'string') {
      total += estimateTokens(msg.content)
    } else if (Array.isArray(msg.content)) {
      for (const block of msg.content) {
        if ('text' in block && typeof block.text === 'string') {
          total += estimateTokens(block.text)
        } else {
          // tool_use, tool_result, etc — rough estimate
          total += estimateTokens(JSON.stringify(block))
        }
      }
    }
    total += 4 // per-message overhead
  }
  return total
}

/** Get context window size for a model */
export function getContextWindow(model: string): number {
  return MODEL_CONTEXT_WINDOWS[model] || MODEL_CONTEXT_WINDOWS.default
}

/** Check if messages are approaching context limit (80% threshold) */
export function isApproachingLimit(messages: Anthropic.MessageParam[], model: string): boolean {
  const estimated = estimateMessageTokens(messages)
  const limit = getContextWindow(model)
  return estimated > limit * 0.8
}
