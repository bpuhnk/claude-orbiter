import { useState, useRef, useEffect, useCallback, type KeyboardEvent } from 'react'
import type { CardState, FileTreeEntry, PermissionMode } from '../../../shared/types'
import { useOrbiterStore } from '../../stores/orbiter-store'
import { ToolBrowser } from '../ToolBrowser/ToolBrowser'

// ─── Permission & Tools Constants ───

const PERMISSION_MODE_OPTIONS: { value: PermissionMode; label: string; short: string }[] = [
  { value: 'default', label: 'Default (asks approval)', short: 'Default' },
  { value: 'acceptEdits', label: 'Accept Edits (auto-approve writes)', short: 'Accept Edits' },
  { value: 'bypassPermissions', label: 'Bypass (no approval needed)', short: 'Bypass' },
]

const COMMON_TOOLS = [
  'Read', 'Write', 'Edit', 'Bash', 'Glob', 'Grep', 'Agent',
  'WebFetch', 'WebSearch', 'NotebookEdit'
]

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

interface PendingImage {
  id: string
  base64: string
  mediaType: 'image/png' | 'image/jpeg' | 'image/gif' | 'image/webp'
  preview: string // data URL for preview
}

// ─── Highlight backtick content in input ───

function renderHighlighted(text: string): JSX.Element[] {
  const parts: JSX.Element[] = []
  const regex = /`([^`]+)`/g
  let lastIndex = 0
  let match: RegExpExecArray | null

  while ((match = regex.exec(text)) !== null) {
    if (match.index > lastIndex) {
      parts.push(<span key={`t${lastIndex}`} className="text-theme-primary">{text.slice(lastIndex, match.index)}</span>)
    }
    // Backticks rendered as styled background — no padding/margin to keep cursor aligned
    parts.push(
      <span key={`c${match.index}`}>
        <span style={{ backgroundColor: 'rgba(255,255,255,0.06)' }} className="text-accent">{match[0]}</span>
      </span>
    )
    lastIndex = regex.lastIndex
  }

  if (lastIndex < text.length) {
    parts.push(<span key={`t${lastIndex}`} className="text-theme-primary">{text.slice(lastIndex)}</span>)
  }

  return parts
}

export function CardInput({ card }: { card: CardState }) {
  const [input, setInput] = useState('')
  const [pendingImages, setPendingImages] = useState<PendingImage[]>([])
  const [showToolbar, setShowToolbar] = useState(false)
  const [showToolBrowser, setShowToolBrowser] = useState(false)
  const [toolInput, setToolInput] = useState('')
  const [showToolPresets, setShowToolPresets] = useState(false)
  const textareaRef = useRef<HTMLTextAreaElement>(null)
  const toolInputRef = useRef<HTMLInputElement>(null)
  const removeContextFile = useOrbiterStore((s) => s.removeContextFile)
  const addUserMessage = useOrbiterStore((s) => s.addUserMessage)
  const sendCardMessage = useOrbiterStore((s) => s.sendCardMessage)
  const setCardPermissionMode = useOrbiterStore((s) => s.setCardPermissionMode)
  const setCardAllowedTools = useOrbiterStore((s) => s.setCardAllowedTools)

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

  // ─── Image paste handling ───

  const handlePaste = useCallback((e: React.ClipboardEvent) => {
    const items = e.clipboardData.items
    for (const item of items) {
      if (item.type.startsWith('image/')) {
        e.preventDefault()
        const file = item.getAsFile()
        if (!file) continue

        const reader = new FileReader()
        reader.onload = () => {
          const dataUrl = reader.result as string
          // Extract base64 data (remove "data:image/png;base64," prefix)
          const base64 = dataUrl.split(',')[1]
          const mediaType = item.type as PendingImage['mediaType']

          setPendingImages((prev) => [
            ...prev,
            {
              id: `img-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
              base64,
              mediaType,
              preview: dataUrl,
            },
          ])
        }
        reader.readAsDataURL(file)
      }
    }
  }, [])

  const removeImage = (id: string) => {
    setPendingImages((prev) => prev.filter((img) => img.id !== id))
  }

  const handleSubmit = () => {
    const trimmed = input.trim()
    if (!trimmed && card.contextFiles.length === 0 && pendingImages.length === 0) return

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

    // If there are images, encode them as a special format the engine can parse
    if (pendingImages.length > 0) {
      const imageRefs = pendingImages.map((img) =>
        `[image:${img.mediaType}:${img.base64.substring(0, 40)}...]`
      ).join(' ')
      const displayMsg = message ? `${message}\n${imageRefs}` : imageRefs
      addUserMessage(card.id, displayMsg)

      // Send with image data as JSON-encoded content blocks
      const imageBlocks = pendingImages.map((img) => ({
        type: 'image' as const,
        source: {
          type: 'base64' as const,
          media_type: img.mediaType,
          data: img.base64,
        },
      }))
      // Use a special prefix so the engine knows to parse content blocks
      const payload = JSON.stringify({ text: message, images: imageBlocks })
      sendCardMessage(card.id, `__IMAGE_MESSAGE__${payload}`)
      setPendingImages([])
    } else {
      addUserMessage(card.id, message)
      sendCardMessage(card.id, message)
    }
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

  const addTool = (tool: string) => {
    const trimmed = tool.trim()
    if (trimmed && !card.allowedTools.includes(trimmed)) {
      setCardAllowedTools(card.id, [...card.allowedTools, trimmed])
    }
    setToolInput('')
  }

  const removeTool = (tool: string) => {
    setCardAllowedTools(card.id, card.allowedTools.filter((t) => t !== tool))
  }

  const handleToolInputKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Enter' || e.key === 'Tab' || e.key === ',') {
      e.preventDefault()
      if (toolInput.trim()) addTool(toolInput)
    }
    if (e.key === 'Backspace' && !toolInput && card.allowedTools.length > 0) {
      removeTool(card.allowedTools[card.allowedTools.length - 1])
    }
    if (e.key === 'Escape') {
      setShowToolPresets(false)
    }
  }

  const permLabel = PERMISSION_MODE_OPTIONS.find((o) => o.value === card.permissionMode)?.short || 'Default'
  const hasToolsOrNonDefault = card.permissionMode !== 'default' || card.allowedTools.length > 0

  return (
    <div className="border-t border-border p-[0.5em]">
      {card.contextFiles.length > 0 && (
        <div className="flex flex-wrap gap-[0.25em] mb-[0.5em]">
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

      {/* Permissions & Tools Toolbar */}
      {showToolbar && (
        <div className="mb-[0.5em] rounded-md border border-border bg-border-subtle p-[0.5em] space-y-[0.5em]">
          {/* Permission Mode */}
          <div className="flex items-center gap-[0.5em]">
            <span className="text-[0.625em] text-theme-muted w-[4em] flex-shrink-0">Permissions</span>
            <div className="flex gap-[0.25em]">
              {PERMISSION_MODE_OPTIONS.map((opt) => (
                <button
                  key={opt.value}
                  onClick={() => setCardPermissionMode(card.id, opt.value)}
                  className={`rounded px-[0.5em] py-[0.125em] text-[0.625em] transition ${
                    card.permissionMode === opt.value
                      ? 'bg-accent-subtle text-accent border border-accent'
                      : 'text-theme-muted hover:text-theme-tertiary hover:bg-border-subtle border border-transparent'
                  }`}
                  title={opt.label}
                >
                  {opt.short}
                </button>
              ))}
            </div>
          </div>

          {/* Allowed Tools */}
          <div className="flex items-start gap-[0.5em]">
            <span className="text-[0.625em] text-theme-muted w-[4em] flex-shrink-0 mt-[0.25em]">Tools</span>
            <div className="flex-1 min-w-0">
              <div className="flex flex-wrap gap-[0.25em] items-center">
                {card.allowedTools.map((tool) => (
                  <span
                    key={tool}
                    className="inline-flex items-center gap-[0.125em] rounded bg-accent-success/15 border border-accent-success/20 px-[0.375em] py-[0.125em] text-[0.625em] text-accent-success"
                  >
                    {tool}
                    <button
                      onClick={() => removeTool(tool)}
                      className="text-accent-success/50 hover:text-accent-success transition text-[0.5625em] leading-none ml-[0.125em]"
                      aria-label={`Remove ${tool} tool`}
                    >
                      &#10005;
                    </button>
                  </span>
                ))}
                <div className="relative">
                  <input
                    ref={toolInputRef}
                    type="text"
                    value={toolInput}
                    onChange={(e) => setToolInput(e.target.value)}
                    onKeyDown={handleToolInputKeyDown}
                    onFocus={() => setShowToolPresets(true)}
                    onBlur={() => setTimeout(() => setShowToolPresets(false), 150)}
                    placeholder={card.allowedTools.length === 0 ? 'Add tools (e.g. Write, Edit, Bash)...' : 'Add...'}
                    className="bg-transparent border-none outline-none text-[0.625em] text-theme-secondary placeholder-theme-muted w-[8.75em] py-[0.125em]"
                  />
                  {showToolPresets && (
                    <div className="absolute bottom-full left-0 mb-[0.25em] rounded-md border border-border bg-surface-elevated shadow-lg py-[0.25em] z-50 max-h-[10em] overflow-y-auto w-[8.75em]">
                      {COMMON_TOOLS.filter(
                        (t) => !card.allowedTools.includes(t) && t.toLowerCase().includes(toolInput.toLowerCase())
                      ).map((tool) => (
                        <button
                          key={tool}
                          onMouseDown={(e) => { e.preventDefault(); addTool(tool) }}
                          className="block w-full text-left px-[0.5em] py-[0.25em] text-[0.625em] text-theme-tertiary hover:bg-border-subtle hover:text-theme-secondary transition"
                        >
                          {tool}
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              </div>
              {card.allowedTools.length === 0 && (
                <p className="text-[0.5625em] text-theme-faint mt-[0.125em]">Pre-approve specific tools. Leave empty to use permission mode defaults.</p>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Image previews */}
      {pendingImages.length > 0 && (
        <div className="flex flex-wrap gap-[0.5em] mb-[0.5em]">
          {pendingImages.map((img) => (
            <div key={img.id} className="relative group/img">
              <img
                src={img.preview}
                alt="Pasted image"
                className="h-16 rounded border border-border object-cover"
              />
              <button
                onClick={() => removeImage(img.id)}
                className="absolute -top-1 -right-1 w-4 h-4 rounded-full bg-surface-card border border-border text-[0.5625em] text-theme-muted hover:text-status-error flex items-center justify-center opacity-0 group-hover/img:opacity-100 transition"
              >
                x
              </button>
            </div>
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
        <div className="flex flex-wrap gap-[0.375em] items-end">
          <div className="flex-1 relative">
            {/* Highlight overlay — only active when backticks present */}
            {input.includes('`') && (
              <div
                aria-hidden
                className="absolute pointer-events-none overflow-hidden whitespace-pre-wrap break-words"
                style={{
                  top: 0,
                  left: 0,
                  right: 0,
                  bottom: 0,
                  padding: '0.375em 0.625em', // match textarea px-2.5 py-1.5
                  border: '1px solid transparent', // match textarea border space
                  fontSize: '0.75em', // text-xs
                  lineHeight: '1.625', // leading-relaxed
                  fontFamily: 'inherit',
                  wordBreak: 'break-word',
                  overflowY: 'hidden',
                }}
              >
                {renderHighlighted(input)}
              </div>
            )}
            <textarea
              ref={textareaRef}
              value={input}
              onChange={(e) => handleInputChange(e.target.value)}
              onKeyDown={handleKeyDown}
              onPaste={handlePaste}
              placeholder={pendingImages.length > 0 ? 'Add a message about the image(s)...' : 'Message... (@ files, / commands, paste images)'}
              rows={1}
              className="relative w-full rounded-md border border-border bg-border-subtle px-[0.625em] py-[0.375em] text-[0.75em] placeholder-theme-muted outline-none focus:border-accent resize-none leading-relaxed"
              style={{
                caretColor: 'var(--text-primary)',
                color: input.includes('`') ? 'transparent' : 'var(--text-primary)',
              }}
            />
          </div>
          {/* Tool Browser */}
          <button
            onClick={() => setShowToolBrowser(true)}
            className="rounded-md px-[0.5em] py-[0.375em] transition flex-shrink-0 text-theme-muted hover:text-theme-tertiary hover:bg-border-subtle"
            title="Browse Tools"
            aria-label="Browse Tools"
          >
            <svg viewBox="0 0 16 16" fill="none" className="w-[0.875em] h-[0.875em]" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
              <rect x="1" y="3" width="14" height="10" rx="1.5" />
              <path d="M1 6h14M4 9h3M4 11h5" />
            </svg>
          </button>
          {/* Permissions/Tools toggle */}
          <button
            onClick={() => setShowToolbar(!showToolbar)}
            className={`rounded-md px-[0.5em] py-[0.375em] transition flex-shrink-0 ${
              showToolbar || hasToolsOrNonDefault
                ? 'bg-accent-success/20 text-accent-success'
                : 'text-theme-muted hover:text-theme-tertiary hover:bg-border-subtle'
            }`}
            title={`Permissions: ${permLabel}${card.allowedTools.length > 0 ? ` | Tools: ${card.allowedTools.join(', ')}` : ''}`}
            aria-label={`Permissions: ${permLabel}${card.allowedTools.length > 0 ? ` | Tools: ${card.allowedTools.join(', ')}` : ''}`}
          >
            <svg viewBox="0 0 16 16" fill="none" className="w-[0.875em] h-[0.875em]" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
              <path d="M8 1v2M8 13v2M1 8h2M13 8h2" />
              <circle cx="8" cy="8" r="3" />
            </svg>
          </button>
          <button
            onClick={() => useOrbiterStore.getState().togglePlanMode(card.id)}
            className={`rounded-md px-[0.5em] py-[0.375em] transition flex-shrink-0 ${
              card.planMode ? 'bg-accent-subtle text-accent' : 'text-theme-muted hover:text-theme-tertiary hover:bg-border-subtle'
            }`}
            title={card.planMode ? 'Plan Mode (on)' : 'Plan Mode (off)'}
            aria-label={card.planMode ? 'Plan Mode (on)' : 'Plan Mode (off)'}
          >
            <svg viewBox="0 0 16 16" fill="none" className="w-[0.875em] h-[0.875em]" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
              <rect x="2" y="1.5" width="12" height="13" rx="1.5" />
              <path d="M5 5h6M5 8h6M5 11h3" />
            </svg>
          </button>
          <button
            onClick={handleSubmit}
            disabled={!input.trim() && card.contextFiles.length === 0 && pendingImages.length === 0}
            className="rounded-md bg-accent px-[0.75em] py-[0.375em] text-[0.75em] font-medium text-white transition hover:bg-accent/80 disabled:opacity-30 flex-shrink-0"
          >
            Send
          </button>
        </div>
      </div>
      {/* Tool Browser Modal */}
      {showToolBrowser && (
        <ToolBrowser
          cardId={card.id}
          allowedTools={card.allowedTools}
          isBypass={card.permissionMode === 'bypassPermissions'}
          onToggleTool={(name, checked) => {
            if (checked) {
              setCardAllowedTools(card.id, [...card.allowedTools, name])
            } else {
              setCardAllowedTools(card.id, card.allowedTools.filter((t) => t !== name))
            }
          }}
          onClose={() => setShowToolBrowser(false)}
        />
      )}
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
      className="absolute bottom-full left-0 right-0 mb-[0.25em] max-h-[15em] overflow-y-auto rounded-lg border border-border bg-surface-elevated shadow-xl py-[0.25em] z-50"
    >
      {items.map((item, i) => (
        <div
          key={item.id}
          onMouseDown={(e) => { e.preventDefault(); onSelect(item) }}
          className={`flex items-center gap-[0.5em] px-[0.625em] py-[0.375em] cursor-pointer text-[0.75em] transition ${
            i === selectedIndex ? 'bg-accent-subtle text-theme-primary' : 'text-theme-tertiary hover:bg-border-subtle'
          }`}
        >
          <span className="text-[0.625em] flex-shrink-0 w-[1em] text-center">{item.icon}</span>
          <span className={`${item.type === 'command' ? 'font-semibold text-accent' : ''} truncate`}>
            {item.label}
          </span>
          {item.description && (
            <span className="text-[0.625em] text-theme-muted truncate ml-auto flex-shrink-0">{item.description}</span>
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
    <span className="inline-flex items-center gap-[0.25em] rounded-full bg-accent-subtle border border-accent px-[0.5em] py-[0.125em] text-[0.625em] text-accent max-w-[12.5em]">
      <span className="truncate" title={filePath}>{displayName}</span>
      <button
        onClick={onRemove}
        className="flex-shrink-0 text-accent-muted hover:text-accent transition text-[0.75em] leading-none"
        aria-label={`Remove ${displayName}`}
      >
        &#10005;
      </button>
    </span>
  )
}
