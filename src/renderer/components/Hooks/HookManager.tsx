import { useState } from 'react'
import { useClaudeSettingsStore } from '../../stores/claude-settings-store'
import type { HookEntry, SettingsScope, HookEventName } from '../../../shared/claude-settings-types'
import { HOOK_EVENT_CATEGORIES, TOOL_MATCHER_EVENTS } from '../../../shared/claude-settings-types'
import { HookEditor } from './HookEditor'
import { HookTemplates } from './HookTemplates'

function ScopeBadge({ scope }: { scope: string }) {
  const colors: Record<string, string> = {
    user: 'bg-blue-500/20 text-blue-400 border-blue-500/30',
    project: 'bg-green-500/20 text-green-400 border-green-500/30',
    local: 'bg-amber-500/20 text-amber-400 border-amber-500/30',
  }
  return <span className={`text-[9px] px-1.5 py-0.5 rounded border ${colors[scope] || ''}`}>{scope}</span>
}

// ─── Find which scope a hook is defined in ───

interface FlatHook {
  event: string
  index: number
  entry: HookEntry
  scope: SettingsScope
}

function flattenHooks(user: Record<string, HookEntry[]> | undefined, project: Record<string, HookEntry[]> | undefined, local: Record<string, HookEntry[]> | undefined): FlatHook[] {
  const result: FlatHook[] = []
  for (const [scope, hooks] of [
    ['user', user] as const,
    ['project', project] as const,
    ['local', local] as const,
  ]) {
    if (!hooks) continue
    for (const [event, entries] of Object.entries(hooks)) {
      entries.forEach((entry, index) => {
        result.push({ event, index, entry, scope })
      })
    }
  }
  return result
}

export function HookManager() {
  const [showEditor, setShowEditor] = useState(false)
  const [editingHook, setEditingHook] = useState<{ event: string; index: number; entry: HookEntry; scope: SettingsScope } | null>(null)
  const [showTemplates, setShowTemplates] = useState(false)

  const merged = useClaudeSettingsStore((s) => s.merged)
  const user = useClaudeSettingsStore((s) => s.user)
  const project = useClaudeSettingsStore((s) => s.project)
  const local = useClaudeSettingsStore((s) => s.local)
  const removeHook = useClaudeSettingsStore((s) => s.removeHook)
  const setDisableAllHooks = useClaudeSettingsStore((s) => s.setDisableAllHooks)

  const allDisabled = merged.disableAllHooks === true
  const flatHooks = flattenHooks(user.hooks, project.hooks, local.hooks)

  if (showEditor || editingHook) {
    return (
      <HookEditor
        editing={editingHook || undefined}
        onClose={() => { setShowEditor(false); setEditingHook(null) }}
        onSaved={() => { setShowEditor(false); setEditingHook(null) }}
      />
    )
  }

  if (showTemplates) {
    return <HookTemplates onClose={() => setShowTemplates(false)} onInstalled={() => setShowTemplates(false)} />
  }

  return (
    <div className="space-y-4">
      {/* Header actions */}
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-3">
          <button
            onClick={() => setShowEditor(true)}
            className="text-[10px] text-accent hover:text-accent/80 transition"
          >
            + New Hook
          </button>
          <button
            onClick={() => setShowTemplates(true)}
            className="text-[10px] text-theme-muted hover:text-theme-tertiary transition"
          >
            Templates
          </button>
        </div>
        <label className="flex items-center gap-2 cursor-pointer">
          <span className="text-[10px] text-theme-muted">Disable all</span>
          <input
            type="checkbox"
            checked={allDisabled}
            onChange={(e) => setDisableAllHooks('user', e.target.checked)}
            className="w-3.5 h-3.5 rounded border-border accent-[var(--accent-primary)]"
          />
        </label>
      </div>

      {allDisabled && (
        <div className="rounded border border-amber-500/20 bg-amber-500/10 px-3 py-2 text-[10px] text-amber-400">
          All hooks are currently disabled.
        </div>
      )}

      {/* Hook list */}
      {flatHooks.length > 0 ? (
        <div className="space-y-1">
          {flatHooks.map((fh, i) => {
            const hookAction = fh.entry.hooks[0]
            const command = hookAction?.type === 'command' ? hookAction.command : hookAction?.type === 'http' ? hookAction.url : ''
            const hasMatcher = TOOL_MATCHER_EVENTS.includes(fh.event as HookEventName)

            return (
              <div key={`${fh.scope}-${fh.event}-${fh.index}`} className="rounded-md border border-border-subtle p-3 hover:border-border transition group">
                <div className="flex items-center gap-2 mb-1">
                  <span className={`w-2 h-2 rounded-full flex-shrink-0 ${allDisabled ? 'bg-red-400' : 'bg-green-400'}`} />
                  <span className="text-xs font-semibold text-theme-primary">{fh.event}</span>
                  {hasMatcher && fh.entry.matcher && (
                    <span className="text-[10px] text-theme-muted">({fh.entry.matcher})</span>
                  )}
                  <div className="flex-1" />
                  <ScopeBadge scope={fh.scope} />
                </div>
                <div className="pl-4">
                  <p className="text-[10px] text-theme-muted font-mono truncate">{command}</p>
                </div>
                <div className="flex justify-end gap-2 mt-2 opacity-0 group-hover:opacity-100 transition">
                  <button
                    onClick={() => setEditingHook(fh)}
                    className="text-[10px] text-accent hover:text-accent/80 transition"
                  >
                    Edit
                  </button>
                  <button
                    onClick={() => removeHook(fh.scope, fh.event, fh.index)}
                    className="text-[10px] text-status-error hover:text-status-error/80 transition"
                  >
                    Remove
                  </button>
                </div>
              </div>
            )
          })}
        </div>
      ) : (
        <div className="py-8 text-center text-xs text-theme-muted">
          No hooks configured.
          <button onClick={() => setShowTemplates(true)} className="text-accent ml-1 hover:underline">
            Browse templates
          </button>
        </div>
      )}
    </div>
  )
}
