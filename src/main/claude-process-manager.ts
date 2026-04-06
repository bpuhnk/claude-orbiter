import { BrowserWindow, app } from 'electron'
import { homedir } from 'os'
import { ClaudeProcess } from './claude-process'
import type { CLIEvent, SpawnConfig } from '../shared/types'

let nextId = 1

export class ClaudeProcessManager {
  private processes = new Map<string, ClaudeProcess>()
  private window: BrowserWindow

  constructor(window: BrowserWindow) {
    this.window = window
  }

  createProcess(config: SpawnConfig): string {
    const id = `claude-${nextId++}`
    // Resolve ~ to actual home directory
    const resolvedConfig = {
      ...config,
      cwd: config.cwd === '~' ? homedir() : config.cwd.replace(/^~\//, homedir() + '/')
    }
    const proc = new ClaudeProcess(id, resolvedConfig)

    proc.on('event', (event: CLIEvent) => {
      this.send('claude:event', id, event)
    })

    proc.on('sub-agent-spawned', (info) => {
      this.send('claude:sub-agent-spawned', info)
    })

    proc.on('sub-agent-completed', (info) => {
      console.log(`[${id}] Sending sub-agent-completed to renderer:`, JSON.stringify(info).substring(0, 200))
      this.send('claude:sub-agent-completed', info)
    })

    proc.on('turn-complete', (code: number | null) => {
      // Turn completed, process exited - card goes back to idle
      this.send('claude:turn-complete', id, code)
    })

    proc.on('error', (err: Error) => {
      this.send('claude:error', id, err.message)
    })

    proc.on('stderr', (text: string) => {
      console.error(`[${id}] stderr:`, text)
    })

    proc.on('raw', (text: string) => {
      console.log(`[${id}] raw:`, text)
    })

    this.processes.set(id, proc)

    // Auto-send initial prompt if provided (e.g., session resume)
    if (config.prompt) {
      proc.sendMessage(config.prompt)
    }

    return id
  }

  sendMessage(processId: string, message: string, extraArgs?: string[]): void {
    const proc = this.processes.get(processId)
    if (proc) {
      proc.sendMessage(message, extraArgs)
    }
  }

  stop(processId: string): void {
    const proc = this.processes.get(processId)
    if (proc) {
      proc.stop()
    }
  }

  respondToPermission(processId: string, requestId: string, allow: boolean): void {
    const proc = this.processes.get(processId)
    if (proc) {
      proc.respondToPermission(requestId, allow)
    }
  }

  stopAll(): void {
    for (const proc of this.processes.values()) {
      proc.stop()
    }
  }

  private send(channel: string, ...args: unknown[]): void {
    if (!this.window.isDestroyed()) {
      this.window.webContents.send(channel, ...args)
    }
  }
}
