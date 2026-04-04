import { useState, useMemo } from 'react'
import { usePromptStore } from '../../stores/prompt-store'
import { PromptEditor } from './PromptEditor'
import type { SavedPrompt } from '../../../shared/prompt-types'

interface PromptLibraryProps {
  onSend: (promptText: string) => void
  onClose: () => void
}

export function PromptLibrary({ onSend, onClose }: PromptLibraryProps) {
  const prompts = usePromptStore((s) => s.prompts)
  const recordUse = usePromptStore((s) => s.recordUse)
  const deletePrompt = usePromptStore((s) => s.deletePrompt)
  const [search, setSearch] = useState('')
  const [expanded, setExpanded] = useState<string | null>(null)
  const [showEditor, setShowEditor] = useState(false)

  const filtered = useMemo(() => {
    if (!search) return prompts
    const q = search.toLowerCase()
    return prompts.filter(
      (p) =>
        p.name.toLowerCase().includes(q) ||
        p.category.toLowerCase().includes(q) ||
        p.tags.some((t) => t.toLowerCase().includes(q)) ||
        p.prompt.toLowerCase().includes(q)
    )
  }, [prompts, search])

  const recent = useMemo(
    () =>
      [...filtered]
        .filter((p) => p.lastUsedAt > 0)
        .sort((a, b) => b.lastUsedAt - a.lastUsedAt)
        .slice(0, 3),
    [filtered]
  )

  const categories = useMemo(() => {
    const catMap = new Map<string, SavedPrompt[]>()
    for (const p of filtered) {
      if (!catMap.has(p.category)) catMap.set(p.category, [])
      catMap.get(p.category)!.push(p)
    }
    return [...catMap.entries()]
  }, [filtered])

  const handleSend = (prompt: SavedPrompt) => {
    recordUse(prompt.id)
    onSend(prompt.prompt)
    onClose()
  }

  return (
    <div className="fixed inset-0 z-[80] flex items-center justify-center bg-black/50" onClick={onClose}>
      <div
        className="w-full max-w-md max-h-[75vh] rounded-xl border border-border bg-surface shadow-2xl flex flex-col"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between border-b border-border px-4 py-3">
          <h2 className="text-sm font-medium text-theme-primary">Prompt Library</h2>
          <button onClick={onClose} className="rounded p-1 text-theme-muted hover:text-theme-tertiary hover:bg-border transition">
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
            placeholder="Search prompts..."
            className="w-full rounded border border-border bg-surface-elevated px-3 py-1.5 text-xs text-theme-primary placeholder-theme-muted outline-none focus:border-accent"
            autoFocus
          />
        </div>

        {/* Prompt list */}
        <div className="flex-1 overflow-y-auto px-4 py-3 space-y-3">
          {recent.length > 0 && !search && (
            <div>
              <div className="text-[10px] text-theme-muted font-medium uppercase tracking-wider mb-1.5">
                Recently Used
              </div>
              {recent.map((p) => (
                <PromptRow
                  key={`recent-${p.id}`}
                  prompt={p}
                  expanded={expanded === p.id}
                  onToggle={() => setExpanded(expanded === p.id ? null : p.id)}
                  onSend={() => handleSend(p)}
                  onDelete={!p.isBuiltIn ? () => deletePrompt(p.id) : undefined}
                />
              ))}
            </div>
          )}

          {categories.map(([category, proms]) => (
            <div key={category}>
              <div className="text-[10px] text-theme-muted font-medium uppercase tracking-wider mb-1.5">
                {category}
              </div>
              {proms.map((p) => (
                <PromptRow
                  key={p.id}
                  prompt={p}
                  expanded={expanded === p.id}
                  onToggle={() => setExpanded(expanded === p.id ? null : p.id)}
                  onSend={() => handleSend(p)}
                  onDelete={!p.isBuiltIn ? () => deletePrompt(p.id) : undefined}
                />
              ))}
            </div>
          ))}

          {filtered.length === 0 && (
            <div className="text-center text-xs text-theme-muted py-8">No prompts found</div>
          )}
        </div>

        {/* Footer */}
        <div className="flex items-center justify-end gap-2 border-t border-border px-4 py-3">
          <button
            onClick={() => setShowEditor(true)}
            className="rounded bg-accent px-3 py-1.5 text-xs text-white hover:bg-accent/80 transition"
          >
            + New Prompt
          </button>
        </div>

        {showEditor && <PromptEditor onClose={() => setShowEditor(false)} />}
      </div>
    </div>
  )
}

function PromptRow({
  prompt, expanded, onToggle, onSend, onDelete,
}: {
  prompt: SavedPrompt
  expanded: boolean
  onToggle: () => void
  onSend: () => void
  onDelete?: () => void
}) {
  return (
    <div className="mb-1 rounded border border-border-subtle hover:border-border transition">
      <div className="flex items-center gap-2 px-2.5 py-1.5">
        <button onClick={onToggle} className="flex-1 text-left text-xs text-theme-secondary hover:text-theme-primary transition truncate">
          {prompt.name}
        </button>
        {onDelete && (
          <button
            onClick={onDelete}
            className="text-[9px] text-theme-faint hover:text-status-error transition"
            title="Delete"
          >
            x
          </button>
        )}
        <button
          onClick={onSend}
          className="rounded bg-accent/10 text-accent px-2 py-0.5 text-[10px] hover:bg-accent/20 transition flex-shrink-0"
        >
          Send
        </button>
      </div>
      {expanded && (
        <div className="border-t border-border-subtle px-2.5 py-2 text-[10px] text-theme-muted whitespace-pre-wrap">
          {prompt.prompt}
        </div>
      )}
    </div>
  )
}
