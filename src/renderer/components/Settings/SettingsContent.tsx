import { useEffect, useState } from 'react'
import { useOrbiterStore } from '../../stores/orbiter-store'
import { AuthSection } from './sections/AuthSection'
import { AppearanceSection } from './sections/AppearanceSection'
import { ClaudeDefaultsSection } from './sections/ClaudeDefaultsSection'
import { ToolsSection } from './sections/ToolsSection'
import { HooksSection } from './sections/HooksSection'
import { McpSection } from './sections/McpSection'
import { EditorSection } from './sections/EditorSection'
import { TerminalSection } from './sections/TerminalSection'
import { AccessibilitySection } from './sections/AccessibilitySection'
import { ShortcutsSection } from './sections/ShortcutsSection'
import { AgentsSection } from './sections/AgentsSection'

const SECTION_TITLES: Record<string, string> = {
  auth: 'Authentication',
  appearance: 'Appearance',
  claude: 'Claude Defaults',
  agents: 'Agents',
  tools: 'Tools & Permissions',
  hooks: 'Hooks',
  mcp: 'MCP Servers',
  editor: 'Editor',
  terminal: 'Terminal',
  accessibility: 'Accessibility',
  shortcuts: 'Keyboard Shortcuts',
}

export function SettingsContent() {
  const active = useOrbiterStore((s) => s.settingsModeActive)
  const category = useOrbiterStore((s) => s.settingsCategory)
  const exitSettings = useOrbiterStore((s) => s.exitSettings)
  const [search, setSearch] = useState('')

  // Escape key handler
  useEffect(() => {
    if (!active) return
    const handler = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault()
        e.stopPropagation()
        exitSettings()
      }
    }
    window.addEventListener('keydown', handler, true)
    return () => window.removeEventListener('keydown', handler, true)
  }, [active, exitSettings])

  // Reset search on category change
  useEffect(() => {
    setSearch('')
  }, [category])

  if (!active) return null

  return (
    <div className="absolute inset-0 z-[60] bg-surface overflow-y-auto">
      {/* Search bar */}
      <div className="sticky top-0 z-10 bg-surface border-b border-border-subtle px-6 py-3">
        <div className="max-w-[700px] mx-auto">
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search settings"
            className="w-full rounded border border-border bg-surface-elevated px-3 py-1.5 text-xs text-theme-primary placeholder-theme-muted outline-none focus:border-accent"
          />
        </div>
      </div>

      {/* Settings content */}
      <div className="max-w-[700px] mx-auto px-6 pb-12">
        {/* Category title */}
        <h2 className="text-xl font-light text-theme-primary mt-6 mb-2">
          {SECTION_TITLES[category] || category}
        </h2>

        {category === 'auth' && <AuthSection search={search} />}
        {category === 'appearance' && <AppearanceSection search={search} />}
        {category === 'claude' && <ClaudeDefaultsSection search={search} />}
        {category === 'agents' && <AgentsSection search={search} />}
        {category === 'tools' && <ToolsSection search={search} />}
        {category === 'hooks' && <HooksSection search={search} />}
        {category === 'mcp' && <McpSection search={search} />}
        {category === 'editor' && <EditorSection search={search} />}
        {category === 'terminal' && <TerminalSection search={search} />}
        {category === 'accessibility' && <AccessibilitySection search={search} />}
        {category === 'shortcuts' && <ShortcutsSection />}
      </div>
    </div>
  )
}
