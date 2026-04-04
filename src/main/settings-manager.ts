import { app } from 'electron'
import { readFileSync, writeFileSync, mkdirSync, existsSync } from 'fs'
import { join, dirname } from 'path'
import { type AppSettings, DEFAULT_SETTINGS, mergeWithDefaults } from '../shared/settings-types'

const SETTINGS_PATH = join(app.getPath('userData'), 'settings.json')

let cached: AppSettings | null = null

/** Read settings synchronously — used before window creation */
export function loadSettingsSync(): AppSettings {
  if (cached) return cached

  try {
    if (existsSync(SETTINGS_PATH)) {
      const raw = readFileSync(SETTINGS_PATH, 'utf-8')
      const parsed = JSON.parse(raw)
      cached = mergeWithDefaults(parsed)
      return cached
    }
  } catch (err) {
    console.error('[Settings] Failed to load settings.json:', err)
  }

  cached = { ...DEFAULT_SETTINGS }
  return cached
}

/** Get current settings (returns cached or loads from disk) */
export function getSettings(): AppSettings {
  return loadSettingsSync()
}

/** Update settings with a partial object, merge, save, return full settings */
export function updateSettings(partial: Record<string, unknown>): AppSettings {
  const current = loadSettingsSync()

  // Deep merge the partial update
  const updated = mergeWithDefaults({
    ...current,
    ...partial,
    // Handle nested objects
    auth: { ...current.auth, ...(partial.auth as object || {}) },
    appearance: { ...current.appearance, ...(partial.appearance as object || {}) },
    editor: { ...current.editor, ...(partial.editor as object || {}) },
    terminal: { ...current.terminal, ...(partial.terminal as object || {}) },
    claude: { ...current.claude, ...(partial.claude as object || {}) },
    sdk: { ...current.sdk, ...(partial.sdk as object || {}) },
    accessibility: { ...current.accessibility, ...(partial.accessibility as object || {}) },
  })

  saveSettings(updated)
  return updated
}

/** Reset to defaults and save */
export function resetSettings(): AppSettings {
  cached = { ...DEFAULT_SETTINGS }
  saveSettings(cached)
  return cached
}

function saveSettings(settings: AppSettings): void {
  try {
    const dir = dirname(SETTINGS_PATH)
    if (!existsSync(dir)) {
      mkdirSync(dir, { recursive: true })
    }
    writeFileSync(SETTINGS_PATH, JSON.stringify(settings, null, 2), 'utf-8')
    cached = settings
    console.log('[Settings] Saved to', SETTINGS_PATH)
  } catch (err) {
    console.error('[Settings] Failed to save:', err)
  }
}
