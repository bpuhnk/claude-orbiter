import Anthropic from '@anthropic-ai/sdk'
import type { AgentEngine } from './agent-engine'
import type { CardEvent } from '../../shared/types'
import type { AuthConfig } from '../auth-manager'
import type { ToolDefinition, ToolContext, ToolUseBlock, UserQuestion } from './tools/tool-definition'
import type { PermissionMode } from '../../shared/types'
import { assembleToolPool, buildApiToolDefinitions } from './tools/tool-registry'
import { executeTools } from './tools/tool-executor'
import { checkPermissionWithClassifier } from './tools/permission-checker'
import { PermissionRuleStore } from './tools/permission-rules'
import { McpServerManager } from './mcp/mcp-server-manager'
import { wrapAllMcpTools } from './mcp/mcp-tool-adapter'
import { loadHooks } from './hooks/hook-loader'
import { executeHooks } from './hooks/hook-executor'
import type { HookMap } from './hooks/hook-loader'
import { proactiveCompaction, reactiveCompaction } from './context/compaction'
import { mergeClaudeMdInstructions } from './context/claude-md-loader'
import { SandboxManager } from './sandbox/sandbox-manager'
import * as settingsManager from '../settings-manager'

export interface SdkEngineConfig {
  auth: AuthConfig
  model: string
  systemPrompt?: string
  cwd?: string
  allowedTools?: string[]
  maxTurns?: number
  permissionMode?: PermissionMode
}

export class SdkEngine implements AgentEngine {
  readonly type = 'sdk' as const
  readonly id: string

  private client: Anthropic
  private messages: Anthropic.MessageParam[] = []
  private abortController: AbortController | null = null
  private status: 'idle' | 'running' | 'error' | 'stopped' = 'idle'
  private model: string
  private systemPrompt?: string
  private cwd: string
  private allowedTools?: string[]
  private maxTurns: number
  private cumulativeUsage = {
    inputTokens: 0,
    outputTokens: 0,
    cacheReadTokens: 0,
    cacheWriteTokens: 0,
    costUsd: 0,
  }

  private permissionMode: PermissionMode
  private ruleStore = new PermissionRuleStore()
  private mcpManager: McpServerManager
  private hookMap: HookMap
  private sandbox: SandboxManager
  private planMode = false

  // Pending user question responses (toolUseId → resolve function)
  private pendingQuestions = new Map<string, (response: string) => void>()
  // Pending permission responses
  private pendingPermissions = new Map<string, (decision: string, scope?: string) => void>()

  constructor(config: SdkEngineConfig) {
    this.id = `sdk-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`
    this.model = config.model
    this.systemPrompt = config.systemPrompt
    this.cwd = config.cwd || process.cwd()
    this.allowedTools = config.allowedTools
    this.maxTurns = config.maxTurns || 50
    this.permissionMode = config.permissionMode || 'default'
    this.client = this.buildClient(config.auth)

    // Initialize Phase 6 systems
    this.mcpManager = new McpServerManager()
    this.hookMap = loadHooks(this.cwd !== '~' ? this.cwd : undefined)

    const sdkSettings = settingsManager.getSettings().sdk
    this.sandbox = new SandboxManager({
      mode: sdkSettings?.sandboxMode || 'permissive',
      projectRoot: this.cwd !== '~' ? this.cwd : process.cwd(),
    })

    // Load CLAUDE.md instructions and merge into system prompt
    if (this.cwd && this.cwd !== '~') {
      const claudeMdInstructions = mergeClaudeMdInstructions(this.cwd)
      if (claudeMdInstructions) {
        this.systemPrompt = this.systemPrompt
          ? `${this.systemPrompt}\n\n${claudeMdInstructions}`
          : claudeMdInstructions
      }
    }

    // Fire SessionStart hook
    executeHooks('SessionStart', { event: 'SessionStart', sessionId: this.id }, this.hookMap).catch(() => {})

    // Connect MCP servers asynchronously (don't block construction)
    this.initMcp().catch((err) => console.error('[SDK] MCP init failed:', err))
  }

