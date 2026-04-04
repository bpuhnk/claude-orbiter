import type Anthropic from '@anthropic-ai/sdk'
import type { ToolDefinition } from './tool-definition'
import type { RiskLevel } from './implementations/bash-security'
import { classifyCommand } from './implementations/bash-security'
import { getTool } from './tool-registry'
import type { PermissionRuleStore } from './permission-rules'
import type { PermissionMode } from '../../../shared/types'
import { classifyToolCall } from './permission-classifier'

export interface PermissionDialogContent {
  title: string
  toolName: string
  risk?: RiskLevel
  riskReason?: string
  filePath?: string
  details: string // diff text, command, or file preview
  allowAlwaysAvailable: boolean
  suggestedScope?: string // auto-suggested "Allow Always" scope
}

export interface PermissionDecision {
  allowed: boolean
  reason: string
  requiresDialog: boolean
  dialogContent?: PermissionDialogContent
}

export function checkPermission(
  toolName: string,
  input: Record<string, unknown>,
  permissionMode: PermissionMode,
  ruleStore: PermissionRuleStore
): PermissionDecision {
  // Gate 1: Read-only tools are always allowed
  const tool = getTool(toolName)
  if (tool?.isReadOnly) {
    return { allowed: true, reason: 'Read-only tool', requiresDialog: false }
  }

  // Gate 2: Bash security classification
  if (toolName === 'Bash') {
    const check = classifyCommand((input.command as string) || '')

    if (check.risk === 'blocked') {
      return { allowed: false, reason: `Blocked: ${check.reason}`, requiresDialog: false }
    }

    if (check.risk === 'dangerous') {
      return {
        allowed: false,
        reason: `Dangerous: ${check.reason}`,
        requiresDialog: true,
        dialogContent: {
          title: 'Claude wants to run a dangerous command',
          toolName: 'Bash',
          risk: 'dangerous',
          riskReason: check.reason,
          details: input.command as string,
          allowAlwaysAvailable: false,
        },
      }
    }

    if (check.risk === 'safe' && permissionMode === 'bypassPermissions') {
      return { allowed: true, reason: 'Safe command + bypass mode', requiresDialog: false }
    }
  }

  // Gate 3: Check session rules
  const matchingRule = ruleStore.findMatch(toolName, input)
  if (matchingRule) {
    return {
      allowed: matchingRule.decision === 'allow',
      reason: `Matched rule: ${matchingRule.description}`,
      requiresDialog: false,
    }
  }

  // Gate 4: Permission mode
  if (permissionMode === 'bypassPermissions') {
    return { allowed: true, reason: 'Bypass permissions mode', requiresDialog: false }
  }

  if (permissionMode === 'acceptEdits' && (toolName === 'Edit' || toolName === 'Write')) {
    return { allowed: true, reason: 'Accept edits mode', requiresDialog: false }
  }

  // Gate 5: Ask the user
  return {
    allowed: false,
    reason: 'Requires user approval',
    requiresDialog: true,
    dialogContent: buildDialogContent(toolName, input),
  }
}

function buildDialogContent(
  toolName: string,
  input: Record<string, unknown>
): PermissionDialogContent {
  switch (toolName) {
    case 'Edit':
      return {
        title: 'Claude wants to edit a file',
        toolName: 'Edit',
        filePath: input.file_path as string,
        details: `- ${(input.old_string as string)?.substring(0, 200)}\n+ ${(input.new_string as string)?.substring(0, 200)}`,
        allowAlwaysAvailable: true,
        suggestedScope: suggestPathScope(input.file_path as string),
      }

    case 'Write':
      return {
        title: 'Claude wants to create a file',
        toolName: 'Write',
        filePath: input.file_path as string,
        details: ((input.content as string) || '').substring(0, 500),
        allowAlwaysAvailable: true,
        suggestedScope: suggestPathScope(input.file_path as string),
      }

    case 'Bash': {
      const command = input.command as string
      const check = classifyCommand(command)
      return {
        title: 'Claude wants to run a command',
        toolName: 'Bash',
        risk: check.risk,
        riskReason: check.reason,
        details: command,
        allowAlwaysAvailable: check.risk !== 'dangerous',
        suggestedScope: suggestBashScope(command),
      }
    }

    default:
      return {
        title: `Claude wants to use ${toolName}`,
        toolName,
        details: JSON.stringify(input, null, 2).substring(0, 500),
        allowAlwaysAvailable: true,
      }
  }
}

/** Suggest a path scope for "Allow Always" — parent directory glob */
function suggestPathScope(filePath: string): string {
  const parts = filePath.split('/')
  if (parts.length > 2) {
    // Suggest the parent directory as a glob
    return parts.slice(0, -1).join('/') + '/**'
  }
  return filePath
}

/** Suggest a bash scope for "Allow Always" — command prefix with wildcard */
function suggestBashScope(command: string): string {
  const firstWord = command.trim().split(/\s+/)[0]
  return `${firstWord} *`
}

/**
 * Enhanced permission check with AI classifier.
 * If classifier is enabled and the base check says "ask",
 * run Haiku classification first to potentially auto-approve.
 */
export async function checkPermissionWithClassifier(
  toolName: string,
  input: Record<string, unknown>,
  permissionMode: PermissionMode,
  ruleStore: PermissionRuleStore,
  classifierEnabled: boolean,
  client?: Anthropic,
  conversationSummary?: string
): Promise<PermissionDecision> {
  const decision = checkPermission(toolName, input, permissionMode, ruleStore)

  // If not asking user, or classifier disabled, return as-is
  if (!decision.requiresDialog || !classifierEnabled || !client) {
    return decision
  }

  // Run AI classifier
  const result = await classifyToolCall(
    client, toolName, input, conversationSummary || ''
  )

  if (result.decision === 'allow') {
    return { allowed: true, reason: `Classifier auto-approved: ${result.reason}`, requiresDialog: false }
  }
  if (result.decision === 'deny') {
    return { allowed: false, reason: `Classifier denied: ${result.reason}`, requiresDialog: false }
  }

  // 'ask' — fall through to dialog
  return decision
}
