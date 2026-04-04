import { useState } from 'react'
import { usePromptStore } from '../../stores/prompt-store'

interface PromptEditorProps {
  initial?: { name?: string; prompt?: string; category?: string; tags?: string[] }
  onClose: () => void
}

export function PromptEditor({ initial, onClose }: PromptEditorProps) {
  const createPrompt = usePromptStore((s) => s.createPrompt)
  const [name, setName] = useState(initial?.name || '')
  const [prompt, setPrompt] = useState(initial?.prompt || '')
  const [category, setCategory] = useState(initial?.category || 'Custom')
  const [tags, setTags] = useState(initial?.tags?.join(', ') || '')

  const handleSave = async () => {
    if (!name.trim() || !prompt.trim()) return
    await createPrompt({
      name: name.trim(),
      prompt: prompt.trim(),
      category,
      tags: tags.split(',').map((t) => t.trim()).filter(Boolean),
    })
    onClose()
  }

  return (
    <div className="fixed inset-0 z-[80] flex items-center justify-center bg-black/50" onClick={onClose}>
      <div
        className="w-full max-w-md rounded-xl border border-border bg-surface shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b border-border px-4 py-3">
          <h2 className="text-sm font-medium text-theme-primary">New Prompt</h2>
          <button onClick={onClose} className="rounded p-1 text-theme-muted hover:text-theme-tertiary hover:bg-border transition">
            <svg viewBox="0 0 16 16" fill="none" className="w-3.5 h-3.5" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
              <path d="M4 4l8 8M12 4l-8 8" />
            </svg>
          </button>
        </div>

        <div className="px-4 py-3 space-y-3">
          <input
            type="text"
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="Prompt name"
            className="w-full rounded border border-border bg-surface-elevated px-3 py-1.5 text-xs text-theme-primary placeholder-theme-muted outline-none focus:border-accent"
            autoFocus
          />
          <textarea
            value={prompt}
            onChange={(e) => setPrompt(e.target.value)}
            placeholder="Prompt text..."
            rows={6}
            className="w-full rounded border border-border bg-surface-elevated px-3 py-2 text-xs text-theme-primary placeholder-theme-muted outline-none focus:border-accent resize-y"
          />
          <div className="flex gap-2">
            <input
              type="text"
              value={category}
              onChange={(e) => setCategory(e.target.value)}
              placeholder="Category"
              className="w-28 rounded border border-border bg-surface-elevated px-2 py-1.5 text-xs text-theme-primary placeholder-theme-muted outline-none focus:border-accent"
            />
            <input
              type="text"
              value={tags}
              onChange={(e) => setTags(e.target.value)}
              placeholder="Tags (comma-separated)"
              className="flex-1 rounded border border-border bg-surface-elevated px-2 py-1.5 text-xs text-theme-primary placeholder-theme-muted outline-none focus:border-accent"
            />
          </div>
        </div>

        <div className="flex items-center justify-end gap-2 border-t border-border px-4 py-3">
          <button onClick={onClose} className="rounded border border-border px-3 py-1.5 text-xs text-theme-secondary hover:bg-border transition">
            Cancel
          </button>
          <button
            onClick={handleSave}
            disabled={!name.trim() || !prompt.trim()}
            className="rounded bg-accent px-4 py-1.5 text-xs text-white hover:bg-accent/80 disabled:opacity-50 transition"
          >
            Save
          </button>
        </div>
      </div>
    </div>
  )
}
