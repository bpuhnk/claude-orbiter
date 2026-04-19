import { useState } from 'react'
import { useClaudeSettingsStore } from '../../stores/claude-settings-store'
import {
  HOOK_EVENTS,
  HOOK_EVENT_CATEGORIES,
  TOOL_MATCHER_EVENTS,
  type HookEntry,
  type HookAction,
  type HookEventName,
  type SettingsScope,
} from '../../../shared/claude-settings-types'

const ENV_VARS = [
  { name: '$CLAUDE_TOOL_NAME', desc: 'Name of the tool being used' },
  { name: '$CLAUDE_TOOL_INPUT', desc: 'Raw JSON input to the tool' },
  { name: '$CLAUDE_FILE_PATH', desc: 'Full path of the affected file' },
]

export function HookEditor({ editing, onClose, onSaved }: {
  editing?: { event: string; index: number; entry: HookEntry; scope: SettingsScope }
  onClose: () => void
  onSaved: () => void
}) {
  const existingAction = editing?.entry.hooks[0]

  const [event, setEvent] = useState<HookEventName>((editing?.event || 'PostToolUse') as HookEventName)
  const [matcher, setMatcher] = useState(editing?.entry.matcher || '')
  const [hookType, setHookType] = useState<'command' | 'http'>(existingAction?.type || 'command')
  const [command, setCommand] = useState(existingAction?.type === 'command' ? existingAction.command || '' : '')
  const [url, setUrl] = useState(existingAction?.type === 'http' ? existingAction.url || '' : '')
  const [timeout, setTimeout_] = useState(existingAction?.timeout || 600)
  const [async_, setAsync] = useState(existingAction?.async || false)
  const [statusMessage, setStatusMessage] = useState(existingAction?.statusMessage || '')
  const [scope, setScope] = useState<SettingsScope>(editing?.scope || 'project')
  const [showAdvanced, setShowAdvanced] = useState(false)

  const addHook = useClaudeSettingsStore((s) => s.addHook)
  const updateHook = useClaudeSettingsStore((s) => s.updateHook)

  const hasMatcher = TOOL_MATCHER_EVENTS.includes(event)

  const handleSave = async () => {
    const action: HookAction = hookType === 'command'
      ? { type: 'command', command, ...(timeout !== 600 ? { timeout } : {}), ...(async_ ? { async: true } : {}), ...(statusMessage ? { statusMessage } : {}) }
      : { type: 'http', url, ...(timeout !== 600 ? { timeout } : {}), ...(async_ ? { async: true } : {}), ...(statusMessage ? { statusMessage } : {}) }

    const entry: HookEntry = {
      ...(hasMatcher && matcher ? { matcher } : {}),
      hooks: [action],
    }

    if (editing) {
      await updateHook(scope, editing.event, editing.index, entry)
    } else {
      await addHook(scope, event, entry)
    }
    onSaved()
  }

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <h3 className="text-sm font-semibold text-theme-primary">
          {editing ? 'Edit Hook' : 'New Hook'}
        </h3>
        <button onClick={onClose} className="text-[10px] text-theme-muted hover:text-theme-tertiary transition">
          Back
        </button>
      </div>

      {/* Event */}
      <div>
        <label className="text-[10px] text-theme-muted uppercase tracking-wider font-semibold block mb-1">Event</label>
        <select
          value={event}
          onChange={(e) => setEvent(e.target.value as HookEventName)}
          className="w-full rounded border border-border bg-surface-elevated px-2.5 py-1.5 text-xs text-theme-primary outline-none focus:border-accent"
        >
          {HOOK_EVENT_CATEGORIES.map((cat) => (
            <optgroup key={cat.label} label={cat.label}>
              {cat.events.map((ev) => (
                <option key={ev} value={ev} className="bg-neutral-800 text-neutral-100">{ev}</option>
              ))}
            </optgroup>
          ))}
        </select>
      </div>

      {/* Matcher (only for tool events) */}
      {hasMatcher && (
        <div>
          <label className="text-[10px] text-theme-muted uppercase tracking-wider font-semibold block mb-1">
            Matcher <span className="text-theme-faint font-normal">(tool names, comma-separated)</span>
          </label>
          <input
            type="text"
            value={matcher}
            onChange={(e) => setMatcher(e.target.value)}
            placeholder="Edit, Write"
            className="w-full rounded border border-border bg-surface-elevated px-2.5 py-1.5 text-xs text-theme-primary font-mono placeholder-theme-muted outline-none focus:border-accent"
          />
        </div>
      )}

      {/* Hook Type */}
      <div>
        <label className="text-[10px] text-theme-muted uppercase tracking-wider font-semibold block mb-1">Hook Type</label>
        <div className="flex gap-2">
          <button
            onClick={() => setHookType('command')}
            className={`px-3 py-1.5 rounded text-xs transition ${hookType === 'command' ? 'bg-accent-subtle text-accent border border-accent' : 'text-theme-muted border border-transparent hover:bg-border-subtle'}`}
          >
            Command
          </button>
          <button
            onClick={() => setHookType('http')}
            className={`px-3 py-1.5 rounded text-xs transition ${hookType === 'http' ? 'bg-accent-subtle text-accent border border-accent' : 'text-theme-muted border border-transparent hover:bg-border-subtle'}`}
          >
            HTTP
          </button>
        </div>
      </div>

      {/* Command / URL */}
      {hookType === 'command' ? (
        <div>
          <label className="text-[10px] text-theme-muted uppercase tracking-wider font-semibold block mb-1">Command</label>
          <input
            type="text"
            value={command}
            onChange={(e) => setCommand(e.target.value)}
            placeholder='eslint --fix "$CLAUDE_FILE_PATH"'
            className="w-full rounded border border-border bg-surface-elevated px-2.5 py-1.5 text-xs text-theme-primary font-mono placeholder-theme-muted outline-none focus:border-accent"
          />
          <div className="mt-1.5 flex flex-wrap gap-1">
            <span className="text-[9px] text-theme-faint">Variables:</span>
            {ENV_VARS.map((v) => (
              <button
                key={v.name}
                onClick={() => setCommand((c) => c + (c.endsWith(' ') || !c ? '' : ' ') + v.name)}
                className="text-[9px] text-theme-faint hover:text-accent bg-border-subtle px-1.5 py-0.5 rounded transition font-mono"
                title={v.desc}
              >
                {v.name}
              </button>
            ))}
          </div>
        </div>
      ) : (
        <div>
          <label className="text-[10px] text-theme-muted uppercase tracking-wider font-semibold block mb-1">URL</label>
          <input
            type="text"
            value={url}
            onChange={(e) => setUrl(e.target.value)}
            placeholder="https://hooks.example.com/claude"
            className="w-full rounded border border-border bg-surface-elevated px-2.5 py-1.5 text-xs text-theme-primary font-mono placeholder-theme-muted outline-none focus:border-accent"
          />
        </div>
      )}

      {/* Advanced */}
      <button
        onClick={() => setShowAdvanced(!showAdvanced)}
        className="text-[10px] text-theme-muted hover:text-theme-tertiary transition"
      >
        {showAdvanced ? 'Advanced \u25B4' : 'Advanced \u25BE'}
      </button>

      {showAdvanced && (
        <div className="rounded border border-border-subtle p-3 space-y-3">
          <div className="flex items-center gap-3">
            <label className="text-[10px] text-theme-muted w-16">Timeout</label>
            <input
              type="number"
              value={timeout}
              onChange={(e) => setTimeout_(Number(e.target.value))}
              min={1}
              max={3600}
              className="w-[80px] rounded border border-border bg-surface-elevated px-2 py-1 text-xs text-theme-primary outline-none focus:border-accent"
            />
            <span className="text-[10px] text-theme-faint">seconds</span>
          </div>
          <label className="flex items-center gap-2 cursor-pointer">
            <input
              type="checkbox"
              checked={async_}
              onChange={(e) => setAsync(e.target.checked)}
              className="w-3.5 h-3.5 rounded border-border accent-[var(--accent-primary)]"
            />
            <span className="text-[10px] text-theme-secondary">Run in background</span>
          </label>
          <div className="flex items-center gap-3">
            <label className="text-[10px] text-theme-muted w-16">Status</label>
            <input
              type="text"
              value={statusMessage}
              onChange={(e) => setStatusMessage(e.target.value)}
              placeholder="Linting..."
              className="flex-1 rounded border border-border bg-surface-elevated px-2 py-1 text-xs text-theme-primary placeholder-theme-muted outline-none focus:border-accent"
            />
          </div>
        </div>
      )}

      {/* Scope */}
      <div>
        <label className="text-[10px] text-theme-muted uppercase tracking-wider font-semibold block mb-1">Scope</label>
        <div className="flex gap-2">
          {(['project', 'user', 'local'] as SettingsScope[]).map((s) => (
            <button
              key={s}
              onClick={() => setScope(s)}
              className={`px-3 py-1.5 rounded text-xs transition capitalize ${scope === s ? 'bg-accent-subtle text-accent border border-accent' : 'text-theme-muted border border-transparent hover:bg-border-subtle'}`}
            >
              {s}
            </button>
          ))}
        </div>
      </div>

      {/* Actions */}
      <div className="flex justify-end gap-2 pt-2">
        <button onClick={onClose} className="px-3 py-1.5 rounded text-xs text-theme-muted hover:text-theme-tertiary transition">
          Cancel
        </button>
        <button
          onClick={handleSave}
          disabled={hookType === 'command' ? !command.trim() : !url.trim()}
          className="px-3 py-1.5 rounded bg-accent text-white text-xs font-medium hover:bg-accent/80 transition disabled:opacity-30"
        >
          {editing ? 'Save Hook' : 'Add Hook'}
        </button>
      </div>
    </div>
  )
}
