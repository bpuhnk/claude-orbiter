import { useSettingsStore } from '../../../stores/settings-store'
import { SettingItem, SettingNumber, SettingSelect, SettingCheckbox } from '../SettingControls'

const FONT_FAMILIES = [
  { value: "'Fira Code', 'Cascadia Code', Menlo, Monaco, monospace", label: 'Fira Code' },
  { value: "'JetBrains Mono', 'Fira Code', Menlo, Monaco, monospace", label: 'JetBrains Mono' },
  { value: "'Source Code Pro', Menlo, Monaco, monospace", label: 'Source Code Pro' },
  { value: "'Cascadia Code', Menlo, Monaco, monospace", label: 'Cascadia Code' },
  { value: "Menlo, Monaco, 'Courier New', monospace", label: 'System Default' },
]

function matchesSearch(search: string, ...terms: string[]): boolean {
  if (!search) return true
  const q = search.toLowerCase()
  return terms.some((t) => t.toLowerCase().includes(q))
}

export function EditorSection({ search = '' }: { search?: string }) {
  const editor = useSettingsStore((s) => s.editor)
  const update = useSettingsStore((s) => s.update)
  const updateEditor = (partial: Partial<typeof editor>) => update({ editor: { ...editor, ...partial } })

  return (
    <div>
      {matchesSearch(search, 'font', 'size', 'text') && (
        <SettingItem category="Editor" label="Font Size" description="Controls the font size in pixels for the code editor.">
          <SettingNumber value={editor.fontSize} onChange={(v) => updateEditor({ fontSize: v })} min={10} max={24} />
        </SettingItem>
      )}

      {matchesSearch(search, 'font', 'family', 'typeface') && (
        <SettingItem category="Editor" label="Font Family" description="Controls the font family used in the code editor.">
          <SettingSelect value={editor.fontFamily} onChange={(v) => updateEditor({ fontFamily: v })} options={FONT_FAMILIES} />
        </SettingItem>
      )}

      {matchesSearch(search, 'tab', 'indent', 'space') && (
        <SettingItem category="Editor" label="Tab Size" description="The number of spaces a tab is equal to.">
          <SettingSelect
            value={String(editor.tabSize)}
            onChange={(v) => updateEditor({ tabSize: Number(v) })}
            options={[{ value: '2', label: '2' }, { value: '4', label: '4' }]}
          />
        </SettingItem>
      )}

      {matchesSearch(search, 'word', 'wrap', 'line') && (
        <SettingItem category="Editor" label="Word Wrap" description="Controls how long lines are wrapped in the editor.">
          <SettingCheckbox checked={editor.wordWrap} onChange={(v) => updateEditor({ wordWrap: v })} label="Wrap long lines" />
        </SettingItem>
      )}

      {matchesSearch(search, 'minimap', 'overview', 'scroll') && (
        <SettingItem category="Editor" label="Minimap" description="Controls whether the minimap code overview is shown on the right side of the editor.">
          <SettingCheckbox checked={editor.minimap} onChange={(v) => updateEditor({ minimap: v })} label="Show minimap" />
        </SettingItem>
      )}
    </div>
  )
}
