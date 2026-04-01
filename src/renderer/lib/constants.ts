import type { PermissionMode } from '../../shared/types'

export const CLAUDE_MODELS = [
  { value: 'claude-sonnet-4-6', label: 'Claude Sonnet 4.6', shortLabel: 'Sonnet 4.6' },
  { value: 'claude-opus-4-6', label: 'Claude Opus 4.6', shortLabel: 'Opus 4.6' },
  { value: 'claude-haiku-4-5-20251001', label: 'Claude Haiku 4.5', shortLabel: 'Haiku 4.5' },
]

export const PERMISSION_MODES: readonly { value: PermissionMode; label: string; description: string }[] = [
  { value: 'default', label: 'Default', description: 'Asks for approval on risky operations' },
  { value: 'acceptEdits', label: 'Accept Edits', description: 'Auto-approves file edits, asks for bash' },
  { value: 'bypassPermissions', label: 'Bypass Permissions', description: 'No approval needed (use in trusted projects)' },
]
