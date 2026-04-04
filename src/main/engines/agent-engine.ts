import type { CardEvent } from '../../shared/types'

export interface AgentEngine {
  /** Unique engine instance ID */
  readonly id: string

  /** Engine type identifier */
  readonly type: 'cli' | 'sdk'

  /** Send a message and receive streaming events */
  sendMessage(message: string): AsyncGenerator<CardEvent>

  /** Abort the current operation */
  abort(): void

  /** Get conversation history */
  getMessages(): Array<{ role: 'user' | 'assistant'; content: string }>

  /** Get cumulative token usage */
  getUsage(): {
    inputTokens: number
    outputTokens: number
    cacheReadTokens?: number
    cacheWriteTokens?: number
    costUsd?: number
  }

  /** Get session ID (for persistence/resume) */
  getSessionId(): string

  /** Current engine status */
  getStatus(): 'idle' | 'running' | 'error' | 'stopped'

  /** Clean up resources */
  destroy(): void
}
