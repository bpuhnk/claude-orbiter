import { useSettingsStore } from '../../../stores/settings-store'
import { SettingItem, SettingSelect, SettingCheckbox } from '../SettingControls'

function matchesSearch(search: string, ...terms: string[]): boolean {
  if (!search) return true
  const q = search.toLowerCase()
  return terms.some((t) => t.toLowerCase().includes(q))
}

export function AccessibilitySection({ search = '' }: { search?: string }) {
  const a11y = useSettingsStore((s) => s.accessibility)
  const update = useSettingsStore((s) => s.update)
  const updateA11y = (partial: Partial<typeof a11y>) => update({ accessibility: { ...a11y, ...partial } })

  return (
    <div>
      {matchesSearch(search, 'motion', 'animation', 'reduce') && (
        <SettingItem category="Accessibility" label="Reduced Motion" description="Controls animations throughout the application. Set to 'System' to follow your OS preference.">
          <SettingSelect
            value={a11y.reducedMotion}
            onChange={(v) => updateA11y({ reducedMotion: v as 'on' | 'off' | 'system' })}
            options={[
              { value: 'system', label: 'System — follow OS preference' },
              { value: 'off', label: 'Off — all animations enabled' },
              { value: 'on', label: 'On — disable all animations' },
            ]}
          />
        </SettingItem>
      )}

      {matchesSearch(search, 'status', 'indicator', 'icon', 'label', 'color') && (
        <SettingItem category="Accessibility" label="Status Indicator Style" description="Controls how card status is displayed. Add icons or labels alongside color dots for better visibility.">
          <SettingSelect
            value={a11y.statusIndicatorStyle}
            onChange={(v) => updateA11y({ statusIndicatorStyle: v as 'color' | 'color-icon' | 'color-label' })}
            options={[
              { value: 'color', label: 'Color only' },
              { value: 'color-icon', label: 'Color + icon' },
              { value: 'color-label', label: 'Color + label' },
            ]}
          />
        </SettingItem>
      )}

      {matchesSearch(search, 'focus', 'ring', 'indicator', 'keyboard', 'outline') && (
        <SettingItem category="Accessibility" label="Focus Indicators" description="Controls when focus rings are visible on interactive elements.">
          <SettingSelect
            value={a11y.focusIndicators}
            onChange={(v) => updateA11y({ focusIndicators: v as 'always' | 'keyboard-only' })}
            options={[
              { value: 'keyboard-only', label: 'Keyboard navigation only' },
              { value: 'always', label: 'Always visible' },
            ]}
          />
        </SettingItem>
      )}

      {matchesSearch(search, 'dyslexia', 'font', 'opendyslexic', 'reading') && (
        <SettingItem category="Accessibility" label="Dyslexia-Friendly Font" description="Use the OpenDyslexic font across the application UI. Does not affect the code editor or terminal.">
          <SettingCheckbox checked={a11y.dyslexiaFont} onChange={(v) => updateA11y({ dyslexiaFont: v })} label="Enable OpenDyslexic font" />
        </SettingItem>
      )}

      {matchesSearch(search, 'color', 'blind', 'vision', 'theme') && (
        <SettingItem category="Accessibility" label="Color Vision" description="For colorblind-friendly colors, select a colorblind theme (e.g. 'Orbiter Dark (Colorblind)') in Appearance > Theme. These themes use the Okabe-Ito palette for status indicators.">
          <span className="text-xs text-theme-muted italic">Configure via Appearance &gt; Theme</span>
        </SettingItem>
      )}
    </div>
  )
}
