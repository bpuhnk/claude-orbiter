import { useState, useMemo } from 'react'
import { ToolSelector } from './ToolSelector'
import { useTemplateStore } from '../../stores/template-store'
import type { AgentTemplate } from '../../../shared/agent-template-types'
import { getEngineType } from '../../../shared/agent-template-types'
import type { PermissionMode, EngineType } from '../../../shared/types'

const MODEL_OPTIONS = [
  { value: 'claude-sonnet-4-6', label: 'Claude Sonnet 4.6' },
  { value: 'claude-opus-4-6', label: 'Claude Opus 4.6' },
  { value: 'claude-haiku-4-5-20251001', label: 'Claude Haiku 4.5' },
]

const PERMISSION_OPTIONS: { value: PermissionMode; label: string; description: string }[] = [
  { value: 'default', label: 'Default', description: 'Ask before editing files or running commands' },
  { value: 'acceptEdits', label: 'Accept Edits', description: 'Auto-allow file edits, ask for commands' },
  { value: 'bypassPermissions', label: 'Bypass', description: 'Auto-allow most operations' },
]

const ICON_PICKER = [
  '\ud83d\udcac', '\ud83d\udccb', '\ud83d\udd28', '\ud83d\udd0d', '\ud83d\udc1b', '\ud83d\udcdd',
  '\ud83c\udf10', '\ud83d\udee1\ufe0f', '\ud83e\uddea', '\ud83e\udd16', '\u2699\ufe0f', '\ud83d\udce6',
  '\ud83d\ude80', '\ud83d\udcca', '\ud83d\udd12', '\ud83c\udfaf', '\ud83d\udca1', '\ud83d\udcda',
  '\ud83d\udd25', '\u26a1', '\ud83c\udf1f', '\ud83e\udde0', '\ud83d\udee0\ufe0f', '\ud83d\udcbb',
]

interface AgentEditorProps {
  initial?: Partial<AgentTemplate>
  onSave: (template: AgentTemplate) => void
  onClose: () => void
}

