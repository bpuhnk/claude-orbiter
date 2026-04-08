import { useOrbiterStore } from '../../stores/orbiter-store'

const CATEGORIES = [
  { id: 'auth', label: 'Authentication', icon: '🔑' },
  { id: 'appearance', label: 'Appearance', icon: '🎨' },
  { id: 'claude', label: 'Claude Defaults', icon: '🤖' },
  { id: 'agents', label: 'Agents', icon: '🧠' },
  { id: 'tools', label: 'Tools & Permissions', icon: '🔧' },
  { id: 'hooks', label: 'Hooks', icon: '⚡' },
  { id: 'mcp', label: 'MCP Servers', icon: '🔌' },
  { id: 'editor', label: 'Editor', icon: '</>' },
  { id: 'terminal', label: 'Terminal', icon: '>_' },
  { id: 'accessibility', label: 'Accessibility', icon: '♿' },
  { id: 'shortcuts', label: 'Shortcuts', icon: '⌨' },
]

export function SettingsSidebar() {
  const activeCategory = useOrbiterStore((s) => s.settingsCategory)
  const exitSettings = useOrbiterStore((s) => s.exitSettings)

  return (
    <aside className="flex w-60 min-w-[200px] flex-shrink-0 flex-col border-r border-border bg-surface-card overflow-hidden">
      <div className="flex items-center justify-between border-b border-border p-3">
        <div className="flex items-center gap-2">
          <svg viewBox="0 0 16 16" fill="none" className="w-4 h-4 text-theme-muted" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
            <circle cx="8" cy="8" r="3" />
            <path d="M8 1v2M8 13v2M1 8h2M13 8h2M3.05 3.05l1.41 1.41M11.54 11.54l1.41 1.41M3.05 12.95l1.41-1.41M11.54 4.46l1.41-1.41" />
          </svg>
          <h1 className="text-sm font-semibold text-theme-primary">Settings</h1>
        </div>
        <button
          onClick={exitSettings}
          className="rounded p-1 text-theme-muted hover:text-theme-tertiary hover:bg-border transition"
          title="Close Settings (Escape)"
        >
          <svg viewBox="0 0 16 16" fill="none" className="w-3.5 h-3.5" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
            <path d="M4 4l8 8M12 4l-8 8" />
          </svg>
        </button>
      </div>

      <div className="flex-1 overflow-y-auto px-2 py-2">
        {CATEGORIES.map((cat) => (
          <button
            key={cat.id}
            onClick={() => useOrbiterStore.setState({ settingsCategory: cat.id })}
            className={`w-full rounded-md px-3 py-2 text-left text-xs flex items-center gap-2.5 transition mb-0.5 ${
              activeCategory === cat.id
                ? 'bg-accent-subtle text-theme-primary'
                : 'text-theme-secondary hover:bg-border-subtle hover:text-theme-primary'
            }`}
          >
            <span className="text-[11px] w-5 text-center flex-shrink-0 font-mono">{cat.icon}</span>
            <span>{cat.label}</span>
          </button>
        ))}
      </div>

      <div className="border-t border-border p-3">
        <button
          onClick={() => {
            if (confirm('Reset all settings to defaults?')) {
              useOrbiterStore.getState().exitSettings()
              // Reset will be handled via settings store
              import('../../stores/settings-store').then(({ useSettingsStore }) => {
                useSettingsStore.getState().reset()
              })
            }
          }}
          className="w-full text-[11px] text-theme-muted hover:text-status-error transition text-center py-1"
        >
          Reset All to Defaults
        </button>
      </div>
    </aside>
  )
}
