import { useState, useRef, useEffect, useCallback, type KeyboardEvent } from 'react'
import type { CardState, FileTreeEntry } from '../../../shared/types'
import { useOrbiterStore } from '../../stores/orbiter-store'

// ─── Slash Commands ───

interface SlashCommand {
  name: string
  description: string
  action: 'prompt' | 'local'
  prompt?: string
}

const SLASH_COMMANDS: SlashCommand[] = [
  { name: 'review', description: 'Review code for issues and improvements', action: 'prompt', prompt: 'Review the code in this project for bugs, issues, and improvements. Be specific about file paths and line numbers.' },
  { name: 'explain', description: 'Explain how the codebase works', action: 'prompt', prompt: 'Explain how this codebase is structured and how the key components work together. Start with a high-level overview, then go into detail.' },
  { name: 'test', description: 'Generate tests for the project', action: 'prompt', prompt: 'Analyze the codebase and generate comprehensive tests. Focus on untested code paths and edge cases.' },
  { name: 'fix', description: 'Find and fix bugs', action: 'prompt', prompt: 'Scan the codebase for bugs, errors, and potential issues. Fix any problems you find.' },
  { name: 'refactor', description: 'Suggest refactoring improvements', action: 'prompt', prompt: 'Analyze the codebase and suggest refactoring improvements. Focus on code clarity, reducing duplication, and better abstractions.' },
  { name: 'docs', description: 'Generate documentation', action: 'prompt', prompt: 'Generate documentation for this codebase. Include an overview, architecture description, and key API documentation.' },
  { name: 'security', description: 'Audit for security vulnerabilities', action: 'prompt', prompt: 'Perform a security audit of this codebase. Check for common vulnerabilities (injection, XSS, CSRF, auth issues, secrets in code, etc.).' },
  { name: 'perf', description: 'Analyze performance bottlenecks', action: 'prompt', prompt: 'Analyze this codebase for performance bottlenecks and optimization opportunities.' },
  { name: 'deps', description: 'Analyze dependencies and updates', action: 'prompt', prompt: 'Analyze the project dependencies. Check for outdated packages, security vulnerabilities, and unused dependencies.' },
  { name: 'clear', description: 'Clear the conversation history', action: 'local' },
  { name: 'compact', description: 'Summarize and compact the conversation', action: 'prompt', prompt: 'Summarize our conversation so far in a concise format. List key decisions made, files modified, and remaining tasks.' },
]

type AutocompleteMode = 'none' | 'file' | 'command'

interface AutocompleteItem {
  id: string
  label: string
  description?: string
  icon: string
  data: FileTreeEntry | SlashCommand
  type: 'file' | 'command'
}

// ─── Component ───