export function AgentEditor({ initial, onSave, onClose }: AgentEditorProps) {
  const templates = useTemplateStore((s) => s.templates)
  const builtInTemplates = useMemo(() => templates.filter((t) => t.isBuiltIn), [templates])
  const createTemplate = useTemplateStore((s) => s.createTemplate)
  const updateTemplate = useTemplateStore((s) => s.updateTemplate)

  const [name, setName] = useState(initial?.name || '')
  const [icon, setIcon] = useState(initial?.icon || '\ud83e\udd16')
  const [category, setCategory] = useState(initial?.category || 'General')
  const [description, setDescription] = useState(initial?.description || '')
  const [model, setModel] = useState(initial?.model || 'claude-sonnet-4-6')
  const [permissionMode, setPermissionMode] = useState<PermissionMode>(initial?.permissionMode || 'default')
  const [maxTurns, setMaxTurns] = useState(initial?.maxTurns?.toString() || '')
  const [systemPrompt, setSystemPrompt] = useState(initial?.systemPrompt || '')
  const [tools, setTools] = useState<string[]>(initial?.tools || [])
  const [engineType, setEngineType] = useState<EngineType>(initial ? getEngineType(initial as AgentTemplate) : 'sdk')
  const [showIconPicker, setShowIconPicker] = useState(false)

  const isEditing = !!initial?.id && !initial.isBuiltIn

  const handleSave = async () => {
    if (!name.trim()) return

    if (isEditing && initial?.id) {
      await updateTemplate(initial.id, {
        name, icon, category, description, model,
        permissionMode, maxTurns: engineType === 'cli' ? undefined : (maxTurns ? parseInt(maxTurns) : undefined),
        systemPrompt, tools: engineType === 'cli' ? [] : tools,
        engineType,
      })
      const updated = useTemplateStore.getState().getById(initial.id)
      if (updated) onSave(updated)
    } else {
      const template = await createTemplate({
        name, icon, model, systemPrompt, tools: engineType === 'cli' ? [] : tools,
        permissionMode, maxTurns: engineType === 'cli' ? undefined : (maxTurns ? parseInt(maxTurns) : undefined),
        category, description, engineType,
      })
      onSave(template)
    }
  }

  const handleLoadFromTemplate = (templateId: string) => {
    const t = builtInTemplates.find((b) => b.id === templateId)
    if (!t) return
    setSystemPrompt(t.systemPrompt)
    setTools([...t.tools])
    setModel(t.model)
    setPermissionMode(t.permissionMode)
  }

  return (
    <div className="fixed inset-0 z-[80] flex items-center justify-center bg-black/50" onClick={onClose}>
      <div
        className="w-full max-w-lg max-h-[85vh] rounded-xl border border-border bg-surface shadow-2xl flex flex-col"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between border-b border-border px-4 py-3">
          <h2 className="text-sm font-medium text-theme-primary">
            {isEditing ? 'Edit Agent' : 'Create Agent'}
          </h2>
          <button onClick={onClose} className="rounded p-1 text-theme-muted hover:text-theme-tertiary hover:bg-border transition">
            <svg viewBox="0 0 16 16" fill="none" className="w-3.5 h-3.5" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
              <path d="M4 4l8 8M12 4l-8 8" />
            </svg>
          </button>
        </div>

        {/* Form */}
        <div className="flex-1 overflow-y-auto px-4 py-3 space-y-4">
          {/* Name + Icon */}
          <div className="flex gap-2">
            <div className="relative">
              <button
                onClick={() => setShowIconPicker(!showIconPicker)}
                className="w-10 h-10 rounded-lg border border-border bg-surface-elevated flex items-center justify-center text-lg hover:border-accent transition"
              >
                {icon}
              </button>
              {showIconPicker && (
                <div className="absolute top-12 left-0 z-10 grid grid-cols-6 gap-1 rounded-lg border border-border bg-surface-elevated p-2 shadow-lg">
                  {ICON_PICKER.map((emoji) => (
                    <button
                      key={emoji}
                      onClick={() => { setIcon(emoji); setShowIconPicker(false) }}
                      className="w-8 h-8 rounded hover:bg-border transition text-base"
                    >
                      {emoji}
                    </button>
                  ))}
                </div>
              )}
            </div>
            <input
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Agent name"
              className="flex-1 rounded border border-border bg-surface-elevated px-3 py-2 text-sm text-theme-primary placeholder-theme-muted outline-none focus:border-accent"
              autoFocus
            />
          </div>

          {/* Engine type toggle */}
          <div className="space-y-1">
            <div className="text-[10px] text-theme-muted font-medium uppercase tracking-wider">Engine</div>
            <div className="flex gap-1">
              {(['sdk', 'cli'] as const).map((e) => (
                <button
                  key={e}
                  onClick={() => setEngineType(e)}
                  className={`rounded px-3 py-1 text-xs font-medium transition ${
                    engineType === e
                      ? 'bg-accent text-white'
                      : 'border border-border text-theme-muted hover:text-theme-secondary hover:border-accent/50'
                  }`}
                >
                  {e.toUpperCase()}
                </button>
              ))}
              <span className="ml-2 self-center text-[10px] text-theme-faint">
                {engineType === 'cli' ? 'Runs as a Claude Code CLI session' : 'Runs via the Anthropic SDK'}
              </span>
            </div>
          </div>

          {/* Category + Description */}
          <div className="flex gap-2">
            <input
              type="text"
              value={category}
              onChange={(e) => setCategory(e.target.value)}
              placeholder="Category"
              className="w-32 rounded border border-border bg-surface-elevated px-2 py-1.5 text-xs text-theme-primary placeholder-theme-muted outline-none focus:border-accent"
            />
            <input
              type="text"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Short description"
              className="flex-1 rounded border border-border bg-surface-elevated px-2 py-1.5 text-xs text-theme-primary placeholder-theme-muted outline-none focus:border-accent"
            />
          </div>

          {/* Model + Permissions + Max turns */}
          <div className="space-y-2">
            <div className="text-[10px] text-theme-muted font-medium uppercase tracking-wider">Model & Permissions</div>
            <div className="flex gap-2">
              <select
                value={model}
                onChange={(e) => setModel(e.target.value)}
                className="flex-1 rounded border border-border bg-surface-elevated px-2 py-1.5 text-xs text-theme-primary outline-none focus:border-accent"
              >
                {MODEL_OPTIONS.map((m) => (
                  <option key={m.value} value={m.value} className="bg-neutral-800 text-neutral-100">{m.label}</option>
                ))}
              </select>
              <select
                value={permissionMode}
                onChange={(e) => setPermissionMode(e.target.value as PermissionMode)}
                className="flex-1 rounded border border-border bg-surface-elevated px-2 py-1.5 text-xs text-theme-primary outline-none focus:border-accent"
              >
                {PERMISSION_OPTIONS.map((p) => (
                  <option key={p.value} value={p.value} className="bg-neutral-800 text-neutral-100">
                    {p.label}
                  </option>
                ))}
              </select>
              {engineType === 'sdk' && (
                <input
                  type="number"
                  value={maxTurns}
                  onChange={(e) => setMaxTurns(e.target.value)}
                  placeholder="Turns"
                  className="w-20 rounded border border-border bg-surface-elevated px-2 py-1.5 text-xs text-theme-primary placeholder-theme-muted outline-none focus:border-accent"
                  title="Max turns (blank = 50)"
                />
              )}
            </div>
          </div>

          {/* System Prompt */}
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <div className="text-[10px] text-theme-muted font-medium uppercase tracking-wider">System Prompt</div>
              <select
                onChange={(e) => { if (e.target.value) handleLoadFromTemplate(e.target.value); e.target.value = '' }}
                className="text-[10px] text-accent bg-transparent border-none outline-none cursor-pointer"
                defaultValue=""
              >
                <option value="" className="bg-neutral-800 text-neutral-100">Load from template...</option>
                {builtInTemplates.map((t) => (
                  <option key={t.id} value={t.id} className="bg-neutral-800 text-neutral-100">{t.name}</option>
                ))}
              </select>
            </div>
            <textarea
              value={systemPrompt}
              onChange={(e) => setSystemPrompt(e.target.value)}
              placeholder="You are a..."
              rows={6}
              className="w-full rounded border border-border bg-surface-elevated px-3 py-2 text-xs text-theme-primary placeholder-theme-muted outline-none focus:border-accent resize-y font-mono"
            />
          </div>

          {/* Tools */}
          {engineType === 'sdk' ? (
            <div className="space-y-2">
              <div className="text-[10px] text-theme-muted font-medium uppercase tracking-wider">Tools</div>
              <ToolSelector selected={tools} onChange={setTools} />
            </div>
          ) : (
            <div className="rounded border border-border-subtle bg-surface-elevated px-3 py-2 text-[10px] text-theme-muted">
              CLI templates use Claude Code's built-in tool system. Tools are managed by the CLI session.
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="flex items-center justify-end gap-2 border-t border-border px-4 py-3">
          <button onClick={onClose} className="rounded border border-border px-3 py-1.5 text-xs text-theme-secondary hover:bg-border transition">
            Cancel
          </button>
          <button
            onClick={handleSave}
            disabled={!name.trim()}
            className="rounded bg-accent px-4 py-1.5 text-xs text-white hover:bg-accent/80 disabled:opacity-50 transition"
          >
            {isEditing ? 'Save' : 'Create'}
          </button>
        </div>
      </div>
    </div>
  )
}
