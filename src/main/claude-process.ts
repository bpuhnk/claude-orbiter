import { spawn, type ChildProcess } from 'child_process'
import { EventEmitter } from 'events'
import { writeFileSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import { StreamParser } from './stream-parser'
import { SubAgentDetector } from './sub-agent-detector'
import type { CLIEvent, SpawnConfig } from '../shared/types'

const IMAGE_MESSAGE_PREFIX = '__IMAGE_MESSAGE__'

export class ClaudeProcess extends EventEmitter {
  readonly id: string
  readonly config: SpawnConfig
  private process: ChildProcess | null = null
  private parser = new StreamParser()
  private subAgentDetector = new SubAgentDetector()
  private _sessionId: string | null = null
  private _busy = false
  private _stdin: import('stream').Writable | null = null

  constructor(id: string, config: SpawnConfig) {
    super()
    this.id = id
    this.config = config
    // Seed sessionId from config for resumed sessions
    if (config.resumeSessionId) {
      this._sessionId = config.resumeSessionId
    }

    this.parser.on('event', (event: CLIEvent) => {
      // Capture session ID from init event
      if (event.type === 'system' && 'subtype' in event && event.subtype === 'init') {
        this._sessionId = (event as { session_id: string }).session_id
      }

      // Run through sub-agent detector
      this.subAgentDetector.processEvent(this.id, event)

      // Emit to listeners
      this.emit('event', event)
    })

    this.parser.on('raw', (line: string) => {
      this.emit('raw', line)
    })

    // Forward sub-agent events
    this.subAgentDetector.on('sub-agent-spawned', (info) => {
      this.emit('sub-agent-spawned', info)
    })
    this.subAgentDetector.on('sub-agent-completed', (info) => {
      this.emit('sub-agent-completed', info)
    })
  }

  get sessionId(): string | null {
    return this._sessionId
  }

  get busy(): boolean {
    return this._busy
  }

  sendMessage(message: string, extraArgs?: string[]): void {
    if (this._busy) {
      console.warn(`[${this.id}] Already processing a message, ignoring`)
      return
    }
    this._busy = true

    // For CLI cards, __IMAGE_MESSAGE__ payloads contain base64 image data that
    // can exceed Linux's ARG_MAX (~2 MB) when passed via -p.  Save images to
    // temp files and reference the file paths in the prompt instead.
    const processed = ClaudeProcess.extractImages(message)
    this.runTurn(processed, extraArgs)
  }

  /**
   * If `message` starts with __IMAGE_MESSAGE__, parse the JSON payload, save
   * each image to a temp file, and return a plain-text prompt that references
   * the file paths.  Otherwise returns the message unchanged.
   */
  static extractImages(message: string): string {
    if (!message.startsWith(IMAGE_MESSAGE_PREFIX)) return message

    try {
      const payload = JSON.parse(message.slice(IMAGE_MESSAGE_PREFIX.length))
      const savedPaths: string[] = []

      for (const img of payload.images ?? []) {
        const ext = (img.source?.media_type ?? 'image/png').split('/')[1] || 'png'
        const tmpFile = join(tmpdir(), `claude-orbiter-img-${Date.now()}-${Math.random().toString(36).slice(2, 8)}.${ext}`)
        writeFileSync(tmpFile, Buffer.from(img.source?.data ?? '', 'base64'))
        savedPaths.push(tmpFile)
      }

      const text = payload.text || ''
      if (savedPaths.length === 0) return text

      const fileRefs = savedPaths.map((p) => p).join('\n')
      return `${text}\n\nI've attached ${savedPaths.length} image(s). Read them from these paths:\n${fileRefs}`
    } catch (err) {
      console.error('Failed to extract images from __IMAGE_MESSAGE__:', err)
      return message
    }
  }

  private runTurn(message: string, extraArgs?: string[]): void {
    const args = this.buildArgs(message, extraArgs)
    console.log(`[${this.id}] Running: claude ${args.join(' ')}`)
    console.log(`[${this.id}] CWD: ${this.config.cwd}`)

    // Create a fresh parser for each turn
    this.parser = new StreamParser()
    this.parser.on('event', (event: CLIEvent) => {
      if (event.type === 'system' && 'subtype' in event && event.subtype === 'init') {
        this._sessionId = (event as { session_id: string }).session_id
      }
      this.subAgentDetector.processEvent(this.id, event)
      this.emit('event', event)
    })
    this.parser.on('raw', (line: string) => {
      this.emit('raw', line)
    })

    this.process = spawn('claude', args, {
      cwd: this.config.cwd,
      env: { ...process.env },
      stdio: ['pipe', 'pipe', 'pipe']
    })

    // Keep stdin open — Claude may ask for permission responses via stdin
    this._stdin = this.process.stdin ?? null

    this.process.stdout?.on('data', (data: Buffer) => {
      const text = data.toString()
      console.log(`[${this.id}] stdout: ${text.substring(0, 300)}`)
      this.parser.feed(text)
    })

    this.process.stderr?.on('data', (data: Buffer) => {
      const text = data.toString()
      console.error(`[${this.id}] stderr: ${text.substring(0, 300)}`)
      this.emit('stderr', text)
    })

    this.process.on('exit', (code, signal) => {
      console.log(`[${this.id}] Process exited: code=${code}, signal=${signal}`)
      this.parser.flush()
      this._busy = false
      this._stdin = null
      this.emit('turn-complete', code, signal)
      this.process = null
    })

    this.process.on('error', (err) => {
      console.error(`[${this.id}] Process error:`, err.message)
      this._busy = false
      this.emit('error', err)
    })
  }

  respondToPermission(requestId: string, allow: boolean): void {
    if (!this._stdin) {
      console.warn(`[${this.id}] No stdin available for permission response`)
      return
    }
    const response = JSON.stringify({ allow, alwaysAllow: false }) + '\n'
    console.log(`[${this.id}] Permission response for ${requestId}: allow=${allow}`)
    this._stdin.write(response)
  }

  stop(): void {
    if (this.process) {
      this.process.kill('SIGTERM')
      setTimeout(() => {
        if (this.process) {
          this.process.kill('SIGKILL')
        }
      }, 5000)
    }
  }

  get isRunning(): boolean {
    return this.process !== null && !this.process.killed
  }

  isSubAgentEvent(event: CLIEvent): boolean {
    return this.subAgentDetector.isSubAgentEvent(event)
  }

  getSubAgentToolUseId(event: CLIEvent): string | null {
    return this.subAgentDetector.getSubAgentToolUseId(event)
  }

  private buildArgs(message: string, turnExtraArgs?: string[]): string[] {
    // Build all flags first, then add `-p message` at the end after `--`
    // so user messages starting with `-` aren't parsed as CLI flags.
    const args = [
      '--output-format', 'stream-json',
      '--include-partial-messages',
      '--verbose'
    ]

    // Resume from existing session for follow-up messages
    if (this._sessionId) {
      args.push('--resume', this._sessionId)
    }

    if (this.config.model) {
      args.push('--model', this.config.model)
    }

    if (this.config.systemPrompt) {
      args.push('--system-prompt', this.config.systemPrompt)
    }

    // Permission mode
    if (this.config.permissionMode === 'bypassPermissions') {
      args.push('--dangerously-skip-permissions')
    } else if (this.config.permissionMode === 'acceptEdits') {
      args.push('--permission-mode', 'acceptEdits')
    }
    // 'default' → no flag needed

    // Allowed tools (granular tool pre-approval)
    if (this.config.allowedTools && this.config.allowedTools.length > 0) {
      for (const tool of this.config.allowedTools) {
        args.push('--allowedTools', tool)
      }
    }

    if (this.config.extraArgs) {
      args.push(...this.config.extraArgs)
    }

    if (turnExtraArgs) {
      args.push(...turnExtraArgs)
    }

    // End of named flags — `-p message` last so message content can't be
    // mistaken for a flag even when it starts with `-`.
    args.push('-p', message)

    return args
  }
}
