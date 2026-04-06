import { EventEmitter } from 'events'
import Anthropic from '@anthropic-ai/sdk'
import type { AgentEngine } from './agent-engine'
import type { CardEvent } from '../../shared/types'
import type { AuthConfig } from '../auth-manager'
import type { ToolDefinition, ToolContext, UserQuestion, SubAgentConfig, SubAgentResult } from './tools/tool-definition'
import type { PermissionMode } from '../../shared/types'
import { assembleToolPool } from './tools/tool-registry'
import { checkPermissionWithClassifier } from './tools/permission-checker'
import { wrapAllToolsAsRunnable, type EngineCallbacks } from './tools/tool-adapter'
import { CardEventChannel } from './tools/card-event-channel'
import { PermissionRuleStore } from './tools/permission-rules'
import { McpServerManager } from './mcp/mcp-server-manager'
import { wrapAllMcpTools } from './mcp/mcp-tool-adapter'
import { loadHooks } from './hooks/hook-loader'
import { executeHooks } from './hooks/hook-executor'
import type { HookMap } from './hooks/hook-loader'
import { proactiveCompaction } from './context/compaction'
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
  // Pending sub-agent results (requestId → resolve function)
  private pendingSubAgents = new Map<string, (result: SubAgentResult) => void>()
  // EventEmitter for ipc-handlers to listen for sub-agent spawn requests
  readonly events = new EventEmitter()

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

  /** Resolve a pending sub-agent result from ipc-handlers */
  resolveSubAgent(requestId: string, result: SubAgentResult): void {
    const resolve = this.pendingSubAgents.get(requestId)
    if (resolve) {
      resolve(result)
      this.pendingSubAgents.delete(requestId)
    }
  }

  async *sendMessage(message: string): AsyncGenerator<CardEvent> {
    // Handle image messages — parse content blocks from JSON payload
    if (message.startsWith('__IMAGE_MESSAGE__')) {
      try {
        const payload = JSON.parse(message.slice('__IMAGE_MESSAGE__'.length))
        const contentBlocks: Anthropic.Messages.ContentBlockParam[] = []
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

    if (this.planMode) {
      toolPool = toolPool.filter((t) => t.isReadOnly)
    }

    try {
      const mcpTools = await wrapAllMcpTools(this.mcpManager)
      toolPool = [...toolPool, ...mcpTools]
    } catch { /* MCP not available */ }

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

    // Build tool context shared by all tool adapters
    const toolContext: ToolContext & { sandbox?: SandboxManager; engineConfig?: SdkEngineConfig; depth?: number } = {
      cwd: this.cwd,
      signal: this.abortController!.signal,
      sandbox: this.sandbox,
      engineConfig: { auth: this.client as unknown as AuthConfig, model: this.model, systemPrompt: this.systemPrompt, cwd: this.cwd, allowedTools: this.allowedTools, permissionMode: this.permissionMode },
      depth: 1,
      onProgress: () => {},
      waitForUserResponse: (question: UserQuestion) => {
        return new Promise<string>((resolve) => {
          this.pendingQuestions.set('*', resolve)
        })
      },
      spawnSubAgent: (config: SubAgentConfig) => {
        return new Promise<SubAgentResult>((resolve) => {
          const requestId = `sub-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`
          this.pendingSubAgents.set(requestId, resolve)
          this.events.emit('sub-agent-spawn', {
            requestId,
            parentEngineId: this.id,
            config,
            depth: (toolContext.depth || 1) + 1,
          })
        })
      },
    }

    // Create event channel and engine callbacks for tool adapters
    const channel = new CardEventChannel()

    const callbacks: EngineCallbacks = {
      emitCardEvent: (event) => channel.push(event),
      checkPermission: (toolName, input, assistantText) =>
        checkPermissionWithClassifier(
          toolName, input, this.permissionMode, this.ruleStore,
          sdkSettings?.classifierEnabled || false, this.client, assistantText
        ),
      requestPermissionDialog: (toolUseId, _toolName, _input, _content) =>
        new Promise((resolve) => {
          this.pendingPermissions.set(toolUseId, (d, s) => resolve({ decision: d, scope: s }))
        }),
      addPermissionRule: (rule) => this.ruleStore.addRule(rule),
      executeHooks: (event, payload) => executeHooks(event, payload, this.hookMap),
      getToolContext: () => toolContext,
      getSandbox: () => this.sandbox,
      getSessionId: () => this.id,
    }

    // Wrap tools as BetaRunnableTools with permission/hook/mutex logic in run()
    const runnableTools = wrapAllToolsAsRunnable(toolPool, callbacks)

    // Build system prompt
    const systemPrompt = this.planMode
      ? `${this.systemPrompt || ''}\n\n<plan-mode-enforced>\nYou are in PLAN MODE. This is a hard constraint, not a suggestion.\n- You MUST NOT use Edit, Write, Bash, or any tool that modifies files or runs commands.\n- You may ONLY use read-only tools: Read, Glob, Grep, WebFetch, WebSearch, AskUserQuestion.\n- If you attempt to use a forbidden tool, the request will be rejected.\n- Your sole purpose is analysis, research, and producing plans. Do NOT implement code.\n</plan-mode-enforced>`
      : this.systemPrompt

    const MAX_RATE_RETRIES = 5

    try {
      // Run BetaToolRunner with rate limit retry loop
      let retryCount = 0

      while (retryCount <= MAX_RATE_RETRIES) {
        try {
          // Build runner params
          const runnerParams: Record<string, unknown> = {
            model: this.model,
            max_tokens: 8192,
            system: systemPrompt,
            messages: this.messages,
            tools: runnableTools,
            stream: true,
            max_iterations: this.maxTurns,
          }

          if (sdkSettings?.extendedThinking) {
            runnerParams.thinking = {
              type: 'enabled',
              budget_tokens: sdkSettings.thinkingBudget || 10000,
            }
          }

          console.log(`[SDK] BetaToolRunner — messages: ${this.messages.length}, tools: ${runnableTools.length}`)

          const runner = this.client.beta.messages.toolRunner({
            ...runnerParams,
            stream: true,
          } as any)

          // Capture `this` for use inside the async task
          const engine = this
          let activeStream: any = null

          // Listen for abort to close the channel and kill the active stream
          const abortHandler = () => {
            if (activeStream && typeof activeStream.abort === 'function') {
              activeStream.abort()
            }
            channel.close()
          }
          this.abortController!.signal.addEventListener('abort', abortHandler, { once: true })

          // Background: iterate the runner, push stream events into channel
          const runnerTask = (async () => {
            try {
              for await (const streamOrMessage of runner) {
                // With stream: true, each iteration yields a BetaMessageStream
                const stream = streamOrMessage as any
                if (typeof stream.on !== 'function') continue
                activeStream = stream

                stream.on('text', (delta: string) => {
                  channel.push({ type: 'text_delta', text: delta })
                })
                stream.on('thinking', (delta: string) => {
                  channel.push({ type: 'thinking_delta', thinking: delta })
                })
                stream.on('message', (msg: Anthropic.Messages.Message) => {
                  engine.updateUsage(msg.usage)
                  const text = msg.content
                    .filter((b): b is Anthropic.Messages.TextBlock => b.type === 'text')
                    .map((b) => b.text)
                    .join('')
                  if (text) channel.push({ type: 'text_complete', text })
                })
                await stream.done()
                activeStream = null
              }
            } finally {
              this.abortController?.signal.removeEventListener('abort', abortHandler)
              channel.close()
            }
          })()

          // Foreground: yield events from channel
          for await (const event of channel) {
            yield event
          }

          // Only await the runner if not aborted — otherwise it may hang
          if (!this.abortController?.signal.aborted) {
            await runnerTask
          }

          // Sync messages from runner state
          this.messages = [...runner.params.messages] as Anthropic.MessageParam[]
          break // success — exit retry loop

        } catch (apiErr: unknown) {
          const apiError = apiErr as Error & {
            status?: number
            headers?: Record<string, string>
            response?: { headers?: { get?: (key: string) => string | null } }
            error?: { error?: { type?: string }; type?: string }
          }

          const errorType = apiError.error?.error?.type || apiError.error?.type
          const isRateLimit = apiError.status === 429 || apiError.status === 529
            || errorType === 'rate_limit_error'
            || errorType === 'overloaded_error'

          if (!isRateLimit || retryCount >= MAX_RATE_RETRIES) {
            throw apiErr
          }

          console.log('[SDK] API error:', apiError.status, errorType, apiError.message?.substring(0, 200))

          const retryAfterHeader =
            apiError.headers?.['retry-after'] ||
            apiError.response?.headers?.get?.('retry-after') ||
            null
          const retryAfterSec = retryAfterHeader ? parseFloat(retryAfterHeader) : null
          const waitSec = retryAfterSec || Math.min(2 ** retryCount * 10, 120)

          console.log(`[SDK] Rate limited — waiting ${waitSec}s (retry-after: ${retryAfterHeader})`)

          yield {
            type: 'text_delta',
            text: `\n\n> Rate limited (HTTP ${apiError.status || '?'}: ${errorType || 'unknown'}) — retrying in ${Math.ceil(waitSec)}s (attempt ${retryCount + 1}/${MAX_RATE_RETRIES})...\n\n`,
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

          retryCount++
        }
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
    // Resolve any pending sub-agents with cancellation
    for (const [, resolve] of this.pendingSubAgents) {
      resolve({ text: '[Parent cancelled]', engineId: '', usage: { inputTokens: 0, outputTokens: 0, cacheReadTokens: 0, cacheWriteTokens: 0 } })
    }
    this.pendingSubAgents.clear()
    this.events.removeAllListeners()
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
