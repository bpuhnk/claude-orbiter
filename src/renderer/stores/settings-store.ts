import { create } from 'zustand'
import { type AppSettings, DEFAULT_SETTINGS } from '../../shared/settings-types'
import { applyTheme, getThemeByName } from '../lib/theme-engine'
import { applyMonacoTheme } from '../lib/monaco-setup'
import { useOrbiterStore } from './orbiter-store'

interface SettingsStore extends AppSettings {
  _initialized: boolean
  initialize: () => Promise<void>
  update: (partial: Partial<AppSettings>) => Promise<void>
  reset: () => Promise<void>
}

function applySettingsToUI(settings: AppSettings): void {
  // Apply theme
  let themeName: string = settings.appearance.theme
  if (themeName === 'system') {
    const prefersDark = window.matchMedia('(prefers-color-scheme: dark)').matches
    themeName = prefersDark ? 'Orbiter Dark' : 'Orbiter Light'
  }
  const theme = getThemeByName(themeName)
  if (theme) {
    applyTheme(theme)
    applyMonacoTheme(theme)
    window.api?.setNativeTheme(theme.type)
  }

  // Apply global font scale
  useOrbiterStore.getState().setGlobalFontScale(settings.appearance.globalFontScale)
  useOrbiterStore.setState({ activeThemeName: themeName })

  // Apply accessibility settings to DOM
  const root = document.documentElement

  // Reduced motion
  const reducedMotion = settings.accessibility.reducedMotion === 'on' ||
    (settings.accessibility.reducedMotion === 'system' && window.matchMedia('(prefers-reduced-motion: reduce)').matches)
  root.classList.toggle('reduced-motion', reducedMotion)

  // Dyslexia font
  root.classList.toggle('dyslexia-font', settings.accessibility.dyslexiaFont)

  // Focus indicators
  root.classList.toggle('focus-always', settings.accessibility.focusIndicators === 'always')
}

export const useSettingsStore = create<SettingsStore>((set, get) => ({
  ...DEFAULT_SETTINGS,
  _initialized: false,

  initialize: async () => {
    if (get()._initialized) return
    try {
      const settings = await window.api.getSettings()
      set({ ...settings, _initialized: true })
      applySettingsToUI(settings)
    } catch (err) {
      console.error('[SettingsStore] Failed to initialize:', err)
      set({ _initialized: true })
    }
  },

  update: async (partial) => {
    // Optimistic update
    const current = get()
    const merged: Record<string, unknown> = {}

    for (const [key, value] of Object.entries(partial)) {
      if (typeof value === 'object' && value !== null && !Array.isArray(value)) {
        merged[key] = { ...(current as Record<string, unknown>)[key] as object, ...value as object }
      } else {
        merged[key] = value
      }
    }

    set(merged as Partial<SettingsStore>)

    // Persist to disk via main process
    try {
      const saved = await window.api.updateSettings(partial as Record<string, unknown>)
      set(saved as Partial<SettingsStore>)
      applySettingsToUI(saved)
    } catch (err) {
      console.error('[SettingsStore] Failed to save:', err)
    }
  },

  reset: async () => {
    try {
      const settings = await window.api.resetSettings()
      set(settings as Partial<SettingsStore>)
      applySettingsToUI(settings)
    } catch (err) {
      console.error('[SettingsStore] Failed to reset:', err)
    }
  },
}))
