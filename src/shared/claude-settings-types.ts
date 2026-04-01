// ─── Claude Code Settings Types ───
// These represent the structure of Claude Code's own settings files:
//   ~/.claude/settings.json (user scope)
//   {project}/.claude/settings.json (project scope)
//   {project}/.claude/settings.local.json (local scope)

export type SettingsScope = 'user' | 'project' | 'local'
export type RuleType = 'allow' | 'deny' | 'ask'

// ─── Hook Configuration ───

export interface HookCommand {
  type: 'command'
  command: string
  timeout?: number
  async?: boolean
  statusMessage?: string
}

export interface HookHttp {
  type: 'http'
  url: string
  timeout?: number
  async?: boolean
  statusMessage?: string
}

export type HookAction = HookCommand | HookHttp

export interface HookEntry {
  matcher?: string
  hooks: HookAction[]
}

// All known hook event names
export const HOOK_EVENTS = [
  'SessionStart', 'SessionEnd', 'CwdChanged',
  'UserPromptSubmit',
  'PreToolUse', 'PostToolUse', 'PostToolUseFailure', 'PermissionRequest',
  'Stop', 'StopFailure', 'SubagentStart', 'SubagentStop',
  'TaskCreated', 'TaskCompleted', 'TeammateIdle',
  'FileChanged', 'ConfigChange', 'InstructionsLoaded',
  'PreCompact', 'PostCompact',
  'Elicitation', 'ElicitationResult',
  'Notification',
] as const

export type HookEventName = typeof HOOK_EVENTS[number]

// Events that have a tool matcher
export const TOOL_MATCHER_EVENTS: HookEventName[] = [
  'PreToolUse', 'PostToolUse', 'PostToolUseFailure', 'PermissionRequest',
]

export interface HookEventCategory {
  label: string
  events: HookEventName[]
}

export const HOOK_EVENT_CATEGORIES: HookEventCategory[] = [
  { label: 'Session', events: ['SessionStart', 'SessionEnd', 'CwdChanged'] },
  { label: 'User Input', events: ['UserPromptSubmit'] },
  { label: 'Tool Execution', events: ['PreToolUse', 'PostToolUse', 'PostToolUseFailure', 'PermissionRequest'] },
  { label: 'Agent Lifecycle', events: ['Stop', 'StopFailure', 'SubagentStart', 'SubagentStop'] },
  { label: 'Task Management', events: ['TaskCreated', 'TaskCompleted', 'TeammateIdle'] },
  { label: 'Files & Config', events: ['FileChanged', 'ConfigChange', 'InstructionsLoaded'] },
  { label: 'Context', events: ['PreCompact', 'PostCompact'] },
  { label: 'MCP', events: ['Elicitation', 'ElicitationResult'] },
  { label: 'Notifications', events: ['Notification'] },
]

// ─── MCP Server Configuration ───

export interface McpServerConfig {
  command?: string
  args?: string[]
  env?: Record<string, string>
  url?: string
  transport?: 'sse'
  headers?: Record<string, string>
}

// ─── Permission Rules ───

export interface PermissionRules {
  allow?: string[]
  deny?: string[]
  ask?: string[]
}

// ─── Claude Settings (top-level structure) ───

export interface ClaudeSettings {
  hooks?: Record<string, HookEntry[]>
  disableAllHooks?: boolean
  mcpServers?: Record<string, McpServerConfig>
  permissions?: PermissionRules
  [key: string]: unknown  // preserve unknown fields
}

// ─── Built-in Tool Reference ───

export interface ToolInfo {
  name: string
  description: string
  requiresApproval: boolean
  category: 'Read' | 'Write' | 'Execute' | 'Network' | 'Interact' | 'Control'
}

export const BUILT_IN_TOOLS: ToolInfo[] = [
  { name: 'Bash', description: 'Shell command execution', requiresApproval: true, category: 'Execute' },
  { name: 'Read', description: 'Read file contents', requiresApproval: false, category: 'Read' },
  { name: 'Edit', description: 'Edit existing files', requiresApproval: true, category: 'Write' },
  { name: 'Write', description: 'Create/overwrite files', requiresApproval: true, category: 'Write' },
  { name: 'Glob', description: 'File pattern matching', requiresApproval: false, category: 'Read' },
  { name: 'Grep', description: 'Content search', requiresApproval: false, category: 'Read' },
  { name: 'WebFetch', description: 'HTTP requests', requiresApproval: true, category: 'Network' },
  { name: 'WebSearch', description: 'Web search', requiresApproval: true, category: 'Network' },
  { name: 'Agent', description: 'Spawn sub-agents', requiresApproval: true, category: 'Execute' },
  { name: 'AskUserQuestion', description: 'Prompt user for input', requiresApproval: true, category: 'Interact' },
  { name: 'ExitPlanMode', description: 'Exit plan mode', requiresApproval: true, category: 'Control' },
  { name: 'NotebookEdit', description: 'Edit Jupyter notebooks', requiresApproval: true, category: 'Write' },
]

// ─── MCP Catalog Template ───

export interface McpServerTemplate {
  name: string
  description: string
  command: string
  args: string[]
  version: string
  requiredEnvVars: { name: string; description: string; placeholder: string }[]
  optionalEnvVars?: { name: string; description: string; default: string }[]
  docsUrl: string
}

// ─── Hook Template ───

export interface HookTemplate {
  name: string
  description: string
  event: HookEventName
  matcher?: string
  hook: HookAction
  action?: 'continue' | 'deny'
}

// ─── Scoped settings for the store ───

export interface ScopedClaudeSettings {
  merged: ClaudeSettings
  user: ClaudeSettings
  project: ClaudeSettings
  local: ClaudeSettings
}
