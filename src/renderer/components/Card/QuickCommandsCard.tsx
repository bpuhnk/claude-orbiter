import { useState, useEffect, useRef, useCallback, useMemo } from 'react'
import { type NodeProps } from '@xyflow/react'
import { useOrbiterStore, suppressAutoBrowser } from '../../stores/orbiter-store'
import { useResizable } from '../../hooks/useResizable'
import { CardHandles } from './CardHandles'
import { ResizeGrip } from './ResizeGrip'
import { FontScaleControl, useNodeScale } from './FontScaleControl'
import { useGroupContext } from './GroupContext'

// ─── File-based persistence in <project>/.orbiter/commands/ ───

interface QuickCommand {
  name: string    // filename (without .sh)
  command: string // file contents (without header comments)
  url?: string    // parsed from "# url: ..." header
}

/** Parse command file — extract "# url: ..." header and the actual command */
function parseCommandFile(raw: string): { command: string; url?: string } {
  const lines = raw.split('\n')
  let url: string | undefined
  const commandLines: string[] = []

  for (const line of lines) {
    const urlMatch = line.match(/^#\s*url:\s*(.+)/i)
    if (urlMatch) {
      url = urlMatch[1].trim()
    } else {
      commandLines.push(line)
    }
  }

  return { command: commandLines.join('\n').trim(), url }
}

/** Regex to detect localhost URLs in terminal output — strips ANSI codes first */
const ANSI_REGEX = /\x1b\[[0-9;]*[a-zA-Z]|\x1b\].*?\x07/g
const URL_PATTERN = /https?:\/\/(?:localhost|127\.0\.0\.1|0\.0\.0\.0):\d{2,5}/

/** Probe a URL until it responds (or give up after maxAttempts) */
async function waitForServer(url: string, maxAttempts = 10, intervalMs = 1000): Promise<boolean> {
  // Normalize 127.0.0.1/0.0.0.0 to localhost for the browser
  const normalizedUrl = url.replace(/127\.0\.0\.1|0\.0\.0\.0/, 'localhost')
  for (let i = 0; i < maxAttempts; i++) {
    try {
      const response = await fetch(normalizedUrl, { method: 'HEAD', signal: AbortSignal.timeout(2000) })
      if (response.ok || response.status < 500) return true
    } catch { /* not ready yet */ }
    await new Promise((r) => setTimeout(r, intervalMs))
  }
  return false
}

/** Normalize 127.0.0.1 / 0.0.0.0 to localhost for browser display */
function normalizeLocalhostUrl(url: string): string {
  return url.replace(/127\.0\.0\.1|0\.0\.0\.0/, 'localhost')
}

function commandsDir(projectPath: string): string {
  return `${projectPath}/.orbiter/commands`
}

async function loadProjectCommands(projectPath: string): Promise<QuickCommand[]> {
  const dir = commandsDir(projectPath)
  const result = await window.api.listDirectory(dir, 1)
  if (!result || result.length === 0) return []

  const commands: QuickCommand[] = []
  for (const entry of result) {
    if (entry.isDirectory) continue
    const read = await window.api.readFile(entry.path)
    if (read.success && read.content != null) {
      const name = entry.name.replace(/\.sh$/, '')
      const { command, url } = parseCommandFile(read.content.trim())
      commands.push({ name, command, url })
    }
  }
  return commands.sort((a, b) => a.name.localeCompare(b.name))
}

async function saveCommand(projectPath: string, name: string, command: string): Promise<boolean> {
  const safeName = name.replace(/[^a-zA-Z0-9_.-]/g, '_')
  const filePath = `${commandsDir(projectPath)}/${safeName}.sh`
  const result = await window.api.writeFile(filePath, command + '\n')
  return result.success
}

async function deleteCommand(projectPath: string, name: string): Promise<boolean> {
  const safeName = name.replace(/[^a-zA-Z0-9_.-]/g, '_')
  const filePath = `${commandsDir(projectPath)}/${safeName}.sh`
  const result = await window.api.deleteEntry(filePath, false)
  return result.success
}

async function renameCommand(projectPath: string, oldName: string, newName: string, command: string): Promise<boolean> {
  const ok = await saveCommand(projectPath, newName, command)
  if (!ok) return false
  await deleteCommand(projectPath, oldName)
  return true
}

// ─── Icons ───

function CopyIcon({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 16 16" fill="none" className={className} stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
      <rect x="5.5" y="5.5" width="7" height="7" rx="1" />
      <path d="M3.5 10.5V3.5a1 1 0 0 1 1-1H11" />
    </svg>
  )
}

function PlayIcon({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 16 16" fill="currentColor" className={className}>
      <path d="M5 3.5v9l7-4.5-7-4.5z" />
    </svg>
  )
}

function GlobeIcon({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 16 16" fill="none" className={className} stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" strokeLinejoin="round">
      <circle cx="8" cy="8" r="6.5" />
      <path d="M1.5 8h13M8 1.5c-2 2.5-2 9.5 0 13M8 1.5c2 2.5 2 9.5 0 13" />
    </svg>
  )
}

function TrashIcon({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 16 16" fill="none" className={className} stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
      <path d="M3 5h10M5.5 5V3.5a1 1 0 0 1 1-1h3a1 1 0 0 1 1 1V5M6.5 7.5v3M9.5 7.5v3" />
      <path d="M4.5 5l.5 7.5a1 1 0 0 0 1 1h4a1 1 0 0 0 1-1L11.5 5" />
    </svg>
  )
}

function ChevronIcon({ collapsed, className }: { collapsed: boolean; className?: string }) {
  return (
    <svg viewBox="0 0 16 16" fill="none" className={className} stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      {collapsed
        ? <path d="M6 4l4 4-4 4" />
        : <path d="M4 6l4 4 4-4" />
      }
    </svg>
  )
}

// ─── QuickCommandsCard ───

export function QuickCommandsCard({ id }: NodeProps) {
  const qcState = useOrbiterStore((s) => s.quickCommands[id])
  const project = useOrbiterStore((s) => qcState ? s.projects[qcState.parentProjectId || ''] : undefined)
  const onResizeEnd = useCallback((s: { width: number; height: number }) => useOrbiterStore.getState().updateNodeSize(id, s), [id])
  const { size, onResizeStart } = useResizable({ defaultWidth: 300, defaultHeight: 320, minWidth: 220, minHeight: 100, initialSize: qcState?.size, onResizeEnd })
  const [commands, setCommands] = useState<QuickCommand[]>([])
  const [loading, setLoading] = useState(true)
  const [collapsed, setCollapsed] = useState(false)
  const [editingLabel, setEditingLabel] = useState(false)
  const [labelValue, setLabelValue] = useState('')
  const labelInputRef = useRef<HTMLInputElement>(null)
  const [termPickerCmd, setTermPickerCmd] = useState<string | null>(null)
  const [termPickerPos, setTermPickerPos] = useState<{ x: number; y: number }>({ x: 0, y: 0 })
  const termPickerRef = useRef<HTMLDivElement>(null)
  const [nameInput, setNameInput] = useState('')
  const [cmdInput, setCmdInput] = useState('')
  const [addFormOpen, setAddFormOpen] = useState(false)
  const [copiedId, setCopiedId] = useState<string | null>(null)
  const [renamingName, setRenamingName] = useState<string | null>(null)
  const [renameValue, setRenameValue] = useState('')
  const [editingCmdName, setEditingCmdName] = useState<string | null>(null)
  const [editCmdValue, setEditCmdValue] = useState('')
  const renameInputRef = useRef<HTMLInputElement>(null)
  const editCmdRef = useRef<HTMLTextAreaElement>(null)
  const nameInputRef = useRef<HTMLInputElement>(null)
  const groupCtx = useGroupContext()
  const inGroup = !!groupCtx

  const projectPath = project?.path

  const reload = useCallback(() => {
    if (!projectPath) return
    loadProjectCommands(projectPath).then(setCommands)
  }, [projectPath])

  useEffect(() => {
    if (editingLabel) { labelInputRef.current?.focus(); labelInputRef.current?.select() }
  }, [editingLabel])

  // Close terminal picker on outside click
  useEffect(() => {
    if (!termPickerCmd) return
    const handler = (e: MouseEvent) => {
      if (termPickerRef.current && !termPickerRef.current.contains(e.target as Node)) {
        setTermPickerCmd(null)
      }
    }
    document.addEventListener('mousedown', handler)
    return () => document.removeEventListener('mousedown', handler)
  }, [termPickerCmd])

  const commitLabelRename = () => {
    const trimmed = labelValue.trim()
    setEditingLabel(false)
    if (trimmed && trimmed !== (qcState?.label || 'Commands')) {
      useOrbiterStore.getState().renameNode(id, trimmed)
    }
  }

  // Load commands + watch for external changes (e.g. "+ Cmd" button in CardBody)
  useEffect(() => {
    if (!projectPath) {
      setLoading(false)
      return
    }
    setLoading(true)
    loadProjectCommands(projectPath).then((cmds) => {
      setCommands(cmds)
      setLoading(false)
    })

    // Listen for commands saved externally (e.g. "+ Cmd" button in CardBody)
    const handler = (e: Event) => {
      const detail = (e as CustomEvent).detail
      if (detail?.projectPath === projectPath) reload()
    }
    window.addEventListener('orbiter:quick-command-saved', handler)
    return () => window.removeEventListener('orbiter:quick-command-saved', handler)
  }, [projectPath, reload])

  const scale = useNodeScale(id)

  // These hooks must be before the early return to maintain hook order
  const projectTerminals = useMemo(() => {
    const state = useOrbiterStore.getState()
    const projId = qcState?.parentProjectId
    if (!projId) return []
    return Object.values(state.terminals).filter(
      (t) => t.parentProjectId === projId && t.status === 'running' && t.shell !== 'claude'
    )
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [qcState?.parentProjectId])

  const cardRootRef = useRef<HTMLDivElement>(null)

  if (!qcState) return null

  const addCommand = async () => {
    const command = cmdInput.trim()
    if (!command || !projectPath) return

    // Use provided name or derive from command
    const rawName = nameInput.trim() || command.split(/\s+/)[0].replace(/[^a-zA-Z0-9_.-]/g, '_') || `cmd_${Date.now()}`

    // Check for duplicate name
    let finalName = rawName
    const existingNames = new Set(commands.map((c) => c.name))
    if (existingNames.has(finalName)) {
      let i = 2
      while (existingNames.has(`${rawName}_${i}`)) i++
      finalName = `${rawName}_${i}`
    }

    const ok = await saveCommand(projectPath, finalName, command)
    if (ok) {
      setCommands((prev) => [...prev, { name: finalName, command }].sort((a, b) => a.name.localeCompare(b.name)))
      setNameInput('')
      setCmdInput('')
      setAddFormOpen(false)
    }
  }

  const startEditCmd = (cmd: QuickCommand) => {
    setEditingCmdName(cmd.name)
    setEditCmdValue(cmd.command)
    setTimeout(() => editCmdRef.current?.focus(), 0)
  }

  const commitEditCmd = async (cmd: QuickCommand) => {
    const newCmd = editCmdValue.trim()
    setEditingCmdName(null)
    if (!newCmd || newCmd === cmd.command || !projectPath) return
    const ok = await saveCommand(projectPath, cmd.name, newCmd)
    if (ok) {
      setCommands((prev) =>
        prev.map((c) => c.name === cmd.name ? { ...c, command: newCmd } : c)
      )
    }
  }

  const removeCommand = async (cmd: QuickCommand) => {
    if (!projectPath) return
    const ok = await deleteCommand(projectPath, cmd.name)
    if (ok) {
      setCommands((prev) => prev.filter((c) => c.name !== cmd.name))
    }
  }

  const copyCommand = (cmd: QuickCommand) => {
    navigator.clipboard.writeText(cmd.command)
    setCopiedId(cmd.name)
    setTimeout(() => setCopiedId((prev) => prev === cmd.name ? null : prev), 1500)
  }

  const runInTerminal = (cmd: QuickCommand, ptyId: string) => {
    setTermPickerCmd(null)
    window.api.writeTerminal(ptyId, cmd.command + '\n')
  }

  const runInNewTerminal = (cmd: QuickCommand, withBrowser = false) => {
    setTermPickerCmd(null)
    const state = useOrbiterStore.getState()
    const projId = qcState.parentProjectId
    const proj = projId ? state.projects[projId] : null
    if (!proj) return

    const shouldWatchForUrl = withBrowser

    state.openTerminal(proj.path, proj.id).then(() => {
      // Wait a tick for the terminal to fully register in the store
      setTimeout(() => {
        const terminals = useOrbiterStore.getState().terminals
        const newest = Object.values(terminals).sort((a, b) => b.createdAt - a.createdAt)[0]
        if (!newest?.ptyId) return

        const ptyId = newest.ptyId
        let browserOpened = false
        let commandSent = false
        let outputBuffer = '' // accumulate output to handle split chunks

        // Suppress the global auto-browser detection for terminal-only runs
        if (!shouldWatchForUrl) {
          suppressAutoBrowser(ptyId)
        }

        if (shouldWatchForUrl) {
          // Listen for terminal output to detect URL
          const cleanup = window.api.onTerminalData((dataId, data) => {
            if (dataId !== ptyId || browserOpened || !commandSent) return

            // Strip ANSI codes and accumulate
            const clean = data.replace(ANSI_REGEX, '')
            outputBuffer += clean

            console.log('[QuickCmd] Terminal output:', JSON.stringify(clean.substring(0, 200)))

            // Check accumulated buffer for URL
            const urlMatch = outputBuffer.match(URL_PATTERN)
            if (urlMatch) {
              browserOpened = true
              cleanup()
              const finalUrl = normalizeLocalhostUrl(cmd.url || urlMatch[0])
              console.log('[QuickCmd] URL detected, probing server:', finalUrl)
              // Probe until server responds, then open browser
              waitForServer(finalUrl).then(() => {
                console.log('[QuickCmd] Server ready, opening browser:', finalUrl)
                useOrbiterStore.getState().openBrowser(finalUrl, proj.id, newest.id)
              })
              return
            }

            // If we have a header URL, look for common "ready" signals
            if (cmd.url) {
              const readySignals = /ready|started|listening|compiled|built|running|available/i
              if (readySignals.test(outputBuffer)) {
                browserOpened = true
                cleanup()
                const finalUrl = normalizeLocalhostUrl(cmd.url)
                console.log('[QuickCmd] Ready signal detected, probing server:', finalUrl)
                waitForServer(finalUrl).then(() => {
                  useOrbiterStore.getState().openBrowser(finalUrl, proj.id, newest.id)
                })
              }
            }
          })

          // Fallback: if header URL exists and nothing detected in 5s, probe and open
          if (cmd.url) {
            setTimeout(() => {
              if (!browserOpened) {
                browserOpened = true
                cleanup()
                const finalUrl = normalizeLocalhostUrl(cmd.url!)
                waitForServer(finalUrl).then(() => {
                  useOrbiterStore.getState().openBrowser(finalUrl, proj.id, newest.id)
                })
              }
            }, 5000)
          }

          // Give up watching after 30s
          setTimeout(() => {
            if (!browserOpened) cleanup()
          }, 30_000)
        }

        // Write the command
        setTimeout(() => {
          commandSent = true
          window.api.writeTerminal(ptyId, cmd.command + '\n')
        }, 300)
      }, 100) // small delay for terminal store registration
    })
  }

  const handlePlayClick = (cmd: QuickCommand, e: React.MouseEvent) => {
    // Play = terminal only. If existing terminals, show picker; otherwise new terminal.
    const state = useOrbiterStore.getState()
    const projId = qcState.parentProjectId
    if (!projId) return
    const existing = Object.values(state.terminals).filter(
      (t) => t.parentProjectId === projId && t.status === 'running' && t.shell !== 'claude'
    )
    if (existing.length === 0) {
      runInNewTerminal(cmd, false)
    } else {
      const btnRect = (e.currentTarget as HTMLElement).getBoundingClientRect()
      const cardRect = cardRootRef.current?.getBoundingClientRect()
      if (cardRect) {
        setTermPickerPos({
          x: btnRect.right - cardRect.left,
          y: btnRect.bottom - cardRect.top + 4,
        })
      }
      setTermPickerCmd(termPickerCmd === cmd.name ? null : cmd.name)
    }
  }

  const handleGlobeClick = (cmd: QuickCommand) => {
    // Globe = terminal + browser. Always new terminal.
    runInNewTerminal(cmd, true)
  }

  const startRename = (cmd: QuickCommand) => {
    setRenamingName(cmd.name)
    setRenameValue(cmd.name)
    setTimeout(() => renameInputRef.current?.select(), 0)
  }

  const commitRename = async (cmd: QuickCommand) => {
    const newName = renameValue.trim()
    setRenamingName(null)
    if (!newName || newName === cmd.name || !projectPath) return
    const ok = await renameCommand(projectPath, cmd.name, newName, cmd.command)
    if (ok) {
      setCommands((prev) =>
        prev.map((c) => c.name === cmd.name ? { ...c, name: newName.replace(/[^a-zA-Z0-9_.-]/g, '_') } : c)
          .sort((a, b) => a.name.localeCompare(b.name))
      )
    }
  }

  const handleCmdKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault()
      addCommand()
    }
  }

  const projectName = project?.name || 'No project'

  return (
    <div
      ref={cardRootRef}
      role="region"
      aria-label="Quick Commands"
      className={inGroup ? 'flex flex-col h-full' : 'relative rounded-xl border border-border bg-surface-card shadow-2xl shadow-black/30 flex flex-col'}
      style={inGroup ? { fontSize: `${16 * scale}px` } : { width: size.width, height: collapsed ? 'auto' : size.height, fontSize: `${16 * scale}px` }}
    >
      {!inGroup && <CardHandles />}

      {/* Header — hidden when inside a group */}
      {!inGroup && (
      <div className="drag-handle__quickcmds flex items-center justify-between border-b border-border px-[0.75em] py-[0.5em] cursor-grab active:cursor-grabbing">
        <div className="flex items-center gap-[0.5em] min-w-0">
          <span className="text-[0.875em] font-mono text-accent flex-shrink-0">&gt;_</span>
          {editingLabel ? (
            <input
              ref={labelInputRef}
              type="text"
              value={labelValue}
              onChange={(e) => setLabelValue(e.target.value)}
              onBlur={commitLabelRename}
              onKeyDown={(e) => {
                if (e.key === 'Enter') { e.preventDefault(); commitLabelRename() }
                if (e.key === 'Escape') { e.preventDefault(); setEditingLabel(false) }
              }}
              className="nodrag bg-border border border-accent rounded px-[0.25em] py-0 text-[0.75em] font-semibold text-theme-primary outline-none max-w-[7.5em]"
            />
          ) : (
            <span
              className="text-[0.75em] font-semibold text-theme-primary flex-shrink-0"
              onDoubleClick={() => { setLabelValue(qcState.label || 'Commands'); setEditingLabel(true) }}
              title="Double-click to rename"
            >
              {qcState.label || 'Commands'}
            </span>
          )}
          <span className="text-[0.625em] text-theme-muted truncate min-w-0">{projectName}</span>
          <span className="text-[0.625em] text-theme-faint flex-shrink-0">{commands.length}</span>
        </div>
        <div className="flex items-center gap-[0.25em] nodrag flex-shrink-0">
          <FontScaleControl nodeId={id} />
          <button
            onClick={() => useOrbiterStore.getState().zoomToNode(id)}
            className="rounded p-[0.25em] text-theme-muted hover:text-theme-tertiary hover:bg-border transition"
            title="Zoom to fit"
            aria-label="Zoom to fit"
          >
            <svg viewBox="0 0 16 16" fill="none" className="w-[0.875em] h-[0.875em]" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
              <circle cx="8" cy="8" r="6" />
              <circle cx="8" cy="8" r="2.5" />
              <path d="M8 2v1.5M8 12.5V14M2 8h1.5M12.5 8H14" />
            </svg>
          </button>
          <button
            onClick={() => setCollapsed(!collapsed)}
            className="rounded p-[0.25em] text-theme-muted hover:text-theme-tertiary hover:bg-border transition"
            title={collapsed ? 'Expand' : 'Collapse'}
            aria-label={collapsed ? 'Expand' : 'Collapse'}
          >
            <ChevronIcon collapsed={collapsed} className="w-[0.875em] h-[0.875em]" />
          </button>
          <button
            onClick={() => useOrbiterStore.getState().dismissQuickCommands(id)}
            className="rounded px-[0.375em] py-[0.125em] text-[0.625em] text-theme-muted hover:text-theme-tertiary hover:bg-border transition"
            aria-label="Close"
          >
            &#10005;
          </button>
        </div>
      </div>
      )}

      {/* Body */}
      {!collapsed && (
        <div className="nodrag nowheel flex flex-col flex-1 min-h-0 overflow-hidden">
          {/* Add command toggle */}
          <div className="border-b border-border-subtle">
            {addFormOpen ? (
              <div className="px-[0.5em] py-[0.5em] space-y-[0.375em]">
                <input
                  ref={nameInputRef}
                  type="text"
                  value={nameInput}
                  onChange={(e) => setNameInput(e.target.value)}
                  placeholder="Name (optional)"
                  className="w-full bg-border-subtle border border-border rounded-md px-[0.5em] py-[0.25em] text-[0.75em] text-theme-secondary placeholder:text-theme-faint outline-none focus:border-accent transition"
                />
                <textarea
                  value={cmdInput}
                  onChange={(e) => setCmdInput(e.target.value)}
                  onKeyDown={handleCmdKeyDown}
                  placeholder="Command... (Shift+Enter for newline)"
                  rows={2}
                  className="w-full bg-border-subtle border border-border rounded-md px-[0.5em] py-[0.25em] text-[0.75em] text-theme-secondary placeholder:text-theme-faint outline-none focus:border-accent font-mono transition resize-none"
                />
                <div className="flex items-center gap-[0.375em] justify-end">
                  <button
                    onClick={() => { setAddFormOpen(false); setNameInput(''); setCmdInput('') }}
                    className="px-[0.5em] py-[0.125em] rounded-md text-[0.625em] text-theme-muted hover:text-theme-tertiary hover:bg-border-subtle transition"
                  >
                    Cancel
                  </button>
                  <button
                    onClick={addCommand}
                    disabled={!cmdInput.trim() || !projectPath}
                    className="px-[0.5em] py-[0.125em] rounded-md text-[0.625em] font-medium bg-accent-subtle text-accent hover:bg-accent/30 disabled:opacity-30 disabled:cursor-default transition"
                  >
                    Save
                  </button>
                </div>
              </div>
            ) : (
              <button
                onClick={() => { setAddFormOpen(true); setTimeout(() => nameInputRef.current?.focus(), 0) }}
                className="w-full px-[0.75em] py-[0.375em] text-[0.6875em] text-theme-muted hover:text-theme-tertiary hover:bg-border-subtle transition text-left flex items-center gap-[0.375em]"
              >
                <span className="text-accent-muted">+</span> Add command
              </button>
            )}
          </div>

          {/* Command list */}
          <div className="flex-1 overflow-y-auto px-[0.25em] py-[0.25em]">
            {loading && (
              <div className="text-center text-[0.6875em] text-theme-faint py-[1.5em]">Loading...</div>
            )}
            {!loading && commands.length === 0 && (
              <div className="text-center text-[0.6875em] text-theme-faint py-[1.5em]">
                No commands yet
              </div>
            )}
            {!loading && commands.map((cmd) => (
              <div
                key={cmd.name}
                className="group flex items-start gap-[0.25em] px-[0.5em] py-[0.375em] rounded-md hover:bg-border-subtle transition"
              >
                <div className="flex-1 min-w-0">
                  {renamingName === cmd.name ? (
                    <input
                      ref={renameInputRef}
                      type="text"
                      value={renameValue}
                      onChange={(e) => setRenameValue(e.target.value)}
                      onBlur={() => commitRename(cmd)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') { e.preventDefault(); commitRename(cmd) }
                        if (e.key === 'Escape') { e.preventDefault(); setRenamingName(null) }
                      }}
                      className="w-full bg-border border border-accent rounded px-[0.25em] py-0 text-[0.625em] text-theme-secondary font-mono outline-none"
                    />
                  ) : (
                    <div
                      className="text-[0.625em] text-theme-muted font-mono cursor-pointer hover:text-theme-tertiary transition"
                      title="Click to rename"
                      onClick={() => startRename(cmd)}
                    >
                      {cmd.name}
                    </div>
                  )}
                  {editingCmdName === cmd.name ? (
                    <textarea
                      ref={editCmdRef}
                      value={editCmdValue}
                      onChange={(e) => setEditCmdValue(e.target.value)}
                      onBlur={() => commitEditCmd(cmd)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); commitEditCmd(cmd) }
                        if (e.key === 'Escape') { e.preventDefault(); setEditingCmdName(null) }
                      }}
                      rows={Math.min(editCmdValue.split('\n').length, 5)}
                      className="w-full bg-border border border-accent rounded px-[0.25em] py-[0.125em] text-[0.6875em] text-theme-secondary font-mono outline-none resize-none"
                    />
                  ) : (
                    <div
                      className="text-[0.6875em] text-theme-tertiary font-mono truncate cursor-pointer hover:text-theme-secondary transition"
                      title="Click to edit command"
                      onClick={() => startEditCmd(cmd)}
                    >
                      {cmd.command}
                    </div>
                  )}
                </div>
                <div className="flex items-center gap-[0.125em] flex-shrink-0 opacity-0 group-hover:opacity-100 transition-opacity mt-[0.125em]">
                  <button
                    onClick={() => copyCommand(cmd)}
                    title="Copy"
                    aria-label="Copy command"
                    className="p-[0.25em] rounded text-theme-muted hover:text-theme-secondary hover:bg-border transition"
                  >
                    {copiedId === cmd.name
                      ? <span className="text-[0.625em] text-status-running">&#10003;</span>
                      : <CopyIcon className="w-[0.75em] h-[0.75em]" />
                    }
                  </button>
                  <button
                    onClick={(e) => handlePlayClick(cmd, e)}
                    title="Run in terminal"
                    aria-label="Run command in terminal"
                    className="p-[0.25em] rounded text-accent-muted hover:text-accent hover:bg-accent/10 transition"
                  >
                    <PlayIcon className="w-[0.75em] h-[0.75em]" />
                  </button>
                  <button
                    onClick={() => handleGlobeClick(cmd)}
                    title="Run in terminal + open browser"
                    aria-label="Run command with browser"
                    className="p-[0.25em] rounded text-accent-info/60 hover:text-accent-info hover:bg-accent-info/10 transition"
                  >
                    <GlobeIcon className="w-[0.75em] h-[0.75em]" />
                  </button>
                  <button
                    onClick={() => removeCommand(cmd)}
                    title="Delete"
                    aria-label="Delete"
                    className="p-[0.25em] rounded text-theme-faint hover:text-status-error hover:bg-status-error/10 transition"
                  >
                    <TrashIcon className="w-[0.75em] h-[0.75em]" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {!collapsed && <ResizeGrip onMouseDown={onResizeStart} />}

      {termPickerCmd && (
        <div
          ref={termPickerRef}
          className="nodrag absolute z-50 min-w-[10em] rounded-lg border border-border bg-surface-card shadow-xl shadow-black/40 py-[0.25em]"
          style={{ left: termPickerPos.x, top: termPickerPos.y, transform: 'translateX(-100%)' }}
        >
          {projectTerminals.map((t) => {
            const cmd = commands.find((c) => c.name === termPickerCmd)
            return (
              <button
                key={t.id}
                onClick={() => cmd && runInTerminal(cmd, t.ptyId)}
                className="w-full text-left px-[0.75em] py-[0.375em] text-[0.6875em] text-theme-secondary hover:text-theme-primary hover:bg-border-subtle transition flex items-center gap-[0.5em]"
              >
                <span className="text-[0.5625em] text-status-running/60 font-mono">&gt;_</span>
                <span className="truncate">{t.label}</span>
              </button>
            )
          })}
          <div className="border-t border-border-subtle my-[0.125em]" />
          <button
            onClick={() => {
              const cmd = commands.find((c) => c.name === termPickerCmd)
              if (cmd) runInNewTerminal(cmd)
            }}
            className="w-full text-left px-[0.75em] py-[0.375em] text-[0.6875em] text-accent hover:text-accent hover:bg-accent/5 transition flex items-center gap-[0.5em]"
          >
            <span className="text-[0.5625em]">+</span>
            New Terminal
          </button>
        </div>
      )}
    </div>
  )
}
