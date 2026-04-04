export type HookEventType =
  | 'PreToolUse'
  | 'PostToolUse'
  | 'PostToolUseFailure'
  | 'UserPromptSubmit'
  | 'Stop'
  | 'StopFailure'
  | 'SessionStart'
  | 'SessionEnd'
  | 'SubagentStart'
  | 'SubagentStop'
  | 'PreCompact'
  | 'PostCompact'
  | 'Notification'
  | 'CwdChanged'
  | 'FileChanged'
  | 'ConfigChange'

export interface HookEventPayload {
  event: HookEventType
  sessionId: string
  toolName?: string
  toolInput?: Record<string, unknown>
  toolResult?: unknown
  error?: string
  message?: string
  cwd?: string
  filePath?: string
}

export interface HookResult {
  /** Whether the hook succeeded (exit code 0) */
  success: boolean
  /** Whether the hook blocked the operation (exit code 2) */
  blocked: boolean
  /** Stdout parsed as JSON (if valid) or raw text */
  output: unknown
  /** Reason for blocking (from stdout JSON) */
  blockReason?: string
  /** Raw stderr output */
  stderr?: string
}
