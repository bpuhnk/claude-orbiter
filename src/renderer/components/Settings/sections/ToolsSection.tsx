import { useEffect } from 'react'
import { useClaudeSettingsStore } from '../../../stores/claude-settings-store'
import { useOrbiterStore } from '../../../stores/orbiter-store'
import { SettingItem } from '../SettingControls'
import { ToolBrowser } from '../../ToolBrowser/ToolBrowser'
import { PermissionRuleEditor } from '../../ToolBrowser/PermissionRuleEditor'
import { BUILT_IN_TOOLS, type RuleType, type SettingsScope } from '../../../../shared/claude-settings-types'
import { useState } from 'react'

function matches(text: string, search: string): boolean {
  return !search || text.toLowerCase().includes(search.toLowerCase())
}

export function ToolsSection({ search }: { search: string }) {
  const merged = useClaudeSettingsStore((s) => s.merged)
  const user = useClaudeSettingsStore((s) => s.user)
  const project = useClaudeSettingsStore((s) => s.project)
  const local = useClaudeSettingsStore((s) => s.local)
  const removePermissionRule = useClaudeSettingsStore((s) => s.removePermissionRule)
  const [showRuleEditor, setShowRuleEditor] = useState(false)
  const [showRawJson, setShowRawJson] = useState(false)

  // Load settings for the first project
  const projects = useOrbiterStore((s) => s.projects)
  const load = useClaudeSettingsStore((s) => s.load)
  const projectPath = useClaudeSettingsStore((s) => s.projectPath)

  useEffect(() => {
    const firstProject = Object.values(projects)[0]
    if (firstProject && !projectPath) {
      load(firstProject.path)
    }
  }, [projects, projectPath, load])

  // Gather all permission rules with scope info
  const permissionRules: { type: RuleType; rule: string; scope: SettingsScope }[] = []
  for (const [scope, settings] of [['user', user], ['project', project], ['local', local]] as const) {
    if (settings.permissions) {
      for (const type of ['allow', 'deny', 'ask'] as RuleType[]) {
        for (const rule of settings.permissions[type] || []) {
          permissionRules.push({ type, rule, scope })
        }
      }
    }
  }

  const typeColors: Record<string, string> = {
    allow: 'text-green-400',
    deny: 'text-red-400',
    ask: 'text-amber-400',
  }

  const scopeColors: Record<string, string> = {
    user: 'bg-blue-500/20 text-blue-400 border-blue-500/30',
    project: 'bg-green-500/20 text-green-400 border-green-500/30',
    local: 'bg-amber-500/20 text-amber-400 border-amber-500/30',
  }

  return (
    <div>
      {matches('permission rules allow deny ask', search) && (
        <SettingItem
          category="Tools"
          label="Permission Rules"
          description="Control which tools Claude can use and what patterns they can match. Rules are saved to Claude Code's settings files."
        >
          {permissionRules.length > 0 ? (
            <div className="space-y-1 mb-3">
              {permissionRules.map((pr) => (
                <div key={`${pr.scope}-${pr.type}-${pr.rule}`} className="flex items-center gap-2 rounded border border-border-subtle px-2.5 py-1.5 group">
                  <span className={`text-[10px] font-semibold uppercase w-10 ${typeColors[pr.type]}`}>{pr.type}</span>
                  <span className="text-xs text-theme-primary font-mono flex-1 truncate">{pr.rule}</span>
                  <span className={`text-[9px] px-1.5 py-0.5 rounded border ${scopeColors[pr.scope]}`}>{pr.scope}</span>
                  <button
                    onClick={() => removePermissionRule(pr.scope, pr.type, pr.rule)}
                    className="text-theme-faint hover:text-status-error transition opacity-0 group-hover:opacity-100 text-xs"
                  >
                    &#10005;
                  </button>
                </div>
              ))}
            </div>
          ) : (
            <p className="text-[10px] text-theme-faint mb-3">No permission rules configured.</p>
          )}
          <button
            onClick={() => setShowRuleEditor(true)}
            className="text-[10px] text-accent hover:text-accent/80 transition"
          >
            + Add Permission Rule
          </button>
          {showRuleEditor && <PermissionRuleEditor onClose={() => setShowRuleEditor(false)} />}
        </SettingItem>
      )}

      {matches('built in tools reference', search) && (
        <SettingItem
          category="Tools"
          label="Built-in Tool Reference"
          description="Claude Code's built-in tools and whether they require approval."
        >
          <div className="space-y-0.5">
            {BUILT_IN_TOOLS.map((tool) => (
              <div key={tool.name} className="flex items-center gap-2 text-[10px] py-0.5">
                <span className="font-mono text-theme-primary w-[110px]">{tool.name}</span>
                <span className="text-theme-muted flex-1">{tool.description}</span>
                <span className={tool.requiresApproval ? 'text-amber-400' : 'text-green-400'}>
                  {tool.requiresApproval ? 'Approval' : 'Auto'}
                </span>
              </div>
            ))}
          </div>
        </SettingItem>
      )}

      {matches('raw json settings', search) && (
        <SettingItem
          category="Tools"
          label="Show Raw JSON"
          description="View the raw permissions section from Claude's settings files."
        >
          <button
            onClick={() => setShowRawJson(!showRawJson)}
            className="text-[10px] text-accent hover:text-accent/80 transition"
          >
            {showRawJson ? 'Hide' : 'Show'} Raw JSON
          </button>
          {showRawJson && (
            <pre className="mt-2 rounded border border-border-subtle bg-surface-elevated p-3 text-[10px] text-theme-secondary font-mono overflow-x-auto max-h-[200px] overflow-y-auto">
              {JSON.stringify(merged.permissions || {}, null, 2)}
            </pre>
          )}
        </SettingItem>
      )}
    </div>
  )
}
