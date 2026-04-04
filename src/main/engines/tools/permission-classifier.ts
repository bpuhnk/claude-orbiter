import Anthropic from '@anthropic-ai/sdk'

const CLASSIFIER_SYSTEM_PROMPT = `You are a security classifier for a code editor's AI assistant. Given a tool call and conversation context, decide if the tool call is safe to auto-approve.

Rules:
- Reading files, searching, and web fetches are always safe
- Writing to files within the project directory is usually safe
- Running common dev commands (npm test, npm run build, git status, etc.) is safe
- Deleting files, force pushing, running unknown scripts, or modifying system files is NOT safe
- Commands that could affect systems outside the project are NOT safe

Respond with ONLY a JSON object:
{"decision": "allow" | "deny" | "ask", "reason": "brief explanation"}

- "allow" = auto-approve (safe operation)
- "deny" = auto-deny (clearly dangerous)
- "ask" = show permission dialog (ambiguous)`

interface ClassifierResult {
  decision: 'allow' | 'deny' | 'ask'
  reason: string
}

/**
 * AI-based permission classifier using Haiku.
 * Evaluates tool calls for safety and auto-approves safe-looking operations.
 */
export async function classifyToolCall(
  client: Anthropic,
  toolName: string,
  toolInput: Record<string, unknown>,
  conversationSummary: string
): Promise<ClassifierResult> {
  try {
    const response = await client.messages.create({
      model: 'claude-haiku-4-5-20251001',
      max_tokens: 200,
      system: CLASSIFIER_SYSTEM_PROMPT,
      messages: [
        {
          role: 'user',
          content: `Tool: ${toolName}\nInput: ${JSON.stringify(toolInput, null, 2)}\n\nRecent conversation context:\n${conversationSummary.substring(0, 1000)}`,
        },
      ],
    })

    const text = response.content
      .filter((b): b is Anthropic.TextBlock => b.type === 'text')
      .map((b) => b.text)
      .join('')

    // Parse JSON response
    const match = text.match(/\{[\s\S]*\}/)
    if (match) {
      const parsed = JSON.parse(match[0]) as ClassifierResult
      if (['allow', 'deny', 'ask'].includes(parsed.decision)) {
        return parsed
      }
    }

    // Fallback if parsing fails — ask the user
    return { decision: 'ask', reason: 'Classifier could not determine safety' }
  } catch {
    // On any error, fall back to asking the user
    return { decision: 'ask', reason: 'Classifier unavailable' }
  }
}
