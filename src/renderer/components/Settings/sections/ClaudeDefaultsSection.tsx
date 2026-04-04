import { useState } from 'react'
import { useSettingsStore } from '../../../stores/settings-store'
import { CLAUDE_MODELS, PERMISSION_MODES } from '../../../lib/constants'
import { SettingItem, SettingSelect } from '../SettingControls'
import type { ClaudeMdTemplate } from '../../../../shared/settings-types'

function matchesSearch(search: string, ...terms: string[]): boolean {
  if (!search) return true
  const q = search.toLowerCase()
  return terms.some((t) => t.toLowerCase().includes(q))
}

export function ClaudeDefaultsSection({ search = '' }: { search?: string }) {
  const defaultModel = useSettingsStore((s) => s.claude.defaultModel)
  const defaultPermissionMode = useSettingsStore((s) => s.claude.defaultPermissionMode)
  const templates = useSettingsStore((s) => s.claude.claudeTemplates) || []
  const defaultTemplateId = useSettingsStore((s) => s.claude.defaultTemplateId)
  const updateSettings = useSettingsStore((s) => s.update)

  const [editingId, setEditingId] = useState<string | null>(null)
  const [isNew, setIsNew] = useState(false)
  const [editName, setEditName] = useState('')
  const [editContent, setEditContent] = useState('')

  const startEdit = (template: ClaudeMdTemplate) => {
    setEditingId(template.id)
    setEditName(template.name)
    setEditContent(template.content)
    setIsNew(false)
  }

  const saveEdit = () => {
    if (!editingId || !editName.trim()) return
    if (isNew) {
      // Add new template on save
      const newTemplate: ClaudeMdTemplate = { id: editingId, name: editName.trim(), content: editContent }
      updateSettings({ claude: { claudeTemplates: [...templates, newTemplate] } })
    } else {
      // Update existing
      const updated = templates.map((t) =>
        t.id === editingId ? { ...t, name: editName.trim(), content: editContent } : t
      )
      updateSettings({ claude: { claudeTemplates: updated } })
    }
    setEditingId(null)
    setIsNew(false)
  }

  const cancelEdit = () => {
    setEditingId(null)
    setIsNew(false)
  }

  const addTemplate = () => {
    const id = `template-${Date.now()}`
    setEditingId(id)
    setEditName('New Template')
    setEditContent('')
    setIsNew(true)
  }

  const deleteTemplate = (id: string) => {
    const updated = templates.filter((t) => t.id !== id)
    const newDefault = defaultTemplateId === id ? null : defaultTemplateId
    updateSettings({ claude: { claudeTemplates: updated, defaultTemplateId: newDefault } })
    if (editingId === id) setEditingId(null)
  }

  const setDefault = (id: string | null) => {
    updateSettings({ claude: { defaultTemplateId: id } })
  }

  return (
    <div>
      {matchesSearch(search, 'model', 'claude', 'sonnet', 'opus', 'haiku') && (
        <SettingItem category="Claude" label="Default Model" description="The model used when creating new Claude cards and projects.">
          <SettingSelect
            value={defaultModel}
            onChange={(v) => updateSettings({ claude: { defaultModel: v } })}
            options={CLAUDE_MODELS.map((m) => ({ value: m.value, label: m.label }))}
          />
        </SettingItem>
      )}

      {matchesSearch(search, 'permission', 'mode', 'bypass', 'accept', 'edit') && (
        <SettingItem category="Claude" label="Default Permission Mode" description="Controls how new Claude instances handle tool permissions. 'Bypass' skips all approval prompts.">
          <SettingSelect
            value={defaultPermissionMode}
            onChange={(v) => updateSettings({ claude: { defaultPermissionMode: v } })}
            options={PERMISSION_MODES.map((m) => ({ value: m.value, label: `${m.label} — ${m.description}` }))}
          />
        </SettingItem>
      )}

      {matchesSearch(search, 'claude', 'template', 'md', 'instructions', 'guidelines') && (
        <SettingItem
          category="Claude"
          label="CLAUDE.md Templates"
          description="Templates for the CLAUDE.md file injected when creating new projects. Select a default template to pre-select in the Create Project dialog."
        >
          <div className="space-y-3">
            {/* Default template selector */}
            <SettingSelect
              value={defaultTemplateId || ''}
              onChange={(v) => setDefault(v || null)}
              options={[
                { value: '', label: 'None — no default' },
                ...templates.map((t) => ({ value: t.id, label: t.name })),
              ]}
            />

            {/* Template list */}
            <div className="space-y-2">
              {templates.map((template) => (
                <div key={template.id} className="rounded border border-border">
                  {editingId === template.id ? (
                    /* Edit mode */
                    <div className="p-3 space-y-2">
                      <input
                        type="text"
                        value={editName}
                        onChange={(e) => setEditName(e.target.value)}
                        placeholder="Template name"
                        className="w-full rounded border border-border bg-surface-elevated px-2.5 py-1.5 text-xs text-theme-primary outline-none focus:border-accent"
                        autoFocus
                      />
                      <textarea
                        value={editContent}
                        onChange={(e) => setEditContent(e.target.value)}
                        placeholder="# CLAUDE.md content..."
                        rows={14}
                        className="w-full rounded border border-border bg-surface-elevated px-2.5 py-2 text-xs text-theme-primary outline-none focus:border-accent font-mono resize-y leading-relaxed"
                      />
                      <div className="flex items-center gap-2">
                        <button
                          onClick={saveEdit}
                          className="rounded px-3 py-1 text-xs bg-accent text-white hover:bg-accent/80 transition"
                        >
                          Save
                        </button>
                        <button
                          onClick={cancelEdit}
                          className="rounded px-3 py-1 text-xs text-theme-muted hover:text-theme-secondary hover:bg-border-subtle transition"
                        >
                          Cancel
                        </button>
                      </div>
                    </div>
                  ) : (
                    /* View mode */
                    <div className="flex items-center justify-between px-3 py-2.5">
                      <div className="flex items-center gap-2 min-w-0">
                        <span className="text-xs font-medium text-theme-primary">{template.name}</span>
                        {defaultTemplateId === template.id && (
                          <span className="text-[9px] text-accent bg-accent-subtle rounded px-1.5 py-0.5">default</span>
                        )}
                        <span className="text-[10px] text-theme-faint">
                          {template.content ? `${template.content.split('\n').length} lines` : 'empty'}
                        </span>
                      </div>
                      <div className="flex items-center gap-1">
                        <button
                          onClick={() => startEdit(template)}
                          className="rounded px-2 py-0.5 text-[10px] text-theme-muted hover:text-theme-secondary hover:bg-border-subtle transition"
                        >
                          Edit
                        </button>
                        <button
                          onClick={() => deleteTemplate(template.id)}
                          className="rounded px-2 py-0.5 text-[10px] text-theme-muted hover:text-status-error hover:bg-status-error/10 transition"
                        >
                          Delete
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              ))}
            </div>

            {/* New template form (shown when adding) */}
            {isNew && editingId && (
              <div className="rounded border border-accent p-3 space-y-2">
                <input
                  type="text"
                  value={editName}
                  onChange={(e) => setEditName(e.target.value)}
                  placeholder="Template name"
                  className="w-full rounded border border-border bg-surface-elevated px-2.5 py-1.5 text-xs text-theme-primary outline-none focus:border-accent"
                  autoFocus
                />
                <textarea
                  value={editContent}
                  onChange={(e) => setEditContent(e.target.value)}
                  placeholder="# CLAUDE.md content..."
                  rows={14}
                  className="w-full rounded border border-border bg-surface-elevated px-2.5 py-2 text-xs text-theme-primary outline-none focus:border-accent font-mono resize-y leading-relaxed"
                />
                <div className="flex items-center gap-2">
                  <button
                    onClick={saveEdit}
                    className="rounded px-3 py-1 text-xs bg-accent text-white hover:bg-accent/80 transition"
                  >
                    Save
                  </button>
                  <button
                    onClick={cancelEdit}
                    className="rounded px-3 py-1 text-xs text-theme-muted hover:text-theme-secondary hover:bg-border-subtle transition"
                  >
                    Cancel
                  </button>
                </div>
              </div>
            )}

            {/* Add button */}
            {!isNew && (
              <button
                onClick={addTemplate}
                className="rounded border border-dashed border-border px-3 py-2 text-xs text-theme-muted hover:text-theme-secondary hover:border-theme-muted transition w-full text-left"
              >
                + New template
              </button>
            )}
          </div>
        </SettingItem>
      )}
      {/* SDK Engine Settings */}
      {matchesSearch(search, 'sandbox', 'security', 'path', 'restriction', 'classifier', 'thinking', 'compaction') && (
        <SdkSettingsSection search={search} />
      )}
    </div>
  )
}

function SdkSettingsSection({ search = '' }: { search?: string }) {
  const sdk = useSettingsStore((s) => s.sdk)
  const updateSettings = useSettingsStore((s) => s.update)
  const updateSdk = (partial: Record<string, unknown>) => updateSettings({ sdk: partial } as any)

  return (
    <>
      {matchesSearch(search, 'sandbox', 'security', 'path') && (
        <SettingItem category="SDK Engine" label="Sandbox Mode" description="Controls file path restrictions for SDK card tools.">
          <SettingSelect
            value={sdk?.sandboxMode || 'permissive'}
            onChange={(v) => updateSdk({ sandboxMode: v })}
            options={[
              { value: 'disabled', label: 'Disabled — no restrictions' },
              { value: 'permissive', label: 'Permissive — project + home read, project write' },
              { value: 'strict', label: 'Strict — project + temp only' },
            ]}
          />
        </SettingItem>
      )}

      {matchesSearch(search, 'classifier', 'auto', 'approve', 'haiku') && (
        <SettingItem category="SDK Engine" label="Permission Classifier" description="Use Haiku to auto-approve safe tool calls. Adds ~0.5s latency per classified call.">
          <label className="flex items-center gap-2 text-xs text-theme-secondary cursor-pointer mt-1">
            <input
              type="checkbox"
              checked={sdk?.classifierEnabled || false}
              onChange={(e) => updateSdk({ classifierEnabled: e.target.checked })}
              className="accent-accent"
            />
            Enable AI-based auto-approve
          </label>
        </SettingItem>
      )}

      {matchesSearch(search, 'thinking', 'extended', 'reasoning') && (
        <SettingItem category="SDK Engine" label="Extended Thinking" description="Enable Claude's extended thinking for more thorough reasoning.">
          <label className="flex items-center gap-2 text-xs text-theme-secondary cursor-pointer mt-1">
            <input
              type="checkbox"
              checked={sdk?.extendedThinking || false}
              onChange={(e) => updateSdk({ extendedThinking: e.target.checked })}
              className="accent-accent"
            />
            Enable extended thinking
          </label>
          {sdk?.extendedThinking && (
            <div className="flex items-center gap-2 mt-2">
              <span className="text-xs text-theme-muted">Budget:</span>
              <input
                type="number"
                value={sdk?.thinkingBudget || 10000}
                onChange={(e) => updateSdk({ thinkingBudget: parseInt(e.target.value) || 10000 })}
                className="w-24 rounded border border-border bg-surface-elevated px-2 py-1 text-xs text-theme-primary outline-none focus:border-accent"
                min={1000}
                max={100000}
                step={1000}
              />
              <span className="text-[10px] text-theme-faint">tokens</span>
            </div>
          )}
        </SettingItem>
      )}

      {matchesSearch(search, 'compaction', 'context', 'model') && (
        <SettingItem category="SDK Engine" label="Compaction Model" description="Model used for context summarization. Leave blank to use the card's model.">
          <SettingSelect
            value={sdk?.compactionModel || ''}
            onChange={(v) => updateSdk({ compactionModel: v })}
            options={[
              { value: '', label: 'Same as card model' },
              { value: 'claude-haiku-4-5-20251001', label: 'Haiku (cheaper)' },
              { value: 'claude-sonnet-4-6', label: 'Sonnet' },
            ]}
          />
        </SettingItem>
      )}
    </>
  )
}
