import { BrowserWindow } from 'electron'
import type { TerminalSpawnConfig } from '../shared/types'
import { getSettings } from './settings-manager'

// node-pty is a native module — must be require()'d, not imported
// eslint-disable-next-line @typescript-eslint/no-var-requires
const pty = require('node-pty')

interface IPty {
  pid: number
  cols: number
  rows: number
  onData: (callback: (data: string) => void) => { dispose: () => void }
  onExit: (callback: (e: { exitCode: number; signal?: number }) => void) => { dispose: () => void }
  write: (data: string) => void
  resize: (cols: number, rows: number) => void
  kill: (signal?: string) => void
}

let nextId = 1

const MAX_SCROLLBACK_BYTES = 256 * 1024 // 256KB per terminal

export class TerminalManager {
  private processes = new Map<string, IPty>()
  private scrollbacks = new Map<string, string>()
  private window: BrowserWindow

  constructor(window: BrowserWindow) {
    this.window = window
  }

  spawn(config: TerminalSpawnConfig): string {
    const id = `pty-${nextId++}`

    let shell: string
    let args: string[]

    if (config.shell === 'claude') {
      shell = 'claude'
      args = config.model ? ['--model', config.model] : []
    } else {
      // Priority: explicit config > settings override > $SHELL > platform default
      const settings = getSettings()
      const isWin = process.platform === 'win32'
      shell = config.shell || settings.terminal.shell || process.env.SHELL ||
        (isWin ? (process.env.ComSpec || 'cmd.exe') : '/bin/bash')
      // --login is a POSIX-shell convention; cmd.exe / PowerShell don't accept it
      args = isWin ? [] : ['--login']
    }

    console.log(`[Terminal] Attempting to spawn: shell=${shell}, cwd=${config.cwd}`)

    let proc: IPty
    try {
      proc = pty.spawn(shell, args, {
        name: 'xterm-256color',
        cols: 80,
        rows: 24,
        cwd: config.cwd,
        env: { ...process.env }
      })
    } catch (err) {
      console.error(`[Terminal] Failed to spawn ${shell}:`, err)
      throw err
    }

    this.scrollbacks.set(id, '')

    proc.onData((data: string) => {
      // Capture scrollback for session persistence
      let buf = (this.scrollbacks.get(id) || '') + data
      if (buf.length > MAX_SCROLLBACK_BYTES) {
        buf = buf.slice(buf.length - MAX_SCROLLBACK_BYTES)
      }
      this.scrollbacks.set(id, buf)

      this.send('terminal:data', id, data)
    })

    proc.onExit((e: { exitCode: number }) => {
      this.send('terminal:exit', id, e.exitCode)
      this.processes.delete(id)
      // Keep scrollback around for save — cleaned up on kill/killAll
    })

    this.processes.set(id, proc)
    console.log(`[Terminal] Spawned ${id}: ${shell} (pid=${proc.pid}) in ${config.cwd}`)
    return id
  }

  write(id: string, data: string): void {
    this.processes.get(id)?.write(data)
  }

  resize(id: string, cols: number, rows: number): void {
    const proc = this.processes.get(id)
    if (proc && cols > 0 && rows > 0) {
      proc.resize(cols, rows)
    }
  }

  getScrollback(id: string): string {
    return this.scrollbacks.get(id) || ''
  }

  kill(id: string): void {
    const proc = this.processes.get(id)
    if (proc) {
      proc.kill()
      this.processes.delete(id)
    }
    this.scrollbacks.delete(id)
  }

  killAll(): void {
    for (const [id, proc] of this.processes) {
      proc.kill()
      console.log(`[Terminal] Killed ${id}`)
    }
    this.processes.clear()
    this.scrollbacks.clear()
  }

  private send(channel: string, ...args: unknown[]): void {
    if (!this.window.isDestroyed()) {
      this.window.webContents.send(channel, ...args)
    }
  }
}