export function CardInput({ card }: { card: CardState }) {
  const [input, setInput] = useState('')
  const textareaRef = useRef<HTMLTextAreaElement>(null)
  const removeContextFile = useOrbiterStore((s) => s.removeContextFile)
  const addUserMessage = useOrbiterStore((s) => s.addUserMessage)
  const sendCardMessage = useOrbiterStore((s) => s.sendCardMessage)

  const [autocompleteMode, setAutocompleteMode] = useState<AutocompleteMode>('none')
  const [autocompleteItems, setAutocompleteItems] = useState<AutocompleteItem[]>([])
  const [selectedIndex, setSelectedIndex] = useState(0)
  const [triggerStartPos, setTriggerStartPos] = useState(0)

  const projectPath = useCallback(() => {
    const state = useOrbiterStore.getState()
    const conn = state.connections.find((c) => c.target === card.id)
    if (!conn) return null
    const project = state.projects[conn.source]
    return project?.path || null
  }, [card.id])

  const flattenTree = useCallback((entries: FileTreeEntry[], result: FileTreeEntry[] = []): FileTreeEntry[] => {
    for (const entry of entries) {
      result.push(entry)
      if (entry.isDirectory && entry.children) {
        flattenTree(entry.children, result)
      }
    }
    return result
  }, [])

  // ─── File autocomplete ───

  const searchFiles = useCallback(async (query: string) => {
    const root = projectPath()
    if (!root) {
      setAutocompleteMode('none')
      return
    }
    const tree = await window.api.listDirectory(root, 10)
    const flat = flattenTree(tree)
    const lower = query.toLowerCase()
    const filtered = flat.filter((f) =>
      f.name.toLowerCase().includes(lower) || f.path.replace(root + '/', '').toLowerCase().includes(lower)
    ).slice(0, 10)

    const items: AutocompleteItem[] = filtered.map((f) => ({
      id: f.path,
      label: root ? f.path.replace(root + '/', '') : f.name,
      icon: f.isDirectory ? '\uD83D\uDCC1' : '\uD83D\uDCC4',
      data: f,
      type: 'file'
    }))

    setAutocompleteItems(items)
    setSelectedIndex(0)
    setAutocompleteMode(items.length > 0 ? 'file' : 'none')
  }, [projectPath, flattenTree])

  // ─── Command autocomplete ───

  const searchCommands = useCallback((query: string) => {
    const lower = query.toLowerCase()
    const filtered = SLASH_COMMANDS.filter((c) =>
      c.name.includes(lower) || c.description.toLowerCase().includes(lower)
    )

    const items: AutocompleteItem[] = filtered.map((c) => ({
      id: c.name,
      label: `/${c.name}`,
      description: c.description,
      icon: '\u2318',
      data: c,
      type: 'command'
    }))

    setAutocompleteItems(items)
    setSelectedIndex(0)
    setAutocompleteMode(items.length > 0 ? 'command' : 'none')
  }, [])

  // ─── Input handling ───

  const handleInputChange = (value: string) => {
    setInput(value)

    const textarea = textareaRef.current
    if (!textarea) return
    const cursorPos = textarea.selectionStart
    const textBeforeCursor = value.substring(0, cursorPos)

    // Check for / at start of input
    const slashMatch = textBeforeCursor.match(/^\/(\S*)$/)
    if (slashMatch) {
      setTriggerStartPos(0)
      searchCommands(slashMatch[1])
      return
    }

    // Check for @ trigger
    const atMatch = textBeforeCursor.match(/@([^\s]*)$/)
    if (atMatch) {
      setTriggerStartPos(cursorPos - atMatch[0].length)
      searchFiles(atMatch[1])
      return
    }

    setAutocompleteMode('none')
  }

  const selectItem = useCallback((item: AutocompleteItem) => {
    if (item.type === 'file') {
      const entry = item.data as FileTreeEntry
      const root = projectPath()
      const relativePath = root ? entry.path.replace(root + '/', '') : entry.name
      const before = input.substring(0, triggerStartPos)
      const after = input.substring(textareaRef.current?.selectionStart || input.length)
      const newInput = `${before}\`${relativePath}\`${after}`
      setInput(newInput)
      useOrbiterStore.getState().addContextFile(card.id, entry.path)

      requestAnimationFrame(() => {
        if (textareaRef.current) {
          const pos = before.length + relativePath.length + 2
          textareaRef.current.focus()
          textareaRef.current.selectionStart = pos
          textareaRef.current.selectionEnd = pos
        }
      })
    } else if (item.type === 'command') {
      const cmd = item.data as SlashCommand
      if (cmd.action === 'local' && cmd.name === 'clear') {
        // Clear handled locally - no message sent
        setInput('')
        setAutocompleteMode('none')
        // TODO: implement clear conversation in store
        return
      }
      if (cmd.action === 'prompt' && cmd.prompt) {
        setInput(cmd.prompt)
        setAutocompleteMode('none')
        // Auto-submit the command
        requestAnimationFrame(() => {
          const message = cmd.prompt!
          addUserMessage(card.id, `/${cmd.name}`)
          sendCardMessage(card.id, message)
          setInput('')
        })
        return
      }
    }
    setAutocompleteMode('none')
  }, [input, triggerStartPos, card.id, projectPath, addUserMessage, sendCardMessage])

  const handleSubmit = () => {
    const trimmed = input.trim()
    if (!trimmed && card.contextFiles.length === 0) return

    let message = ''
    if (card.contextFiles.length > 0) {
      const refs = card.contextFiles.map((f) => `\`${f}\``).join(', ')
      message = `Read and include ${refs} in your context.`
      if (trimmed) {
        message += `\n\n${trimmed}`
      }
      for (const f of card.contextFiles) {
        removeContextFile(card.id, f)
      }
    } else {
      message = trimmed
    }

    addUserMessage(card.id, message)
    sendCardMessage(card.id, message)
    setInput('')
  }

  const handleKeyDown = (e: KeyboardEvent) => {
    if (autocompleteMode !== 'none') {
      if (e.key === 'ArrowDown') {
        e.preventDefault()
        setSelectedIndex((i) => Math.min(i + 1, autocompleteItems.length - 1))
        return
      }
      if (e.key === 'ArrowUp') {
        e.preventDefault()
        setSelectedIndex((i) => Math.max(i - 1, 0))
        return
      }
      if (e.key === 'Enter' || e.key === 'Tab') {
        e.preventDefault()
        if (autocompleteItems[selectedIndex]) {
          selectItem(autocompleteItems[selectedIndex])
        }
        return
      }
      if (e.key === 'Escape') {
        e.preventDefault()
        setAutocompleteMode('none')
        return
      }
    }

    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault()
      handleSubmit()
    }
  }

  useEffect(() => {
    if (textareaRef.current) {
      textareaRef.current.style.height = 'auto'
      textareaRef.current.style.height = Math.min(textareaRef.current.scrollHeight, 120) + 'px'
    }
  }, [input])

  return (
    <div className="border-t border-white/10 p-2">
      {card.contextFiles.length > 0 && (
        <div className="flex flex-wrap gap-1 mb-2">
          {card.contextFiles.map((filePath) => (
            <ContextFileChip
              key={filePath}
              filePath={filePath}
              projectPath={projectPath()}
              onRemove={() => removeContextFile(card.id, filePath)}
            />
          ))}
        </div>
      )}
      <div className="relative">
        {autocompleteMode !== 'none' && (
          <AutocompleteDropdown
            items={autocompleteItems}
            selectedIndex={selectedIndex}
            onSelect={selectItem}
          />
        )}
        <div className="flex gap-2 items-end">
          <textarea
            ref={textareaRef}
            value={input}
            onChange={(e) => handleInputChange(e.target.value)}
            onKeyDown={handleKeyDown}
            placeholder="Message... (@ files, / commands)"
            rows={1}
            className="flex-1 rounded-md border border-white/10 bg-white/5 px-2.5 py-1.5 text-xs text-white placeholder-white/30 outline-none focus:border-accent/50 resize-none leading-relaxed"
          />
          <button
            onClick={() => useOrbiterStore.getState().togglePlanMode(card.id)}
            className={`rounded-md px-2 py-1.5 transition flex-shrink-0 ${
              card.planMode ? 'bg-accent/20 text-accent' : 'text-white/30 hover:text-white/60 hover:bg-white/5'
            }`}
            title={card.planMode ? 'Plan Mode (on)' : 'Plan Mode (off)'}
          >
            <svg viewBox="0 0 16 16" fill="none" className="w-3.5 h-3.5" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
              <rect x="2" y="1.5" width="12" height="13" rx="1.5" />
              <path d="M5 5h6M5 8h6M5 11h3" />
            </svg>
          </button>
          <button
            onClick={handleSubmit}
            disabled={!input.trim() && card.contextFiles.length === 0}
            className="rounded-md bg-accent px-3 py-1.5 text-xs font-medium text-white transition hover:bg-accent/80 disabled:opacity-30 flex-shrink-0"
          >
            Send
          </button>
        </div>
      </div>
    </div>
  )
}

