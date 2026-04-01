import { useState, useEffect, useRef, useMemo, useCallback } from 'react'
import { getCommands, fuzzyMatch, type Command } from './commands'

interface Props {
  open: boolean
  onClose: () => void
}

export function CommandPalette({ open, onClose }: Props) {
  const [query, setQuery] = useState('')
  const [selectedIndex, setSelectedIndex] = useState(0)
  const inputRef = useRef<HTMLInputElement>(null)
  const listRef = useRef<HTMLDivElement>(null)

  // Rebuild commands each time palette opens (picks up current state)
  const commands = useMemo(() => (open ? getCommands() : []), [open])

  const filtered = useMemo(() => {
    if (!query.trim()) return commands

    const searchText = query.trim()
    return commands
      .map((cmd) => {
        const labelMatch = fuzzyMatch(searchText, cmd.label)
        const catMatch = fuzzyMatch(searchText, cmd.category)
        const kwMatch = cmd.keywords ? fuzzyMatch(searchText, cmd.keywords) : { match: false, score: 0 }
        const bestScore = Math.max(
          labelMatch.match ? labelMatch.score : 0,
          catMatch.match ? catMatch.score : 0,
          kwMatch.match ? kwMatch.score : 0
        )
        const matched = labelMatch.match || catMatch.match || kwMatch.match
        return { cmd, matched, score: bestScore }
      })
      .filter((r) => r.matched)
      .sort((a, b) => b.score - a.score)
      .map((r) => r.cmd)
  }, [commands, query])

  // Reset on open
  useEffect(() => {
    if (open) {
      setQuery('')
      setSelectedIndex(0)
      requestAnimationFrame(() => inputRef.current?.focus())
    }
  }, [open])

  // Scroll selected item into view
  useEffect(() => {
    const el = listRef.current?.querySelector(`[data-cmd-index="${selectedIndex}"]`) as HTMLElement | undefined
    el?.scrollIntoView({ block: 'nearest' })
  }, [selectedIndex])

  const execute = useCallback((cmd: Command) => {
    onClose()
    // Defer action slightly so the palette closes first
    requestAnimationFrame(() => cmd.action())
  }, [onClose])

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'ArrowDown') {
      e.preventDefault()
      setSelectedIndex((i) => Math.min(i + 1, filtered.length - 1))
    } else if (e.key === 'ArrowUp') {
      e.preventDefault()
      setSelectedIndex((i) => Math.max(i - 1, 0))
    } else if (e.key === 'Enter') {
      e.preventDefault()
      if (filtered[selectedIndex]) execute(filtered[selectedIndex])
    } else if (e.key === 'Escape') {
      e.preventDefault()
      onClose()
    }
  }

  // Reset selection when filter changes
  useEffect(() => {
    setSelectedIndex(0)
  }, [query])

  if (!open) return null

  // Group by category for display
  const groups: { category: string; commands: Command[] }[] = []
  const seen = new Set<string>()
  for (const cmd of filtered) {
    if (!seen.has(cmd.category)) {
      seen.add(cmd.category)
      groups.push({ category: cmd.category, commands: [] })
    }
    groups.find((g) => g.category === cmd.category)!.commands.push(cmd)
  }

  let flatIndex = 0

  return (
    <div
      className="fixed inset-0 z-[200] flex items-start justify-center pt-[15vh]"
      onClick={onClose}
    >
      {/* Backdrop */}
      <div className="absolute inset-0" style={{ backgroundColor: 'var(--surface-overlay)' }} />

      {/* Palette */}
      <div
        className="relative w-[520px] max-h-[60vh] rounded-xl border border-border bg-surface-card shadow-2xl shadow-black/50 flex flex-col overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Search input */}
        <div className="flex items-center gap-2 px-4 py-3 border-b border-border">
          <svg viewBox="0 0 16 16" fill="none" className="w-4 h-4 text-theme-muted flex-shrink-0" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
            <circle cx="7" cy="7" r="5" />
            <path d="M11 11l3 3" />
          </svg>
          <input
            ref={inputRef}
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={handleKeyDown}
            placeholder="Type a command..."
            className="flex-1 bg-transparent text-sm text-theme-primary placeholder-theme-muted outline-none"
            autoComplete="off"
            spellCheck={false}
          />
          <kbd className="text-[10px] text-theme-faint bg-border-subtle rounded px-1.5 py-0.5 font-mono">
            esc
          </kbd>
        </div>

        {/* Results */}
        <div ref={listRef} className="overflow-y-auto max-h-[50vh] py-1">
          {filtered.length === 0 && (
            <div className="px-4 py-6 text-center text-sm text-theme-muted">
              No matching commands
            </div>
          )}
          {groups.map((group) => (
            <div key={group.category}>
              <div className="px-4 py-1 text-[10px] font-medium text-theme-faint uppercase tracking-wider">
                {group.category}
              </div>
              {group.commands.map((cmd) => {
                const idx = flatIndex++
                const isSelected = idx === selectedIndex
                return (
                  <button
                    key={cmd.id}
                    data-cmd-index={idx}
                    className={`w-full px-4 py-2 text-left text-sm flex items-center justify-between transition ${
                      isSelected
                        ? 'bg-accent-subtle text-theme-primary'
                        : 'text-theme-secondary hover:bg-border-subtle'
                    }`}
                    onClick={() => execute(cmd)}
                    onMouseEnter={() => setSelectedIndex(idx)}
                  >
                    <span>{cmd.label}</span>
                    <span className="text-[10px] text-theme-faint">{cmd.category}</span>
                  </button>
                )
              })}
            </div>
          ))}
        </div>
      </div>
    </div>
  )
}
