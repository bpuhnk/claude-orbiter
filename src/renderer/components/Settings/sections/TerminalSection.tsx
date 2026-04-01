import { useSettingsStore } from '../../../stores/settings-store'
import { SettingItem, SettingNumber, SettingSelect, SettingInput } from '../SettingControls'

function matchesSearch(search: string, ...terms: string[]): boolean {
  if (!search) return true
  const q = search.toLowerCase()
  return terms.some((t) => t.toLowerCase().includes(q))
}

export function TerminalSection({ search = '' }: { search?: string }) {
  const terminal = useSettingsStore((s) => s.terminal)
  const update = useSettingsStore((s) => s.update)
  const updateTerminal = (partial: Partial<typeof terminal>) => update({ terminal: { ...terminal, ...partial } })

  return (
    <div>
      {matchesSearch(search, 'font', 'size', 'text') && (
        <SettingItem category="Terminal" label="Font Size" description="Controls the font size in pixels for the terminal.">
          <SettingNumber value={terminal.fontSize} onChange={(v) => updateTerminal({ fontSize: v })} min={10} max={24} />
        </SettingItem>
      )}

      {matchesSearch(search, 'cursor', 'style', 'block', 'bar', 'underline') && (
        <SettingItem category="Terminal" label="Cursor Style" description="Controls the shape of the terminal cursor.">
          <SettingSelect
            value={terminal.cursorStyle}
            onChange={(v) => updateTerminal({ cursorStyle: v as 'block' | 'underline' | 'bar' })}
            options={[
              { value: 'block', label: 'Block' },
              { value: 'underline', label: 'Underline' },
              { value: 'bar', label: 'Bar' },
            ]}
          />
        </SettingItem>
      )}

      {matchesSearch(search, 'scrollback', 'history', 'buffer', 'limit') && (
        <SettingItem category="Terminal" label="Scrollback" description="Controls the maximum number of lines the terminal keeps in its buffer.">
          <SettingSelect
            value={String(terminal.scrollbackLimit)}
            onChange={(v) => updateTerminal({ scrollbackLimit: Number(v) })}
            options={[
              { value: '1000', label: '1,000 lines' },
              { value: '5000', label: '5,000 lines' },
              { value: '10000', label: '10,000 lines' },
              { value: '50000', label: '50,000 lines' },
            ]}
          />
        </SettingItem>
      )}

      {matchesSearch(search, 'shell', 'bash', 'zsh', 'path', 'default') && (
        <SettingItem category="Terminal" label="Default Shell" description="The shell to use for new terminals. Leave empty to use the system default ($SHELL).">
          <SettingInput value={terminal.shell || ''} onChange={(v) => updateTerminal({ shell: v || null })} placeholder="/bin/bash" mono />
        </SettingItem>
      )}
    </div>
  )
}
