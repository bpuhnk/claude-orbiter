import { resolve } from 'path'
import { ToolError } from '@anthropic-ai/sdk/resources/beta/messages'
import type { CardEvent } from '../../../shared/types'
import type { ToolDefinition, ToolContext } from './tool-definition'
import type { PermissionDecision, PermissionDialogContent } from './permission-checker'
import type { PermissionRule } from './permission-rules'
import type { HookEventType, HookEventPayload, HookResult } from '../hooks/hook-events'
import type { SandboxManager } from '../sandbox/sandbox-manager'

// ─── Mutex ───────────────────────────────────────────────────────────

/** Simple mutex to serialize mutating tool execution within a Promise.all() batch. */
class Mutex {
  private locked = false
  private waiters: Array<() => void> = []

  async acquire(): Promise<() => void> {
    while (this.locked) {
      await new Promise<void>((resolve) => this.waiters.push(resolve))
    }
    this.locked = true
    return () => {
      this.locked = false
      const next = this.waiters.shift()
      if (next) next()
    }
  }
}

// ─── Callbacks Interface ─────────────────────────────────────────────

export interface EngineCallbacks {
  emitCardEvent(event: CardEvent): void
  checkPermission(toolName: string, input: Record<string, unknown>, assistantText: string): Promise<PermissionDecision>
  requestPermissionDialog(
    toolUseId: string,
    toolName: string,
    input: Record<string, unknown>,
    content: PermissionDialogContent
  ): Promise<{ decision: string; scope?: string }>
  addPermissionRule(rule: PermissionRule): void
  executeHooks(event: HookEventType, payload: HookEventPayload): Promise<HookResult[]>
  getToolContext(): ToolContext
  getSandbox(): SandboxManager | undefined
  getSessionId(): string
}

// ─── Adapter ─────────────────────────────────────────────────────────

interface RunnableTool {
  name: string
  description?: string
  input_schema: { type: 'object'; properties: Record<string, unknown>; required?: string[] }
  run: (input: Record<string, unknown>) => Promise<string>
  parse: (content: unknown) => Record<string, unknown>
}

/**
 * Wrap a single ToolDefinition as a BetaRunnableTool.
 *
 * The run() method handles the full lifecycle:
 * PreToolUse hook → sandbox check → permission check → execute → PostToolUse hook
 * All CardEvents are emitted via the channel (through callbacks.emitCardEvent).
 */
export function wrapToolAsRunnable(
  toolDef: ToolDefinition,
  callbacks: EngineCallbacks,
  mutex: Mutex
): RunnableTool {
  return {
    name: toolDef.name,
    description: toolDef.description,
    input_schema: toolDef.inputSchema,

    parse(content: unknown): Record<string, unknown> {
      return content as Record<string, unknown>
    },

    async run(input: Record<string, unknown>): Promise<string> {
      const toolUseId = `toolu_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`

      // ── PreToolUse Hook ──
      const preResults = await callbacks.executeHooks('PreToolUse', {
        event: 'PreToolUse',
        sessionId: callbacks.getSessionId(),
        toolName: toolDef.name,
        toolInput: input,
      })
      if (preResults.some((r) => r.blocked)) {
        const reason = preResults.find((r) => r.blocked)?.blockReason || 'Blocked by hook'
        throw new ToolError(`Hook blocked: ${reason}`)
      }

      // ── Sandbox Path Check ──
      const sandbox = callbacks.getSandbox()
      if (sandbox && input.file_path) {
        const cwd = callbacks.getToolContext().cwd
        const filePath = resolve(cwd, input.file_path as string)
        const check = toolDef.isReadOnly ? sandbox.checkRead(filePath) : sandbox.checkWrite(filePath)
        if (!check.allowed) {
          throw new ToolError(check.reason || 'Path restricted by sandbox')
        }
      }

      // ── Permission Check ──
      const decision = await callbacks.checkPermission(toolDef.name, input, '')
      if (!decision.allowed) {
        if (!decision.requiresDialog) {
          throw new ToolError(`Permission denied: ${decision.reason}`)
        }
        // Interactive permission dialog — emit request, await user response
        callbacks.emitCardEvent({
          type: 'permission_request',
          toolUseId,
          toolName: toolDef.name,
          toolInput: input,
          permissionContent: decision.dialogContent,
        })
        const userDecision = await callbacks.requestPermissionDialog(
          toolUseId, toolDef.name, input, decision.dialogContent!
        )
        if (userDecision.decision !== 'allow' && !userDecision.decision.startsWith('allow')) {
          callbacks.emitCardEvent({ type: 'permission_response', toolUseId, permissionDecision: 'deny' })
          throw new ToolError('User denied permission for this operation.')
        }
        if (userDecision.scope) {
          callbacks.addPermissionRule({
            toolName: toolDef.name,
            pattern: userDecision.scope,
            decision: 'allow',
            description: `Allow ${toolDef.name}(${userDecision.scope})`,
          })
        }
        callbacks.emitCardEvent({ type: 'permission_response', toolUseId, permissionDecision: 'allow' })
      }

      // ── Emit tool_use_start ──
      callbacks.emitCardEvent({
        type: 'tool_use_start',
        toolUseId,
        toolName: toolDef.name,
        toolInput: input,
      })

      // ── Execute (with mutex for mutating tools) ──
      const context = callbacks.getToolContext()
      let result
      if (!toolDef.isConcurrencySafe) {
        const release = await mutex.acquire()
        try {
          result = await toolDef.execute(input, context)
        } finally {
          release()
        }
      } else {
        result = await toolDef.execute(input, context)
      }

      // ── Truncate ──
      if (
        toolDef.maxResultChars &&
        typeof result.content === 'string' &&
        result.content.length > toolDef.maxResultChars
      ) {
        result.content =
          result.content.slice(0, toolDef.maxResultChars) +
          `\n\n[Output truncated at ${toolDef.maxResultChars} characters]`
      }

      // ── PostToolUse Hook ──
      const hookEvent = result.isError ? 'PostToolUseFailure' : 'PostToolUse'
      callbacks
        .executeHooks(hookEvent as HookEventType, {
          event: hookEvent as 'PostToolUse',
          sessionId: callbacks.getSessionId(),
          toolName: toolDef.name,
          toolResult: result.content,
        })
        .catch(() => {})

      // ── Emit tool_use_result ──
      callbacks.emitCardEvent({
        type: 'tool_use_result',
        toolUseId,
        toolName: toolDef.name,
        toolResult: result,
      })

      // ── Return to BetaToolRunner ──
      if (result.isError) {
        throw new ToolError(result.content)
      }
      return result.content
    },
  }
}

/**
 * Wrap all ToolDefinitions into BetaRunnableTools with shared mutex.
 */
export function wrapAllToolsAsRunnable(
  toolPool: ToolDefinition[],
  callbacks: EngineCallbacks
): RunnableTool[] {
  const mutex = new Mutex()
  return toolPool.map((toolDef) => wrapToolAsRunnable(toolDef, callbacks, mutex))
}
