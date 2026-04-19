import { useState } from 'react'
import { useClaudeSettingsStore } from '../../stores/claude-settings-store'
import { BUILT_IN_TOOLS, type SettingsScope, type RuleType } from '../../../shared/claude-settings-types'

const TOOL_OPTIONS = ['(any)', ...BUILT_IN_TOOLS.map((t) => t.name), 'mcp__*']

const PATTERN_EXAMPLES: Record<string, string[]> = {
  Bash: ['npm run *', 'git *', 'docker *', 'make *'],
  Read: ['/src/**', '*.config.ts', '*.env'],
  Edit: ['*.ts|*.tsx', '/src/**'],
  Write: ['*.ts', '/src/**'],
  WebFetch: ['domain:github.com', 'domain:api.example.com'],
  'mcp__*': ['mcp__github__*', 'mcp__postgres__*'],
}

export function PermissionRuleEditor({ onClose }: { onClose: () => void }) {
  const [action, setAction] = useState<RuleType>('allow')
  const [tool, setTool] = useState('Bash')
  const [pattern, setPattern] = useState('')
  const [scope, setScope] = useState<SettingsScope>('project')

  const addPermissionRule = useClaudeSettingsStore((s) => s.addPermissionRule)

  const handleSave = async () => {
    const rule = pattern ? `${tool}(${pattern})` : tool
    await addPermissionRule(scope, action, rule)
    onClose()
  }

  const examples = PATTERN_EXAMPLES[tool] || []

  return (
    <div className="fixed inset-0 z-[110] flex items-center justify-center bg-black/50" onClick={onClose}>
      <div
        className="w-[420px] rounded-xl border border-border bg-surface-card shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="border-b border-border px-4 py-3">
          <h3 className="text-sm font-semibold text-theme-primary">Add Permission Rule</h3>
        </div>

        <div className="p-4 space-y-4">
          {/* Action */}
          <div>
            <label className="text-[10px] text-theme-muted uppercase tracking-wider font-semibold block mb-1.5">Action</label>
            <div className="flex gap-2">
              {(['allow', 'deny', 'ask'] as RuleType[]).map((a) => (
                <button
                  key={a}
                  onClick={() => setAction(a)}
                  className={`px-3 py-1.5 rounded text-xs transition capitalize ${
                    action === a
                      ? a === 'allow' ? 'bg-green-500/20 text-green-400 border border-green-500/30'
                        : a === 'deny' ? 'bg-red-500/20 text-red-400 border border-red-500/30'
                        : 'bg-amber-500/20 text-amber-400 border border-amber-500/30'
                      : 'text-theme-muted hover:text-theme-tertiary border border-transparent hover:bg-border-subtle'
                  }`}
                >
                  {a}
                </button>
              ))}
            </div>
          </div>

          {/* Tool */}
          <div>
            <label className="text-[10px] text-theme-muted uppercase tracking-wider font-semibold block mb-1.5">Tool</label>
            <select
              value={tool}
              onChange={(e) => setTool(e.target.value)}
              className="w-full rounded border border-border bg-surface-elevated px-2.5 py-1.5 text-xs text-theme-primary outline-none focus:border-accent"
            >
              {TOOL_OPTIONS.map((t) => (
                <option key={t} value={t} className="bg-neutral-800 text-neutral-100">{t}</option>
              ))}
            </select>
          </div>

          {/* Pattern */}
          <div>
            <label className="text-[10px] text-theme-muted uppercase tracking-wider font-semibold block mb-1.5">
              Pattern <span className="text-theme-faint font-normal">(optional)</span>
            </label>
            <input
              type="text"
              value={pattern}
              onChange={(e) => setPattern(e.target.value)}
              placeholder={examples[0] || 'e.g. npm run *'}
              className="w-full rounded border border-border bg-surface-elevated px-2.5 py-1.5 text-xs text-theme-primary font-mono placeholder-theme-muted outline-none focus:border-accent"
            />
            {examples.length > 0 && (
              <div className="mt-1.5 flex flex-wrap gap-1">
                {examples.map((ex) => (
                  <button
                    key={ex}
                    onClick={() => setPattern(ex)}
                    className="text-[9px] text-theme-faint hover:text-accent bg-border-subtle px-1.5 py-0.5 rounded transition font-mono"
                  >
                    {ex}
                  </button>
                ))}
              </div>
            )}
          </div>

          {/* Scope */}
          <div>
            <label className="text-[10px] text-theme-muted uppercase tracking-wider font-semibold block mb-1.5">Scope</label>
            <div className="flex gap-2">
              {([
                { value: 'project' as SettingsScope, label: 'Project', desc: '.claude/settings.json' },
                { value: 'user' as SettingsScope, label: 'User', desc: '~/.claude/settings.json' },
                { value: 'local' as SettingsScope, label: 'Local', desc: '.claude/settings.local.json' },
              ]).map((s) => (
                <button
                  key={s.value}
                  onClick={() => setScope(s.value)}
                  className={`px-3 py-1.5 rounded text-xs transition ${
                    scope === s.value
                      ? 'bg-accent-subtle text-accent border border-accent'
                      : 'text-theme-muted hover:text-theme-tertiary border border-transparent hover:bg-border-subtle'
                  }`}
                  title={s.desc}
                >
                  {s.label}
                </button>
              ))}
            </div>
          </div>

          {/* Preview */}
          <div className="rounded border border-border-subtle bg-surface-elevated p-2.5">
            <span className="text-[10px] text-theme-faint">Rule preview: </span>
            <span className="text-xs text-theme-primary font-mono">
              {action}: {pattern ? `${tool}(${pattern})` : tool}
            </span>
          </div>
        </div>

        {/* Footer */}
        <div className="border-t border-border px-4 py-3 flex justify-end gap-2">
          <button
            onClick={onClose}
            className="px-3 py-1.5 rounded text-xs text-theme-muted hover:text-theme-tertiary transition"
          >
            Cancel
          </button>
          <button
            onClick={handleSave}
            className="px-3 py-1.5 rounded bg-accent text-white text-xs font-medium hover:bg-accent/80 transition"
          >
            Add Rule
          </button>
        </div>
      </div>
    </div>
  )
}
