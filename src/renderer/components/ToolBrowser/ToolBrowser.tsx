import { useState } from 'react'
import { useClaudeSettingsStore } from '../../stores/claude-settings-store'
import { BUILT_IN_TOOLS, type ToolInfo, type SettingsScope, type RuleType } from '../../../shared/claude-settings-types'
import { PermissionRuleEditor } from './PermissionRuleEditor'

// ─── Scope badge ───

function ScopeBadge({ scope }: { scope: SettingsScope | 'card' }) {
  const colors: Record<string, string> = {
    user: 'bg-blue-500/20 text-blue-400 border-blue-500/30',
    project: 'bg-green-500/20 text-green-400 border-green-500/30',
    local: 'bg-amber-500/20 text-amber-400 border-amber-500/30',
    card: 'bg-gray-500/20 text-gray-400 border-gray-500/30',
  }
  return (
    <span className={`text-[9px] px-1.5 py-0.5 rounded border ${colors[scope]}`}>
      {scope}
    </span>
  )
}

// ─── Tool Item Row ───

function ToolItem({ tool, checked, disabled, onToggle }: {
  tool: ToolInfo | { name: string; description: string; requiresApproval: boolean; category: string }
  checked: boolean
  disabled: boolean
  onToggle: (name: string, checked: boolean) => void
}) {
  const categoryColors: Record<string, string> = {
    Read: 'text-green-400',
    Write: 'text-amber-400',
    Execute: 'text-red-400',
    Network: 'text-blue-400',
    Interact: 'text-purple-400',
    Control: 'text-gray-400',
    MCP: 'text-cyan-400',
  }

  return (
    <label className={`flex items-center gap-3 px-3 py-2 hover:bg-border-subtle transition cursor-pointer ${disabled ? 'opacity-50 cursor-not-allowed' : ''}`}>
      <input
        type="checkbox"
        checked={checked}
        disabled={disabled}
        onChange={(e) => onToggle(tool.name, e.target.checked)}
        className="w-3.5 h-3.5 rounded border-border accent-[var(--accent-primary)] cursor-pointer"
      />
      <span className="text-xs text-theme-primary font-mono flex-shrink-0 w-[120px]">{tool.name}</span>
      <span className="text-[10px] text-theme-muted flex-1 truncate">{tool.description}</span>
      <span className={`text-[9px] ${categoryColors[tool.category] || 'text-theme-faint'}`}>
        {tool.category}
      </span>
    </label>
  )
}

// ─── Permission Rule Row ───

function PermissionRuleRow({ type, rule, scope, onRemove }: {
  type: RuleType
  rule: string
  scope: SettingsScope
  onRemove: () => void
}) {
  const typeIcons: Record<string, { icon: string; color: string }> = {
    allow: { icon: '\u2705', color: 'text-green-400' },
    deny: { icon: '\uD83D\uDEAB', color: 'text-red-400' },
    ask: { icon: '\u2753', color: 'text-amber-400' },
  }
  const { icon, color } = typeIcons[type] || { icon: '?', color: 'text-theme-muted' }

  return (
    <div className="flex items-center gap-2 px-3 py-1.5 hover:bg-border-subtle transition group">
      <span className="text-xs">{icon}</span>
      <span className={`text-[10px] font-semibold uppercase w-10 ${color}`}>{type}</span>
      <span className="text-xs text-theme-primary font-mono flex-1 truncate">{rule}</span>
      <ScopeBadge scope={scope} />
      <button
        onClick={onRemove}
        className="text-theme-faint hover:text-status-error transition opacity-0 group-hover:opacity-100 text-xs"
        title="Remove rule"
      >
        &#10005;
      </button>
    </div>
  )
}

// ─── Main Component ───

