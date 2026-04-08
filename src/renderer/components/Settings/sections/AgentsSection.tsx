import { useState, useMemo } from 'react'
import { useTemplateStore } from '../../../stores/template-store'
import { AgentEditor } from '../../AgentCards/AgentEditor'
import { SettingItem } from '../SettingControls'
import { getEngineType } from '../../../../shared/agent-template-types'
import type { AgentTemplate } from '../../../../shared/agent-template-types'

function matchesSearch(search: string, ...terms: string[]): boolean {
  if (!search) return true
  const q = search.toLowerCase()
  return terms.some((t) => t.toLowerCase().includes(q))
}

function timeAgo(ts: number): string {
  const diff = Date.now() - ts
  const mins = Math.floor(diff / 60000)
  if (mins < 1) return 'just now'
  if (mins < 60) return `${mins}m ago`
  const hours = Math.floor(mins / 60)
  if (hours < 24) return `${hours}h ago`
  const days = Math.floor(hours / 24)
  return `${days}d ago`
}

export function AgentsSection({ search = '' }: { search?: string }) {
  const templates = useTemplateStore((s) => s.templates)
  const deleteTemplate = useTemplateStore((s) => s.deleteTemplate)
  const duplicateTemplate = useTemplateStore((s) => s.duplicateTemplate)

  const [showEditor, setShowEditor] = useState(false)
  const [editingTemplate, setEditingTemplate] = useState<Partial<AgentTemplate> | undefined>(undefined)
  const [builtInExpanded, setBuiltInExpanded] = useState(false)

  const customTemplates = useMemo(() => templates.filter((t) => !t.isBuiltIn), [templates])
  const builtInTemplates = useMemo(() => templates.filter((t) => t.isBuiltIn), [templates])

  const handleEdit = (template: AgentTemplate) => {
    setEditingTemplate(template)
    setShowEditor(true)
  }

  const handleCreate = () => {
    setEditingTemplate(undefined)
    setShowEditor(true)
  }

  const handleDuplicate = async (template: AgentTemplate) => {
    await duplicateTemplate(template.id)
  }

  const handleDelete = (template: AgentTemplate) => {
    if (confirm(`Delete "${template.name}"?`)) {
      deleteTemplate(template.id)
    }
  }

  const handleEditorSave = () => {
    setShowEditor(false)
    setEditingTemplate(undefined)
  }

  const handleEditorClose = () => {
    setShowEditor(false)
    setEditingTemplate(undefined)
  }

  return (
    <div>
      {/* Custom Agent Templates */}
      {matchesSearch(search, 'agent', 'template', 'custom', 'create') && (
        <SettingItem
          category="Agents"
          label="Custom Agent Templates"
          description="Create and manage custom agent templates. These appear in the Agent Template Picker when spawning new agents."
        >
          <div className="space-y-2">
            {customTemplates.length === 0 ? (
              <div className="rounded border border-border-subtle px-3 py-4 text-center text-[11px] text-theme-muted">
                No custom templates yet. Create one to get started.
              </div>
            ) : (
              customTemplates.map((template) => (
                <TemplateRow
                  key={template.id}
                  template={template}
                  onEdit={() => handleEdit(template)}
                  onDuplicate={() => handleDuplicate(template)}
                  onDelete={() => handleDelete(template)}
                />
              ))
            )}

            <button
              onClick={handleCreate}
              className="rounded border border-dashed border-border px-3 py-2 text-xs text-theme-muted hover:text-theme-secondary hover:border-theme-muted transition w-full text-left"
            >
              + Create Custom Agent
            </button>
          </div>
        </SettingItem>
      )}

      {/* Built-in Templates */}
      {matchesSearch(search, 'agent', 'template', 'built-in', 'default') && (
        <SettingItem
          category="Agents"
          label="Built-in Templates"
          description="Default agent templates included with Orbiter. Duplicate any template to create an editable copy."
        >
          <div className="space-y-2">
            <button
              onClick={() => setBuiltInExpanded(!builtInExpanded)}
              className="flex items-center gap-1.5 text-[11px] text-accent hover:text-accent/80 transition"
            >
              <svg
                viewBox="0 0 16 16"
                fill="none"
                className={`w-3 h-3 transition-transform ${builtInExpanded ? 'rotate-90' : ''}`}
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
              >
                <path d="M6 4l4 4-4 4" />
              </svg>
              {builtInExpanded ? 'Hide' : 'Show'} {builtInTemplates.length} built-in templates
            </button>

            {builtInExpanded && (
              <div className="space-y-1">
                {builtInTemplates.map((template) => (
                  <TemplateRow
                    key={template.id}
                    template={template}
                    onDuplicate={() => handleDuplicate(template)}
                    readOnly
                  />
                ))}
              </div>
            )}
          </div>
        </SettingItem>
      )}

      {/* AgentEditor modal */}
      {showEditor && (
        <AgentEditor
          initial={editingTemplate}
          onSave={handleEditorSave}
          onClose={handleEditorClose}
        />
      )}
    </div>
  )
}

// ─── Template Row ───

function TemplateRow({ template, onEdit, onDuplicate, onDelete, readOnly }: {
  template: AgentTemplate
  onEdit?: () => void
  onDuplicate?: () => void
  onDelete?: () => void
  readOnly?: boolean
}) {
  const engine = getEngineType(template)

  return (
    <div className="flex items-center justify-between rounded border border-border px-3 py-2 hover:border-border-strong transition group">
      <div className="flex items-center gap-2.5 min-w-0 flex-1">
        <span className="text-base flex-shrink-0">{template.icon}</span>
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2">
            <span className="text-xs font-medium text-theme-primary truncate">{template.name}</span>
            <span className={`text-[9px] px-1.5 py-0.5 rounded font-medium ${
              engine === 'cli'
                ? 'bg-emerald-500/10 text-emerald-400'
                : 'bg-blue-500/10 text-blue-400'
            }`}>
              {engine.toUpperCase()}
            </span>
            {template.category && (
              <span className="text-[9px] text-theme-faint">{template.category}</span>
            )}
          </div>
          <div className="flex items-center gap-2 mt-0.5">
            {template.description && (
              <span className="text-[10px] text-theme-muted truncate max-w-[280px]">{template.description}</span>
            )}
            {template.useCount && template.useCount > 0 && (
              <span className="text-[9px] text-theme-faint flex-shrink-0">
                used {template.useCount}x
              </span>
            )}
            {template.lastUsedAt && (
              <span className="text-[9px] text-theme-faint flex-shrink-0">
                {timeAgo(template.lastUsedAt)}
              </span>
            )}
          </div>
        </div>
      </div>

      <div className="flex items-center gap-1 opacity-0 group-hover:opacity-100 transition flex-shrink-0 ml-2">
        {!readOnly && onEdit && (
          <button
            onClick={onEdit}
            className="rounded px-2 py-0.5 text-[10px] text-theme-muted hover:text-theme-secondary hover:bg-border-subtle transition"
          >
            Edit
          </button>
        )}
        {onDuplicate && (
          <button
            onClick={onDuplicate}
            className="rounded px-2 py-0.5 text-[10px] text-theme-muted hover:text-theme-secondary hover:bg-border-subtle transition"
          >
            Duplicate
          </button>
        )}
        {!readOnly && onDelete && (
          <button
            onClick={onDelete}
            className="rounded px-2 py-0.5 text-[10px] text-theme-muted hover:text-status-error hover:bg-status-error/10 transition"
          >
            Delete
          </button>
        )}
      </div>
    </div>
  )
}