  private buildClient(auth: AuthConfig): Anthropic {
    switch (auth.type) {
      case 'api-key':
        return new Anthropic({ apiKey: auth.apiKey, maxRetries: 0 })

      case 'cli':
        return new Anthropic({ apiKey: auth.accessToken, maxRetries: 0 })

      case 'bedrock':
        return new Anthropic({
          apiKey: auth.awsAccessKeyId,
          baseURL: `https://bedrock-runtime.${auth.awsRegion}.amazonaws.com`,
          maxRetries: 0,
        })

      case 'vertex':
        return new Anthropic({
          apiKey: 'vertex',
          baseURL: `https://${auth.gcpRegion}-aiplatform.googleapis.com`,
          maxRetries: 0,
        })

      case 'foundry':
        return new Anthropic({ apiKey: auth.foundryApiKey, maxRetries: 0 })

      default:
        throw new Error(`Unsupported auth type: ${auth.type}`)
    }
  }

  private async initMcp(): Promise<void> {
    try {
      // Read MCP server configs from Claude's settings
      const claudeSettingsPath = this.cwd !== '~'
        ? require('path').join(this.cwd, '.claude', 'settings.json')
        : require('path').join(require('os').homedir(), '.claude', 'settings.json')

      let mcpServers: Record<string, unknown> = {}
      try {
        const raw = require('fs').readFileSync(claudeSettingsPath, 'utf-8')
        const settings = JSON.parse(raw)
        mcpServers = settings.mcpServers || {}
      } catch { /* no settings file */ }

      if (Object.keys(mcpServers).length > 0) {
        await this.mcpManager.connectAll(mcpServers as Record<string, any>)
      }
    } catch (err: unknown) {
      console.error('[SDK] MCP initialization error:', (err as Error).message)
    }
  }

  /** Resolve a pending permission request from IPC */
  resolvePermission(toolUseId: string, decision: string, scope?: string): void {
    const resolve = this.pendingPermissions.get(toolUseId)
    if (resolve) {
      resolve(decision, scope)
      this.pendingPermissions.delete(toolUseId)
    }
  }

  /** Resolve a pending AskUserQuestion from IPC */
  resolveUserQuestion(toolUseId: string, response: string): void {
    // Try the specific toolUseId first, then the catch-all '*'
    const resolve = this.pendingQuestions.get(toolUseId) || this.pendingQuestions.get('*')
    if (resolve) {
      resolve(response)
      this.pendingQuestions.delete(toolUseId)
      this.pendingQuestions.delete('*')
    }
  }

