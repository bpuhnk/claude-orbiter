import { useState } from 'react'
import { useClaudeSettingsStore } from '../../stores/claude-settings-store'
import type { HookTemplate, SettingsScope, HookEntry } from '../../../shared/claude-settings-types'
import templateData from '../../../../resources/hook-templates.json'

const TEMPLATES: HookTemplate[] = templateData as HookTemplate[]

export function HookTemplates({ onClose, onInstalled }: {
  onClose: () => void
  onInstalled: () => void
}) {
  const [scope, setScope] = useState<SettingsScope>('project')
  const [installing, setInstalling] = useState<string | null>(null)

  const addHook = useClaudeSettingsStore((s) => s.addHook)

  const handleInstall = async (template: HookTemplate) => {
    setInstalling(template.name)

    const entry: HookEntry = {
      ...(template.matcher ? { matcher: template.matcher } : {}),
      hooks: [template.hook],
    }

    await addHook(scope, template.event, entry)
    setInstalling(null)
    onInstalled()
  }

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <h3 className="text-sm font-semibold text-theme-primary">Hook Templates</h3>
        <button onClick={onClose} className="text-[10px] text-theme-muted hover:text-theme-tertiary transition">
          Back
        </button>
      </div>

      {/* Scope selector */}
      <div className="flex items-center gap-2">
        <span className="text-[10px] text-theme-muted">Install to:</span>
        {(['project', 'user', 'local'] as SettingsScope[]).map((s) => (
          <button
            key={s}
            onClick={() => setScope(s)}
            className={`px-2 py-0.5 rounded text-[10px] transition capitalize ${scope === s ? 'bg-accent-subtle text-accent border border-accent' : 'text-theme-muted border border-transparent hover:bg-border-subtle'}`}
          >
            {s}
          </button>
        ))}
      </div>

      {/* Template list */}
      <div className="space-y-1">
        {TEMPLATES.map((template) => (
          <div key={template.name} className="rounded-md border border-border-subtle p-3 flex items-center gap-3">
            <span className="text-xs">&#128203;</span>
            <div className="flex-1 min-w-0">
              <div className="text-xs font-semibold text-theme-primary">{template.name}</div>
              <div className="text-[10px] text-theme-muted">{template.description}</div>
              <div className="text-[9px] text-theme-faint mt-0.5 font-mono">
                {template.event}{template.matcher ? ` (${template.matcher})` : ''}
              </div>
            </div>
            <button
              onClick={() => handleInstall(template)}
              disabled={installing === template.name}
              className="text-[10px] text-accent hover:text-accent/80 transition flex-shrink-0 disabled:opacity-50"
            >
              {installing === template.name ? 'Installing...' : '+ Install'}
            </button>
          </div>
        ))}
      </div>
    </div>
  )
}
