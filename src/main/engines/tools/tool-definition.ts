import type { CardEvent } from '../../../shared/types'

export interface ToolDefinition {
  /** Tool name — must match what Claude sends in tool_use.name */
  name: string

  /** Description sent to the API — tells Claude what this tool does */
  description: string

  /** JSON Schema for the tool's input parameters */
  inputSchema: {
    type: 'object'
    properties: Record<string, unknown>
    required?: string[]
  }

  /** Execute the tool and return a result */
  execute(input: Record<string, unknown>, context: ToolContext): Promise<ToolResult>

  /** Can this tool run concurrently with other tools? (read-only = yes) */
  isConcurrencySafe: boolean

  /** Does this tool only read, never modify? */
  isReadOnly: boolean

  /** Does this tool need UI interaction? */
  requiresUserInteraction?: boolean

  /** Does this tool require permission before execution? (write tools = yes) */
  requiresPermission?: boolean

  /** Maximum result size in characters before truncation */
  maxResultChars?: number
}

export interface SubAgentConfig {
  prompt: string
  model?: string
  systemPrompt?: string
  tools?: string[]
  maxTurns?: number
  label?: string
  icon?: string
  templateId?: string
}

export interface SubAgentResult {
  text: string
  engineId: string
  usage: {
    inputTokens: number
    outputTokens: number
    cacheReadTokens: number
    cacheWriteTokens: number
  }
}

export interface ToolContext {
  /** Working directory for file operations */
  cwd: string
  /** Abort signal for cancellation */
  signal: AbortSignal
  /** Callback to yield progress events to the card UI */
  onProgress: (event: CardEvent) => void
  /** For AskUserQuestion: callback that waits for user response */
  waitForUserResponse?: (question: UserQuestion) => Promise<string>
  /** Spawn a visible sub-agent card on the canvas and wait for its result */
  spawnSubAgent?: (config: SubAgentConfig) => Promise<SubAgentResult>
}

export interface ToolResult {
  content: string
  isError?: boolean
}

export interface UserQuestion {
  question: string
  options?: string[]
  allowFreeform?: boolean
}

export interface ToolUseBlock {
  type: 'tool_use'
  id: string
  name: string
  input: Record<string, unknown>
}