  async *sendMessage(message: string): AsyncGenerator<CardEvent> {
    // Handle image messages — parse content blocks from JSON payload
    if (message.startsWith('__IMAGE_MESSAGE__')) {
      try {
        const payload = JSON.parse(message.slice('__IMAGE_MESSAGE__'.length))
        const contentBlocks: Anthropic.Messages.ContentBlockParam[] = []
        // Add images first
        if (Array.isArray(payload.images)) {
          for (const img of payload.images) {
            contentBlocks.push({
              type: 'image',
              source: {
                type: 'base64',
                media_type: img.source.media_type,
                data: img.source.data,
              },
            })
          }
        }
        // Add text
        if (payload.text) {
          contentBlocks.push({ type: 'text', text: payload.text })
        } else if (contentBlocks.length > 0) {
          contentBlocks.push({ type: 'text', text: 'What do you see in this image?' })
        }
        this.messages.push({ role: 'user', content: contentBlocks })
      } catch {
        this.messages.push({ role: 'user', content: message })
      }
    } else {
      this.messages.push({ role: 'user', content: message })
    }
    this.abortController = new AbortController()
    this.status = 'running'
    yield { type: 'status', status: 'running' }

    // Build tool pool — native tools + MCP tools, filtered by plan mode
    let toolPool: ToolDefinition[] = assembleToolPool(this.allowedTools)

    // Plan mode: restrict to read-only tools
    if (this.planMode) {
      toolPool = toolPool.filter((t) => t.isReadOnly)
    }

    // Add MCP tools
    try {
      const mcpTools = await wrapAllMcpTools(this.mcpManager)
      toolPool = [...toolPool, ...mcpTools]
    } catch { /* MCP not available */ }

    const toolMap = new Map(toolPool.map((t) => [t.name, t]))
    const apiTools =
      toolPool.length > 0
        ? (buildApiToolDefinitions(toolPool) as Anthropic.Messages.Tool[])
        : undefined

    // Proactive context compaction
    const sdkSettings = settingsManager.getSettings().sdk
    const compactionResult = await proactiveCompaction(
      this.messages, this.model, this.client,
      sdkSettings?.compactionModel || undefined
    )
    if (compactionResult.compacted) {
      this.messages = compactionResult.messages
      await executeHooks('PostCompact', { event: 'PostCompact', sessionId: this.id }, this.hookMap).catch(() => {})
    }

    const context: ToolContext & { sandbox?: SandboxManager; engineConfig?: SdkEngineConfig; depth?: number } = {
      cwd: this.cwd,
      signal: this.abortController!.signal,
      sandbox: this.sandbox,
      engineConfig: { auth: this.client as unknown as AuthConfig, model: this.model, systemPrompt: this.systemPrompt, cwd: this.cwd, allowedTools: this.allowedTools, permissionMode: this.permissionMode },
      depth: 1,
      onProgress: () => {}, // tool progress events forwarded via executeTools generator
      waitForUserResponse: (question: UserQuestion) => {
        return new Promise<string>((resolve) => {
          // Use a well-known key — only one question active at a time
          // The renderer resolves via resolveUserQuestion with any toolUseId,
          // and we also store under '*' as a catch-all
          this.pendingQuestions.set('*', resolve)
        })
      },
    }

    try {
      // Agentic loop: call API → execute tools → repeat until done
      let turnCount = 0

      while (turnCount < this.maxTurns) {
        turnCount++

        // Build API parameters — include extended thinking if enabled
        const apiParams: Record<string, unknown> = {
          model: this.model,
          max_tokens: 8192,
          system: this.planMode
            ? `${this.systemPrompt || ''}\n\nYou are in plan mode. Only use read-only tools (Read, Glob, Grep, WebFetch, WebSearch, AskUserQuestion). Do NOT edit files, write files, or run commands. Focus on analysis and planning.`
            : this.systemPrompt,
          messages: this.messages,
          tools: apiTools,
        }

        if (sdkSettings?.extendedThinking) {
          (apiParams as Record<string, unknown>).thinking = {
            type: 'enabled',
            budget_tokens: sdkSettings.thinkingBudget || 10000,
          }
        }

        // API call with rate limit retry
        let finalMessage: Anthropic.Messages.Message | null = null
        let fullText = ''
        const MAX_RATE_RETRIES = 5

        console.log(`[SDK] API call — turn ${turnCount}, messages: ${this.messages.length}, tools: ${apiTools?.length || 0}`)

        for (let attempt = 0; attempt <= MAX_RATE_RETRIES; attempt++) {
          try {
            const stream = this.client.messages.stream(
              apiParams as Anthropic.Messages.MessageStreamParams,
              { signal: this.abortController!.signal }
            )

            for await (const event of stream) {
              if (event.type === 'content_block_delta') {
                if (event.delta.type === 'text_delta') {
                  fullText += event.delta.text
                  yield { type: 'text_delta', text: event.delta.text }
                }
                const deltaAny = event.delta as unknown as Record<string, string>
                if (deltaAny.type === 'thinking_delta') {
                  yield { type: 'thinking_delta', thinking: deltaAny.thinking }
                }
              }
            }

            finalMessage = await stream.finalMessage()
            break // success — exit retry loop
          } catch (apiErr: unknown) {
            const apiError = apiErr as Error & {
              status?: number
              headers?: Record<string, string>
              response?: { headers?: { get?: (key: string) => string | null } }
              error?: { error?: { type?: string }; type?: string }
            }

            console.log('[SDK] API error:', apiError.status, apiError.error?.error?.type || apiError.error?.type, apiError.message?.substring(0, 200))

            // Check for rate limit (429) or overloaded (529)
            const errorType = apiError.error?.error?.type || apiError.error?.type
            const isRateLimit = apiError.status === 429 || apiError.status === 529
              || errorType === 'rate_limit_error'
              || errorType === 'overloaded_error'

            if (!isRateLimit || attempt >= MAX_RATE_RETRIES) {
              throw apiErr
            }

            // Parse retry-after header — check multiple possible locations
            const retryAfterHeader =
              apiError.headers?.['retry-after'] ||
              apiError.response?.headers?.get?.('retry-after') ||
              null
            const retryAfterSec = retryAfterHeader ? parseFloat(retryAfterHeader) : null
            // Use retry-after or exponential backoff (minimum 10s to avoid hammering)
            const waitSec = retryAfterSec || Math.min(2 ** attempt * 10, 120) // 10s, 20s, 40s, 80s, 120s

            console.log(`[SDK] Rate limited — waiting ${waitSec}s (retry-after header: ${retryAfterHeader})`)

            yield {
              type: 'text_delta',
              text: `\n\n> Rate limited (HTTP ${apiError.status || '?'}: ${errorType || 'unknown'}) — retrying in ${Math.ceil(waitSec)}s (attempt ${attempt + 1}/${MAX_RATE_RETRIES})...\n\n`,
            }

            // Wait with abort support
            await new Promise<void>((resolve, reject) => {
              const abortHandler = () => {
                clearTimeout(timer)
                reject(Object.assign(new Error('Aborted'), { name: 'AbortError' }))
              }
              const timer = setTimeout(() => {
                this.abortController?.signal.removeEventListener('abort', abortHandler)
                resolve()
              }, waitSec * 1000)
              this.abortController?.signal.addEventListener('abort', abortHandler, { once: true })
            })
          }
        }

        if (!finalMessage) {
          throw new Error('Rate limit retries exhausted')
        }

        // Extract tool_use blocks
        const toolUseBlocks: ToolUseBlock[] = []
        for (const block of finalMessage.content) {
          if (block.type === 'tool_use') {
            toolUseBlocks.push({
              type: 'tool_use',
              id: block.id,
              name: block.name,
              input: block.input as Record<string, unknown>,
            })
          }
        }

        // Add assistant message to history
        this.messages.push({ role: 'assistant', content: finalMessage.content })
        this.updateUsage(finalMessage.usage)

        // No tool calls → Claude is done
        if (toolUseBlocks.length === 0) {
          if (fullText) {
            yield { type: 'text_complete', text: fullText }
          }
          break
        }

        // Yield text_complete for any text before tool calls
        if (fullText) {
          yield { type: 'text_complete', text: fullText }
        }

        // Fire PreToolUse hooks, check permissions, execute tools
        const toolResults: Anthropic.Messages.ToolResultBlockParam[] = []
        const approvedBlocks: ToolUseBlock[] = []

        // Permission gate + hooks — check each tool before execution
        for (const block of toolUseBlocks) {
          // Fire PreToolUse hook
          const preHookResults = await executeHooks('PreToolUse', {
            event: 'PreToolUse', sessionId: this.id,
            toolName: block.name, toolInput: block.input,
          }, this.hookMap)
          const hookBlocked = preHookResults.some((r) => r.blocked)
          if (hookBlocked) {
            const reason = preHookResults.find((r) => r.blocked)?.blockReason || 'Blocked by hook'
            toolResults.push({
              type: 'tool_result', tool_use_id: block.id,
              content: `Hook blocked: ${reason}`, is_error: true,
            })
            continue
          }
          const decision = await checkPermissionWithClassifier(
            block.name,
            block.input,
            this.permissionMode,
            this.ruleStore,
            sdkSettings?.classifierEnabled || false,
            this.client,
            fullText.substring(0, 500)
          )

          if (decision.allowed) {
            approvedBlocks.push(block)
            continue
          }

          if (!decision.requiresDialog) {
            // Silently denied (blocked command or not in profile)
            toolResults.push({
              type: 'tool_result',
              tool_use_id: block.id,
              content: `Permission denied: ${decision.reason}`,
              is_error: true,
            })
            continue
          }

          // Show permission dialog and wait for user response
          yield {
            type: 'permission_request',
            toolUseId: block.id,
            toolName: block.name,
            toolInput: block.input,
            permissionContent: decision.dialogContent,
          }

          const userDecision = await new Promise<{ decision: string; scope?: string }>(
            (resolve) => {
              this.pendingPermissions.set(block.id, (d, s) => resolve({ decision: d, scope: s }))
            }
          )

          if (userDecision.decision === 'allow' || userDecision.decision.startsWith('allow')) {
            approvedBlocks.push(block)
            // Save "Allow Always" rule if scope provided
            if (userDecision.scope) {
              this.ruleStore.addRule({
                toolName: block.name,
                pattern: userDecision.scope,
                decision: 'allow',
                description: `Allow ${block.name}(${userDecision.scope})`,
              })
            }
            yield { type: 'permission_response', toolUseId: block.id, permissionDecision: 'allow' }
          } else {
            toolResults.push({
              type: 'tool_result',
              tool_use_id: block.id,
              content: 'User denied permission for this operation.',
              is_error: true,
            })
            yield { type: 'permission_response', toolUseId: block.id, permissionDecision: 'deny' }
          }
        }

        // Execute approved tools
        for await (const toolEvent of executeTools(approvedBlocks, toolMap, context)) {
          yield toolEvent

          if (toolEvent.type === 'tool_use_result' && toolEvent.toolUseId) {
            const resultContent =
              typeof toolEvent.toolResult === 'object' && toolEvent.toolResult !== null
                ? (toolEvent.toolResult as { content?: string; isError?: boolean })
                : { content: String(toolEvent.toolResult) }

            toolResults.push({
              type: 'tool_result',
              tool_use_id: toolEvent.toolUseId,
              content:
                typeof resultContent.content === 'string'
                  ? resultContent.content
                  : JSON.stringify(resultContent),
              is_error: resultContent.isError,
            })

            // Fire PostToolUse hook
            const hookEvent = resultContent.isError ? 'PostToolUseFailure' : 'PostToolUse'
            executeHooks(hookEvent as 'PostToolUse' | 'PostToolUseFailure', {
              event: hookEvent as 'PostToolUse',
              sessionId: this.id,
              toolName: toolEvent.toolName,
              toolResult: resultContent.content,
            }, this.hookMap).catch(() => {})
          }
        }

        // Add tool results as a user message and loop
        this.messages.push({ role: 'user', content: toolResults })
      }

      // Done
      yield {
        type: 'usage',
        usage: {
          inputTokens: this.cumulativeUsage.inputTokens,
          outputTokens: this.cumulativeUsage.outputTokens,
          cacheReadTokens: this.cumulativeUsage.cacheReadTokens,
          cacheWriteTokens: this.cumulativeUsage.cacheWriteTokens,
        },
      }

      // Fire Stop hook
      executeHooks('Stop', { event: 'Stop', sessionId: this.id }, this.hookMap).catch(() => {})

      this.status = 'idle'
      yield { type: 'status', status: 'idle' }
    } catch (err: unknown) {
      const error = err as Error & { name?: string }

      if (error.name === 'AbortError') {
        this.status = 'idle'
        yield { type: 'status', status: 'idle' }
        return
      }

      this.status = 'error'
      yield { type: 'error', error: error.message || 'Unknown error' }
      yield { type: 'status', status: 'error' }
    } finally {
      this.abortController = null
    }
  }

