import Anthropic from '@anthropic-ai/sdk'
import { estimateMessageTokens, isApproachingLimit } from './token-counter'

const COMPACTION_SYSTEM_PROMPT = `You are a conversation summarizer. Summarize the conversation so far, preserving:
1. Key decisions and their rationale
2. Important code changes, file paths, and technical details
3. Current task context and what remains to be done
4. Any errors encountered and how they were resolved

Be concise but thorough. This summary will replace the conversation history to free up context space.`

const KEEP_RECENT_MESSAGES = 8 // Keep last 4 turns (8 messages: 4 user + 4 assistant)

/**
 * Proactive compaction: check before API call, compact if approaching limit.
 * Returns compacted messages or original if no compaction needed.
 */
export async function proactiveCompaction(
  messages: Anthropic.MessageParam[],
  model: string,
  client: Anthropic,
  compactionModel?: string
): Promise<{ messages: Anthropic.MessageParam[]; compacted: boolean }> {
  if (!isApproachingLimit(messages, model)) {
    return { messages, compacted: false }
  }

  return compact(messages, client, compactionModel || model)
}

/**
 * Reactive compaction: called when API returns 413/context overflow.
 * Always compacts regardless of estimated size.
 */
export async function reactiveCompaction(
  messages: Anthropic.MessageParam[],
  client: Anthropic,
  compactionModel?: string
): Promise<{ messages: Anthropic.MessageParam[]; compacted: boolean }> {
  return compact(messages, client, compactionModel || 'claude-haiku-4-5-20251001')
}

async function compact(
  messages: Anthropic.MessageParam[],
  client: Anthropic,
  compactionModel: string
): Promise<{ messages: Anthropic.MessageParam[]; compacted: boolean }> {
  if (messages.length <= KEEP_RECENT_MESSAGES) {
    return { messages, compacted: false }
  }

  // Split: older messages to summarize, recent messages to keep intact
  const toSummarize = messages.slice(0, -KEEP_RECENT_MESSAGES)
  const toKeep = messages.slice(-KEEP_RECENT_MESSAGES)

  // Build a text representation of older messages for summarization
  const conversationText = toSummarize
    .map((m) => {
      const role = m.role === 'user' ? 'User' : 'Assistant'
      const content =
        typeof m.content === 'string'
          ? m.content
          : Array.isArray(m.content)
            ? m.content
                .map((b) => {
                  if ('text' in b && typeof b.text === 'string') return b.text
                  if ('type' in b && b.type === 'tool_use') return `[Tool: ${(b as unknown as Record<string, unknown>).name}]`
                  if ('type' in b && b.type === 'tool_result') return `[Tool result]`
                  return ''
                })
                .filter(Boolean)
                .join('\n')
            : ''
      return `${role}: ${content}`
    })
    .join('\n\n')

  try {
    const response = await client.messages.create({
      model: compactionModel,
      max_tokens: 4096,
      system: COMPACTION_SYSTEM_PROMPT,
      messages: [{ role: 'user', content: `Summarize this conversation:\n\n${conversationText}` }],
    })

    const summaryText = response.content
      .filter((b): b is Anthropic.TextBlock => b.type === 'text')
      .map((b) => b.text)
      .join('\n')

    // Build compacted message array: summary as first exchange + recent messages
    const compacted: Anthropic.MessageParam[] = [
      {
        role: 'user',
        content: `[Context from earlier in this conversation]\n\n${summaryText}\n\n[End of context summary — the conversation continues below]`,
      },
      {
        role: 'assistant',
        content: 'I understand the context. Let me continue from where we left off.',
      },
      ...toKeep,
    ]

    console.log(
      `[Compaction] Reduced ${messages.length} messages (${estimateMessageTokens(messages)} est. tokens) → ${compacted.length} messages (${estimateMessageTokens(compacted)} est. tokens)`
    )

    return { messages: compacted, compacted: true }
  } catch (err: unknown) {
    console.error('[Compaction] Failed:', (err as Error).message)
    return { messages, compacted: false }
  }
}
