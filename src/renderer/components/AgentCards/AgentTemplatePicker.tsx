import { useState, useMemo } from 'react'
import { useTemplateStore } from '../../stores/template-store'
import { TemplateCard } from './TemplateCard'
import type { AgentTemplate } from '../../../shared/agent-template-types'
import { getEngineType } from '../../../shared/agent-template-types'

interface AgentTemplatePickerProps {
  onSelect: (template: AgentTemplate) => void
  onCreateCustom: () => void
  onClose: () => void
  initialEngineFilter?: 'all' | 'sdk' | 'cli'
}

export function AgentTemplatePicker({ onSelect, onCreateCustom, onClose, initialEngineFilter }: AgentTemplatePickerProps) {
  const templates = useTemplateStore((s) => s.templates)
  const [search, setSearch] = useState('')
  const [engineFilter, setEngineFilter] = useState<'all' | 'sdk' | 'cli'>(initialEngineFilter ?? 'all')

  const filtered = useMemo(() => {
    let result = templates
    if (engineFilter !== 'all') {
      result = result.filter((t) => getEngineType(t) === engineFilter)
    }
    if (!search) return result
    const q = search.toLowerCase()
    return result.filter(
      (t) =>
        t.name.toLowerCase().includes(q) ||
        t.description.toLowerCase().includes(q) ||
        t.category.toLowerCase().includes(q) ||
        t.tools.some((tool) => tool.toLowerCase().includes(q))
    )
  }, [templates, search, engineFilter])

  const recent = useMemo(
    () =>
      [...filtered]
        .filter((t) => t.lastUsedAt)
        .sort((a, b) => (b.lastUsedAt || 0) - (a.lastUsedAt || 0))
        .slice(0, 3),
    [filtered]
  )

  const categories = useMemo(() => {
    const catMap = new Map<string, AgentTemplate[]>()
    for (const t of filtered) {
      const cat = t.isBuiltIn ? t.category : 'Custom'
      if (!catMap.has(cat)) catMap.set(cat, [])
      catMap.get(cat)!.push(t)
    }
    // Order: General, Planning, Coding, Analysis, Research, then Custom
    const order = ['General', 'Planning', 'Coding', 'Analysis', 'Research', 'CLI', 'Setup', 'Debug', 'Custom']
    return [...catMap.entries()].sort(
      (a, b) => (order.indexOf(a[0]) ?? 99) - (order.indexOf(b[0]) ?? 99)
    )
  }, [filtered])

  return (
    <div className="fixed inset-0 z-[80] flex items-center justify-center bg-black/50" onClick={onClose}>
      <div
        className="w-full max-w-xl max-h-[80vh] rounded-xl border border-border bg-surface shadow-2xl flex flex-col"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between border-b border-border px-4 py-3">
          <h2 className="text-sm font-medium text-theme-primary">New from Template</h2>
          <button
            onClick={onClose}
            className="rounded p-1 text-theme-muted hover:text-theme-tertiary hover:bg-border transition"
          >
            <svg viewBox="0 0 16 16" fill="none" className="w-3.5 h-3.5" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
              <path d="M4 4l8 8M12 4l-8 8" />
            </svg>
          </button>
        </div>

        {/* Search + engine filter */}
        <div className="px-4 py-2 border-b border-border-subtle space-y-2">
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search templates..."
            className="w-full rounded border border-border bg-surface-elevated px-3 py-1.5 text-xs text-theme-primary placeholder-theme-muted outline-none focus:border-accent"
            autoFocus
          />
          <div className="flex gap-1">
            {(['all', 'sdk', 'cli'] as const).map((f) => (
              <button
                key={f}
                onClick={() => setEngineFilter(f)}
                className={`rounded px-2.5 py-0.5 text-[10px] font-medium transition ${
                  engineFilter === f
                    ? 'bg-accent text-white'
                    : 'border border-border text-theme-muted hover:text-theme-secondary hover:border-accent/50'
                }`}
              >
                {f === 'all' ? 'All' : f.toUpperCase()}
              </button>
            ))}
          </div>
        </div>

        {/* Template list */}
        <div className="flex-1 overflow-y-auto px-4 py-3 space-y-4">
          {/* Recently used */}
          {recent.length > 0 && !search && (
            <div>
              <div className="text-[10px] text-theme-muted font-medium uppercase tracking-wider mb-2">
                Recently Used
              </div>
              <div className="grid grid-cols-2 gap-2">
                {recent.map((t) => (
                  <TemplateCard key={t.id} template={t} onClick={() => onSelect(t)} />
                ))}
              </div>
            </div>
          )}

          {/* By category */}
          {categories.map(([category, temps]) => (
            <div key={category}>
              <div className="text-[10px] text-theme-muted font-medium uppercase tracking-wider mb-2">
                {category}
              </div>
              <div className="grid grid-cols-2 gap-2">
                {temps.map((t) => (
                  <TemplateCard key={t.id} template={t} onClick={() => onSelect(t)} />
                ))}
              </div>
            </div>
          ))}

          {filtered.length === 0 && (
            <div className="text-center text-xs text-theme-muted py-8">
              No templates match "{search}"
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="flex items-center justify-end gap-2 border-t border-border px-4 py-3">
          <button
            onClick={onCreateCustom}
            className="rounded bg-accent px-3 py-1.5 text-xs text-white hover:bg-accent/80 transition"
          >
            + Create Custom
          </button>
          <button
            onClick={onClose}
            className="rounded border border-border px-3 py-1.5 text-xs text-theme-secondary hover:bg-border transition"
          >
            Cancel
          </button>
        </div>
      </div>
    </div>
  )
}
