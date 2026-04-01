import { useSettingsStore } from '../../../stores/settings-store'
import { useOrbiterStore } from '../../../stores/orbiter-store'
import { BUILT_IN_THEMES } from '../../../lib/theme-engine'
import { SettingItem, SettingSelect, SettingSlider } from '../SettingControls'

const THEME_OPTIONS = [
  ...BUILT_IN_THEMES.map((t) => ({ value: t.name, label: t.name })),
  { value: 'system', label: 'System (auto-detect)' },
]

function matchesSearch(search: string, ...terms: string[]): boolean {
  if (!search) return true
  const q = search.toLowerCase()
  return terms.some((t) => t.toLowerCase().includes(q))
}

export function AppearanceSection({ search = '' }: { search?: string }) {
  const currentTheme = useSettingsStore((s) => s.appearance.theme)
  const fontScale = useSettingsStore((s) => s.appearance.globalFontScale)
  const updateSettings = useSettingsStore((s) => s.update)

  const handleThemeChange = (theme: string) => {
    updateSettings({ appearance: { theme } })
    if (theme === 'system') {
      const prefersDark = window.matchMedia('(prefers-color-scheme: dark)').matches
      useOrbiterStore.getState().setTheme(prefersDark ? 'Orbiter Dark' : 'Orbiter Light')
    } else {
      useOrbiterStore.getState().setTheme(theme)
    }
  }

  const handleFontScaleChange = (scale: number) => {
    const clamped = Math.max(0.5, Math.min(2, Math.round(scale * 10) / 10))
    updateSettings({ appearance: { globalFontScale: clamped } })
    useOrbiterStore.getState().setGlobalFontScale(clamped)
  }

  return (
    <div>
      {matchesSearch(search, 'theme', 'color', 'dark', 'light') && (
        <SettingItem category="Appearance" label="Theme" description="Controls the color theme of the application. Choose 'System' to follow your OS preference.">
          <SettingSelect value={currentTheme} onChange={handleThemeChange} options={THEME_OPTIONS} />
        </SettingItem>
      )}

      {matchesSearch(search, 'font', 'scale', 'size', 'zoom', 'text') && (
        <SettingItem category="Appearance" label="Global Font Scale" description="Scales text across all cards. Per-card overrides are available via the A-/A+ controls on each card.">
          <SettingSlider
            value={fontScale}
            onChange={handleFontScaleChange}
            min={0.5}
            max={2}
            step={0.1}
            format={(v) => `${Math.round(v * 100)}%`}
          />
        </SettingItem>
      )}
    </div>
  )
}