// ─── Autocomplete Dropdown (shared for files and commands) ───

function AutocompleteDropdown({
  items,
  selectedIndex,
  onSelect
}: {
  items: AutocompleteItem[]
  selectedIndex: number
  onSelect: (item: AutocompleteItem) => void
}) {
  const listRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const selected = listRef.current?.children[selectedIndex] as HTMLElement | undefined
    selected?.scrollIntoView({ block: 'nearest' })
  }, [selectedIndex])

  return (
    <div
      ref={listRef}
      className="absolute bottom-full left-0 right-0 mb-1 max-h-[240px] overflow-y-auto rounded-lg border border-white/10 bg-surface-elevated shadow-xl py-1 z-50"
    >
      {items.map((item, i) => (
        <div
          key={item.id}
          onMouseDown={(e) => { e.preventDefault(); onSelect(item) }}
          className={`flex items-center gap-2 px-2.5 py-1.5 cursor-pointer text-xs transition ${
            i === selectedIndex ? 'bg-accent/20 text-white' : 'text-white/60 hover:bg-white/5'
          }`}
        >
          <span className="text-[10px] flex-shrink-0 w-4 text-center">{item.icon}</span>
          <span className={`${item.type === 'command' ? 'font-semibold text-accent/80' : ''} truncate`}>
            {item.label}
          </span>
          {item.description && (
            <span className="text-[10px] text-white/30 truncate ml-auto flex-shrink-0">{item.description}</span>
          )}
        </div>
      ))}
    </div>
  )
}

// ─── Context File Chip ───

function ContextFileChip({ filePath, projectPath, onRemove }: { filePath: string; projectPath: string | null; onRemove: () => void }) {
  const displayName = projectPath ? filePath.replace(projectPath + '/', '') : filePath.split('/').pop() || filePath

  return (
    <span className="inline-flex items-center gap-1 rounded-full bg-accent/15 border border-accent/20 px-2 py-0.5 text-[10px] text-accent/90 max-w-[200px]">
      <span className="truncate" title={filePath}>{displayName}</span>
      <button
        onClick={onRemove}
        className="flex-shrink-0 text-accent/50 hover:text-accent transition text-xs leading-none"
      >
        &#10005;
      </button>
    </span>
  )
}