export function ToolBrowser({ cardId, allowedTools, isBypass, onToggleTool, onClose }: {
  cardId: string
  allowedTools: string[]
  isBypass: boolean
  onToggleTool: (name: string, checked: boolean) => void
  onClose: () => void
}) {
  const [search, setSearch] = useState('')
  const [showRuleEditor, setShowRuleEditor] = useState(false)
  const [activeTab, setActiveTab] = useState<'tools' | 'permissions'>('tools')

  const merged = useClaudeSettingsStore((s) => s.merged)
  const user = useClaudeSettingsStore((s) => s.user)
  const project = useClaudeSettingsStore((s) => s.project)
  const local = useClaudeSettingsStore((s) => s.local)
  const availableTools = useClaudeSettingsStore((s) => s.availableTools)
  const removePermissionRule = useClaudeSettingsStore((s) => s.removePermissionRule)

  const lowerSearch = search.toLowerCase()

  // Built-in tools
  const filteredBuiltIn = BUILT_IN_TOOLS.filter((t) =>
    t.name.toLowerCase().includes(lowerSearch) || t.description.toLowerCase().includes(lowerSearch)
  )

  // MCP tools (from init event)
  const mcpTools = availableTools
    .filter((t) => t.startsWith('mcp__'))
    .filter((t) => t.toLowerCase().includes(lowerSearch))
    .map((name) => ({
      name,
      description: name.replace(/^mcp__/, '').replace(/__/g, ' > '),
      requiresApproval: true,
      category: 'MCP',
    }))

  // Gather permission rules with scope info
  const permissionRules: { type: RuleType; rule: string; scope: SettingsScope }[] = []
  for (const scope of ['user', 'project', 'local'] as SettingsScope[]) {
    const settings = scope === 'user' ? user : scope === 'project' ? project : local
    if (settings.permissions) {
      for (const type of ['allow', 'deny', 'ask'] as RuleType[]) {
        for (const rule of settings.permissions[type] || []) {
          permissionRules.push({ type, rule, scope })
        }
      }
    }
  }

  return (
    <div className="fixed inset-0 z-[100] flex items-center justify-center bg-black/50" onClick={onClose}>
      <div
        className="w-[520px] max-h-[70vh] rounded-xl border border-border bg-surface-card shadow-2xl flex flex-col overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between border-b border-border px-4 py-3">
          <div className="flex items-center gap-3">
            <h2 className="text-sm font-semibold text-theme-primary">Tools & Permissions</h2>
            <div className="flex gap-1">
              <button
                onClick={() => setActiveTab('tools')}
                className={`px-2 py-0.5 rounded text-[10px] transition ${activeTab === 'tools' ? 'bg-accent-subtle text-accent' : 'text-theme-muted hover:text-theme-tertiary'}`}
              >
                Tools
              </button>
              <button
                onClick={() => setActiveTab('permissions')}
                className={`px-2 py-0.5 rounded text-[10px] transition ${activeTab === 'permissions' ? 'bg-accent-subtle text-accent' : 'text-theme-muted hover:text-theme-tertiary'}`}
              >
                Permissions ({permissionRules.length})
              </button>
            </div>
          </div>
          <button onClick={onClose} className="text-theme-muted hover:text-theme-tertiary transition p-1">
            <svg viewBox="0 0 16 16" fill="none" className="w-3.5 h-3.5" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
              <path d="M4 4l8 8M12 4l-8 8" />
            </svg>
          </button>
        </div>

        {/* Search */}
        <div className="px-4 py-2 border-b border-border-subtle">
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search tools..."
            className="w-full rounded border border-border bg-surface-elevated px-2.5 py-1.5 text-xs text-theme-primary placeholder-theme-muted outline-none focus:border-accent"
            autoFocus
          />
        </div>

        {/* Bypass mode notice */}
        {isBypass && activeTab === 'tools' && (
          <div className="px-4 py-2 bg-amber-500/10 border-b border-amber-500/20">
            <p className="text-[10px] text-amber-400">All tools are allowed — card is in Bypass mode.</p>
          </div>
        )}

        {/* Content */}
        <div className="flex-1 overflow-y-auto">
          {activeTab === 'tools' && (
            <>
              {/* Built-in tools */}
              <div className="px-3 py-1.5">
                <span className="text-[10px] text-theme-faint uppercase tracking-wider font-semibold">Built-in Tools</span>
              </div>
              {filteredBuiltIn.map((tool) => (
                <ToolItem
                  key={tool.name}
                  tool={tool}
                  checked={isBypass || allowedTools.includes(tool.name)}
                  disabled={isBypass}
                  onToggle={onToggleTool}
                />
              ))}

              {/* MCP tools */}
              {mcpTools.length > 0 && (
                <>
                  <div className="px-3 py-1.5 mt-2">
                    <span className="text-[10px] text-theme-faint uppercase tracking-wider font-semibold">MCP Tools</span>
                  </div>
                  {mcpTools.map((tool) => (
                    <ToolItem
                      key={tool.name}
                      tool={tool}
                      checked={isBypass || allowedTools.includes(tool.name)}
                      disabled={isBypass}
                      onToggle={onToggleTool}
                    />
                  ))}
                </>
              )}

              {filteredBuiltIn.length === 0 && mcpTools.length === 0 && (
                <div className="px-4 py-8 text-center text-xs text-theme-muted">No tools match your search.</div>
              )}
            </>
          )}

          {activeTab === 'permissions' && (
            <>
              {permissionRules.length > 0 ? (
                permissionRules.map((pr, i) => (
                  <PermissionRuleRow
                    key={`${pr.scope}-${pr.type}-${pr.rule}`}
                    type={pr.type}
                    rule={pr.rule}
                    scope={pr.scope}
                    onRemove={() => removePermissionRule(pr.scope, pr.type, pr.rule)}
                  />
                ))
              ) : (
                <div className="px-4 py-8 text-center text-xs text-theme-muted">
                  No permission rules configured.
                </div>
              )}
            </>
          )}
        </div>

        {/* Footer */}
        <div className="border-t border-border px-4 py-2 flex justify-between items-center">
          <button
            onClick={() => setShowRuleEditor(true)}
            className="text-[10px] text-accent hover:text-accent/80 transition"
          >
            + Add Permission Rule
          </button>
          <span className="text-[9px] text-theme-faint">
            {allowedTools.length > 0 && !isBypass ? `${allowedTools.length} pre-approved` : ''}
          </span>
        </div>
      </div>

      {/* Permission Rule Editor Modal */}
      {showRuleEditor && (
        <PermissionRuleEditor onClose={() => setShowRuleEditor(false)} />
      )}
    </div>
  )
}