  private updateUsage(usage: Anthropic.Messages.Usage): void {
    this.cumulativeUsage.inputTokens += usage.input_tokens
    this.cumulativeUsage.outputTokens += usage.output_tokens
    const usageAny = usage as unknown as Record<string, number>
    if ('cache_creation_input_tokens' in usage) {
      this.cumulativeUsage.cacheWriteTokens += usageAny.cache_creation_input_tokens || 0
    }
    if ('cache_read_input_tokens' in usage) {
      this.cumulativeUsage.cacheReadTokens += usageAny.cache_read_input_tokens || 0
    }
  }

  abort(): void {
    this.abortController?.abort()
  }

  getMessages(): Array<{ role: 'user' | 'assistant'; content: string }> {
    return this.messages.map((m) => ({
      role: m.role as 'user' | 'assistant',
      content: typeof m.content === 'string' ? m.content : JSON.stringify(m.content),
    }))
  }

  getUsage() {
    return { ...this.cumulativeUsage }
  }

  getSessionId(): string {
    return this.id
  }

  getStatus() {
    return this.status
  }

  destroy(): void {
    this.abort()
    this.status = 'stopped'
    // Reject any pending questions and permissions
    for (const [, resolve] of this.pendingQuestions) {
      resolve('[User cancelled]')
    }
    this.pendingQuestions.clear()
    for (const [, resolve] of this.pendingPermissions) {
      resolve('deny')
    }
    this.pendingPermissions.clear()
    // Fire SessionEnd hook and disconnect MCP
    executeHooks('SessionEnd', { event: 'SessionEnd', sessionId: this.id }, this.hookMap).catch(() => {})
    this.mcpManager.disconnectAll().catch(() => {})
  }

  /** Toggle plan mode */
  setPlanMode(enabled: boolean): void {
    this.planMode = enabled
  }

  isPlanMode(): boolean {
    return this.planMode
  }
}
