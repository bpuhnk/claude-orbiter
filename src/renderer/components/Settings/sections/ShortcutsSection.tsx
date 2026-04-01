const IS_MAC = navigator.platform.includes('Mac')
const MOD = IS_MAC ? 'Cmd' : 'Ctrl'

interface ShortcutEntry {
  keys: string
  action: string
}

const SHORTCUT_GROUPS: { title: string; shortcuts: ShortcutEntry[] }[] = [
  {
    title: 'Global',
    shortcuts: [
      { keys: `${MOD}+Shift+P`, action: 'Command Palette' },
      { keys: `${MOD}+K`, action: 'Command Palette (alt)' },
      { keys: `${MOD}+,`, action: 'Toggle Settings' },
      { keys: `${MOD}+=`, action: 'Zoom In' },
      { keys: `${MOD}+-`, action: 'Zoom Out' },
      { keys: `${MOD}+0`, action: 'Reset Zoom' },
    ],
  },
  {
    title: 'Canvas',
    shortcuts: [
      { keys: 'F', action: 'Fit All Cards in View' },
      { keys: 'Escape', action: 'Exit Focus Mode / Settings' },
    ],
  },
  {
    title: 'Card Input',
    shortcuts: [
      { keys: 'Enter', action: 'Send Message' },
      { keys: 'Shift+Enter', action: 'New Line' },
      { keys: '@', action: 'File Autocomplete' },
      { keys: '/', action: 'Slash Commands' },
    ],
  },
]

export function ShortcutsSection() {
  return (
    <div className="space-y-6">
      <p className="text-xs text-theme-muted">
        Keyboard shortcuts are read-only in this version. Customization coming in a future update.
      </p>

      {SHORTCUT_GROUPS.map((group) => (
        <div key={group.title}>
          <h3 className="text-xs font-medium text-theme-secondary mb-2">{group.title}</h3>
          <div className="rounded-lg border border-border overflow-hidden">
            {group.shortcuts.map((s, i) => (
              <div
                key={s.action}
                className={`flex items-center justify-between px-4 py-2.5 ${
                  i > 0 ? 'border-t border-border-subtle' : ''
                }`}
              >
                <span className="text-xs text-theme-secondary">{s.action}</span>
                <kbd className="text-[11px] text-theme-muted bg-border-subtle rounded px-2 py-0.5 font-mono">
                  {s.keys}
                </kbd>
              </div>
            ))}
          </div>
        </div>
      ))}
    </div>
  )
}
