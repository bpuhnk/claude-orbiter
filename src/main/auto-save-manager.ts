import { app, type BrowserWindow } from 'electron'
import { readFile, writeFile, rename, unlink, mkdir, stat } from 'fs/promises'
import { join } from 'path'
import { existsSync } from 'fs'
import type { SessionData } from '../shared/types'

const AUTOSAVE_DIR = join(app.getPath('userData'), 'sessions')
const AUTOSAVE_FILE = join(AUTOSAVE_DIR, 'autosave.json')
const AUTOSAVE_BACKUP_1 = join(AUTOSAVE_DIR, 'autosave-1.json')
const AUTOSAVE_BACKUP_2 = join(AUTOSAVE_DIR, 'autosave-2.json')

const DEFAULT_INTERVAL_MS = 60_000 // 60 seconds
const MIN_INTERVAL_MS = 10_000     // 10 second debounce

export class AutoSaveManager {
  private window: BrowserWindow | null = null
  private timer: NodeJS.Timeout | null = null
  private lastSaveTime = 0
  private intervalMs: number

  constructor(window: BrowserWindow, intervalMs = DEFAULT_INTERVAL_MS) {
    this.window = window
    this.intervalMs = intervalMs
  }

  /** Start the auto-save timer */
  start(): void {
    if (this.timer) clearInterval(this.timer)
    this.timer = setInterval(() => this.requestSave(), this.intervalMs)
    console.log(`[AutoSave] Started — interval ${this.intervalMs / 1000}s`)
  }

  /** Stop the auto-save timer */
  stop(): void {
    if (this.timer) {
      clearInterval(this.timer)
      this.timer = null
    }
  }

  /** Request the renderer to send session data for saving */
  requestSave(): void {
    const now = Date.now()
    if (now - this.lastSaveTime < MIN_INTERVAL_MS) return // debounce
    if (!this.window || this.window.isDestroyed()) return

    this.window.webContents.send('autosave:request')
  }

  /** Save session data with rolling backups */
  async save(data: SessionData): Promise<void> {
    try {
      await mkdir(AUTOSAVE_DIR, { recursive: true })

      // Rolling backups: autosave → autosave-1 → autosave-2
      try { await unlink(AUTOSAVE_BACKUP_2) } catch {}
      try { await rename(AUTOSAVE_BACKUP_1, AUTOSAVE_BACKUP_2) } catch {}
      try { await rename(AUTOSAVE_FILE, AUTOSAVE_BACKUP_1) } catch {}

      // Write new autosave
      const json = JSON.stringify({ ...data, name: '__autosave__', savedAt: Date.now() }, null, 2)
      await writeFile(AUTOSAVE_FILE, json, 'utf-8')
      this.lastSaveTime = Date.now()
      console.log('[AutoSave] Saved')
    } catch (err) {
      console.error('[AutoSave] Failed to save:', err)
    }
  }

  /** Check if a recovery is available — compare autosave timestamp to last manual save */
  async checkRecovery(): Promise<{ available: boolean; savedAt?: number; manualSavedAt?: number }> {
    try {
      if (!existsSync(AUTOSAVE_FILE)) return { available: false }

      const json = await readFile(AUTOSAVE_FILE, 'utf-8')
      const data = JSON.parse(json) as SessionData
      const autoSavedAt = data.savedAt || 0

      // Check if there's a more recent manual save
      const manualPath = join(AUTOSAVE_DIR, 'default.json')
      let manualSavedAt = 0
      try {
        const manualJson = await readFile(manualPath, 'utf-8')
        const manualData = JSON.parse(manualJson) as SessionData
        manualSavedAt = manualData.savedAt || 0
      } catch {}

      // Auto-save is only relevant if it's newer than the manual save
      if (autoSavedAt > manualSavedAt) {
        return { available: true, savedAt: autoSavedAt, manualSavedAt }
      }

      return { available: false }
    } catch {
      return { available: false }
    }
  }

  /** Load the auto-saved session */
  async loadAutoSave(): Promise<{ success: boolean; data?: SessionData; error?: string }> {
    try {
      const json = await readFile(AUTOSAVE_FILE, 'utf-8')
      const data = JSON.parse(json) as SessionData
      return { success: true, data }
    } catch (err) {
      return { success: false, error: (err as Error).message }
    }
  }

  /** Update the interval (e.g., from settings) */
  setInterval(ms: number): void {
    this.intervalMs = Math.max(ms, MIN_INTERVAL_MS)
    if (this.timer) {
      this.stop()
      this.start()
    }
  }

  destroy(): void {
    this.stop()
    this.window = null
  }
}
