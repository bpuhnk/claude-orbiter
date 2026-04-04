import { readFileSync } from 'fs'
import { join } from 'path'
import { homedir } from 'os'
import type { HookEventType } from './hook-events'

export interface HookConfig {
  command: string
  timeout?: number // ms
}

export type HookMap = Map<HookEventType, HookConfig[]>

/**
 * Load hooks from Claude's settings files.
 * Reads from: ~/.claude/settings.json, .claude/settings.json (project-level)
 */
export function loadHooks(projectPath?: string): HookMap {
  const hooks: HookMap = new Map()

  // Global hooks from ~/.claude/settings.json
  const globalPath = join(homedir(), '.claude', 'settings.json')
  mergeHooksFromFile(hooks, globalPath)

  // Project-level hooks from .claude/settings.json
  if (projectPath) {
    const projectSettingsPath = join(projectPath, '.claude', 'settings.json')
    mergeHooksFromFile(hooks, projectSettingsPath)
  }

  return hooks
}

function mergeHooksFromFile(hooks: HookMap, filePath: string): void {
  try {
    const raw = readFileSync(filePath, 'utf-8')
    const settings = JSON.parse(raw)

    if (!settings.hooks || typeof settings.hooks !== 'object') return

    for (const [eventName, entries] of Object.entries(settings.hooks)) {
      if (!Array.isArray(entries)) continue
      const event = eventName as HookEventType

      if (!hooks.has(event)) hooks.set(event, [])
      const list = hooks.get(event)!

      for (const entry of entries) {
        if (typeof entry === 'object' && entry !== null && 'command' in entry) {
          list.push({
            command: String(entry.command),
            timeout: typeof entry.timeout === 'number' ? entry.timeout : undefined,
          })
        } else if (typeof entry === 'string') {
          list.push({ command: entry })
        }
      }
    }
  } catch {
    // File doesn't exist or invalid JSON — skip
  }
}
