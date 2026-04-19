import { useState, useEffect, useRef, useCallback } from 'react'
import { createPortal } from 'react-dom'
import { type NodeProps } from '@xyflow/react'
import { useOrbiterStore } from '../../stores/orbiter-store'
import { useTemplateStore } from '../../stores/template-store'
import { useResizable } from '../../hooks/useResizable'
import { FontScaleControl, useNodeScale } from './FontScaleControl'
import { CardHandles } from './CardHandles'
import { ResizeGrip } from './ResizeGrip'
import { DockedEditorPanel } from './DockedEditorPanel'
import { AUDIT_TYPE_META, type AuditType } from '../../../shared/auditor-types'
import { useGroupContext } from './GroupContext'
import {
  FileTree,
  InlineInput,
  ContextMenu,
  dirname,
  addToRoot,
  removeFromTree,
  renameInTree,
  type ContextMenuState,
} from '../FileTree'
import type { FileTreeEntry } from '../../../shared/types'
import { TUTORIAL_FILE_TREE } from '../Tutorial/tutorialMockData'
import { CLAUDE_MODELS } from '../../lib/constants'
import { getEngineType } from '../../../shared/agent-template-types'
import { ProjectSettingsModal } from './ProjectSettingsModal'

const STORAGE_KEY = 'orbiter:claude-terminal-model'

function getLastModel(): string {
  try {
    return localStorage.getItem(STORAGE_KEY) || CLAUDE_MODELS[0].value
  } catch {
    return CLAUDE_MODELS[0].value
  }
}

function setLastModel(model: string) {
  try {
    localStorage.setItem(STORAGE_KEY, model)
  } catch { /* ignore */ }
}

// ─── Generic Header Dropdown ───

function HeaderDropdown({
  icon,
  title,
  children,
}: {
  icon: React.ReactNode
  title: string
  children: (close: () => void) => React.ReactNode
}) {
  const [open, setOpen] = useState(false)
  const buttonRef = useRef<HTMLButtonElement>(null)
  const dropdownRef = useRef<HTMLDivElement>(null)
  const [pos, setPos] = useState({ top: 0, left: 0 })

  useEffect(() => {
    if (!open) return
    if (buttonRef.current) {
      const rect = buttonRef.current.getBoundingClientRect()
      setPos({ top: rect.bottom + 4, left: rect.left })
    }
    const handler = (e: MouseEvent) => {
      if (dropdownRef.current && !dropdownRef.current.contains(e.target as Node) &&
          buttonRef.current && !buttonRef.current.contains(e.target as Node)) {
        setOpen(false)
      }
    }
    // Close on any scroll/wheel (canvas panning)
    const dismiss = () => setOpen(false)
    document.addEventListener('mousedown', handler)
    document.addEventListener('wheel', dismiss, true)
    document.addEventListener('scroll', dismiss, true)
    return () => {
      document.removeEventListener('mousedown', handler)
      document.removeEventListener('wheel', dismiss, true)
      document.removeEventListener('scroll', dismiss, true)
    }
  }, [open])

  return (
    <>
      <button
        ref={buttonRef}
        onClick={() => setOpen(!open)}
        title={title}
        className="flex items-center gap-[0.25em] px-[0.5em] py-[0.25em] text-[0.625em] text-theme-muted hover:text-theme-secondary hover:bg-border-subtle rounded transition flex-shrink-0"
      >
        {icon}
      </button>
      {open && createPortal(
        <div
          ref={dropdownRef}
          className="fixed z-[200] min-w-[160px] rounded-lg border border-border bg-surface-card shadow-xl shadow-black/40 py-1"
          style={{ top: pos.top, left: pos.left }}
        >
          {children(() => setOpen(false))}
        </div>,
        document.body
      )}
    </>
  )
}

function DropdownLabel({ label }: { label: string }) {
  return (
    <div className="px-[0.75em] pt-[0.5em] pb-[0.25em] text-[0.5625em] font-medium text-theme-faint uppercase tracking-wider">
      {label}
    </div>
  )
}

function DropdownItem({
  onClick,
  icon,
  label,
  accent,
  indent,
  suffix,
}: {
  onClick: () => void
  icon?: React.ReactNode
  label: string
  accent?: boolean
  indent?: boolean
  suffix?: string
}) {
  return (
    <button
      onClick={onClick}
      className={`w-full text-left py-[0.375em] text-[0.6875em] flex items-center gap-[0.5em] transition ${
        indent ? 'pl-[1.75em] pr-[0.75em]' : 'px-[0.75em]'
      } ${
        accent
          ? 'text-accent hover:text-accent hover:bg-accent/10'
          : 'text-theme-secondary hover:text-theme-primary hover:bg-border-subtle'
      }`}
    >
      {icon && <span className="w-[0.875em] h-[0.875em] flex items-center justify-center shrink-0">{icon}</span>}
      <span className="flex-1">{label}</span>
      {suffix && <span className="text-[0.5625em] text-theme-faint ml-auto">{suffix}</span>}
    </button>
  )
}

function DropdownSeparator() {
  return <div className="my-1 border-t border-border" />
}

// ─── Claude SVG Icon ───

function ClaudeIcon({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 512 509.64" fill="currentColor" className={className}>
      <path d="M142.27 316.619l73.655-41.326 1.238-3.589-1.238-1.996-3.589-.001-12.31-.759-42.084-1.138-36.498-1.516-35.361-1.896-8.897-1.895-8.34-10.995.859-5.484 7.482-5.03 10.717.935 23.683 1.617 35.537 2.452 25.782 1.517 38.193 3.968h6.064l.86-2.451-2.073-1.517-1.618-1.517-36.776-24.922-39.81-26.338-20.852-15.166-11.273-7.683-5.687-7.204-2.451-15.721 10.237-11.273 13.75.935 3.513.936 13.928 10.716 29.749 23.027 38.848 28.612 5.687 4.727 2.275-1.617.278-1.138-2.553-4.271-21.13-38.193-22.546-38.848-10.035-16.101-2.654-9.655c-.935-3.968-1.617-7.304-1.617-11.374l11.652-15.823 6.445-2.073 15.545 2.073 6.547 5.687 9.655 22.092 15.646 34.78 24.265 47.291 7.103 14.028 3.791 12.992 1.416 3.968 2.449-.001v-2.275l1.997-26.641 3.69-32.707 3.589-42.084 1.239-11.854 5.863-14.206 11.652-7.683 9.099 4.348 7.482 10.716-1.036 6.926-4.449 28.915-8.72 45.294-5.687 30.331h3.313l3.792-3.791 15.342-20.372 25.782-32.227 11.374-12.789 13.27-14.129 8.517-6.724 16.1-.001 11.854 17.617-5.307 18.199-16.581 21.029-13.75 17.819-19.716 26.54-12.309 21.231 1.138 1.694 2.932-.278 44.536-9.479 24.062-4.347 28.714-4.928 12.992 6.066 1.416 6.167-5.106 12.613-30.71 7.583-36.018 7.204-53.636 12.689-.657.48.758.935 24.164 2.275 10.337.556h25.301l47.114 3.514 12.309 8.139 7.381 9.959-1.238 7.583-18.957 9.655-25.579-6.066-59.702-14.205-20.474-5.106-2.83-.001v1.694l17.061 16.682 31.266 28.233 39.152 36.397 1.997 8.999-5.03 7.102-5.307-.758-34.401-25.883-13.27-11.651-30.053-25.302-1.996-.001v2.654l6.926 10.136 36.574 54.975 1.895 16.859-2.653 5.485-9.479 3.311-10.414-1.895-21.408-30.054-22.092-33.844-17.819-30.331-2.173 1.238-10.515 113.261-4.929 5.788-11.374 4.348-9.478-7.204-5.03-11.652 5.03-23.027 6.066-30.052 4.928-23.886 4.449-29.674 2.654-9.858-.177-.657-2.173.278-22.37 30.71-34.021 45.977-26.919 28.815-6.445 2.553-11.173-5.789 1.037-10.337 6.243-9.2 37.257-47.392 22.47-29.371 14.508-16.961-.101-2.451h-.859l-98.954 64.251-17.618 2.275-7.583-7.103.936-11.652 3.589-3.791 29.749-20.474-.101.102.024.101z" />
    </svg>
  )
}

// ─── Spawn Dropdown Content ───

function SpawnDropdownContent({ close, projectPath, cardId }: { close: () => void; projectPath: string; cardId: string }) {
  const currentModel = getLastModel()
  const [showClaudeModels, setShowClaudeModels] = useState(false)
  const [showCliOptions, setShowCliOptions] = useState(false)
  const allTemplates = useTemplateStore((s) => s.templates)
  const cliTemplates = allTemplates.filter((t) => getEngineType(t) === 'cli' && t.isBuiltIn)

  return (
    <>
      {/* ── Terminal ── */}
      <DropdownLabel label="Terminal" />
      <DropdownItem
        onClick={() => { close(); useOrbiterStore.getState().openTerminal(projectPath, cardId) }}
        label="Open Shell"
        icon={<span className="text-[10px] font-mono">&gt;_</span>}
      />
      <DropdownItem
        onClick={() => setShowClaudeModels(!showClaudeModels)}
        label="Run Claude"
        icon={<ClaudeIcon className="w-3 h-3" />}
        suffix={showClaudeModels ? '▾' : '▸'}
      />
      {showClaudeModels && CLAUDE_MODELS.map((m) => (
        <DropdownItem
          key={m.value}
          onClick={() => {
            setLastModel(m.value)
            close()
            useOrbiterStore.getState().openTerminal(projectPath, cardId, 'claude', m.value)
          }}
          label={m.shortLabel}
          icon={
            m.value === currentModel
              ? <span className="text-accent text-[10px]">&#10003;</span>
              : <span className="w-3" />
          }
          accent={m.value === currentModel}
          indent
        />
      ))}

      {/* ── CLI ── */}
      <DropdownSeparator />
      <DropdownLabel label="CLI" />
      <DropdownItem
        onClick={() => setShowCliOptions(!showCliOptions)}
        label="New Claude Card"
        icon={<ClaudeIcon className="w-3 h-3" />}
        accent
        suffix={showCliOptions ? '▾' : '▸'}
      />
      {showCliOptions && (
        <>
          <DropdownItem
            onClick={() => { close(); window.api.spawnClaude({ cwd: projectPath, parentCardId: cardId }) }}
            label="Plain"
            icon={<span className="w-3" />}
            indent
          />
          {cliTemplates.map((t) => (
            <DropdownItem
              key={t.id}
              onClick={() => {
                close()
                useOrbiterStore.getState().spawnCliFromTemplate(t, cardId)
              }}
              label={t.name.replace(/^CLI\s+/, '')}
              icon={<span className="text-[10px]">{t.icon}</span>}
              indent
            />
          ))}
          <DropdownItem
            onClick={() => {
              close()
              window.dispatchEvent(new CustomEvent('orbiter:open-agent-picker', {
                detail: { projectId: cardId, engineFilter: 'cli' }
              }))
            }}
            label="More..."
            icon={<span className="text-[10px]">+</span>}
            indent
          />
        </>
      )}

      {/* ── SDK ── */}
      <DropdownSeparator />
      <DropdownLabel label="SDK" />
      <DropdownItem
        onClick={() => { close(); useOrbiterStore.getState().createSdkChat(cardId) }}
        label="New Chat"
        icon={<span className="text-[10px]">&#128172;</span>}
      />
      <DropdownItem
        onClick={() => {
          close()
          window.dispatchEvent(new CustomEvent('orbiter:open-agent-picker', {
            detail: { projectId: cardId, engineFilter: 'sdk' }
          }))
        }}
        label="New Agent Card..."
        icon={<span className="text-[10px]">&#9679;</span>}
      />
    </>
  )
}

// ─── ProjectCard ───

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

function filterTree(entries: FileTreeEntry[], query: string): FileTreeEntry[] {
  const q = query.toLowerCase()
  const result: FileTreeEntry[] = []
  for (const entry of entries) {
    if (entry.name.toLowerCase().includes(q)) {
      result.push(entry)
    } else if (entry.isDirectory && entry.children) {
      const filtered = filterTree(entry.children, query)
      if (filtered.length > 0) {
        result.push({ ...entry, children: filtered })
      }
    }
  }
  return result
}

export function ProjectCard({ id }: NodeProps) {
  const project = useOrbiterStore((s) => s.projects[id])
  const [tree, setTree] = useState<FileTreeEntry[]>([])
  const [loading, setLoading] = useState(true)
  const collapsed = project?.collapsed ?? false
  const toggleCollapse = useOrbiterStore((s) => s.toggleCardCollapse)
  const [search, setSearch] = useState('')
  const [showHidden, setShowHidden] = useState(false)
  const onResizeEnd = useCallback((s: { width: number; height: number }) => useOrbiterStore.getState().updateNodeSize(id, s), [id])
  // Editor-docked project needs more room for the combined file-tree + editor panel
  const hasDockedEditor = useOrbiterStore((s) => {
    const inGroup = s.groups && Object.values(s.groups).some((g) => g.tabs.some((t) => t.cardId === id))
    if (inGroup) return false
    return Object.values(s.editors).some((e) => e.dockedTo?.targetId === id)
  })
  const { size, onResizeStart } = useResizable({
    defaultWidth: 400,
    defaultHeight: 380,
    maxWidth: hasDockedEditor ? 1800 : 900,
    maxHeight: hasDockedEditor ? 1400 : 900,
    initialSize: project?.size,
    onResizeEnd,
  })
  const cardRootRef = useRef<HTMLDivElement>(null)
  const [contextMenu, setContextMenu] = useState<ContextMenuState | null>(null)
  const [creating, setCreating] = useState<{ parentPath: string; type: 'file' | 'folder' } | null>(null)
  const [renaming, setRenaming] = useState<FileTreeEntry | null>(null)
  const [showSettings, setShowSettings] = useState(false)

  const groupCtx = useGroupContext()
  const inGroup = !!groupCtx

  // Docked editors (only relevant for standalone projects, not when inside a group)
  const dockedLeft = useOrbiterStore((s) =>
    !inGroup ? Object.values(s.editors).find((e) => e.dockedTo?.targetId === id && e.dockedTo.side === 'left') || null : null
  )
  const dockedRight = useOrbiterStore((s) =>
    !inGroup ? Object.values(s.editors).find((e) => e.dockedTo?.targetId === id && e.dockedTo.side === 'right') || null : null
  )

  // Count cleanable agent cards + orchestrators for this project
  const cleanableCount = useOrbiterStore((s) => {
    let count = 0
    for (const conn of s.connections) {
      if (conn.source === id && s.cards[conn.target]) count++
    }
    for (const orch of Object.values(s.orchestrators)) {
      if (orch.projectId === id) count++
    }
    return count
  })

  const isTutorial = project?.isTutorial ?? false
  const scale = useNodeScale(id)

  const refreshTree = useCallback(() => {
    if (!project) return
    if (isTutorial) { setTree(TUTORIAL_FILE_TREE); return }
    window.api.listDirectory(project.path, 10, showHidden).then(setTree)
  }, [project?.path, showHidden, isTutorial])

  // Track showHidden in a ref so the watcher closure always sees the latest value
  const showHiddenRef = useRef(showHidden)
  useEffect(() => { showHiddenRef.current = showHidden }, [showHidden])

  // Initial load + start watching (only re-runs when project path changes)
  useEffect(() => {
    if (!project) return
    if (isTutorial) {
      setTree(TUTORIAL_FILE_TREE)
      setLoading(false)
      return
    }
    setLoading(true)
    window.api.listDirectory(project.path, 10, showHiddenRef.current).then((entries) => {
      setTree(entries)
      setLoading(false)
    })

    window.api.watchDirectory(project.path)

    // Debounced full refresh for bulk operations (git clone, pull, etc.)
    let refreshTimer: ReturnType<typeof setTimeout> | null = null
    let pendingCount = 0

    const scheduleRefresh = () => {
      pendingCount++
      if (refreshTimer) clearTimeout(refreshTimer)
      refreshTimer = setTimeout(() => {
        // If many events arrived in quick succession, do a full refresh
        if (pendingCount > 5) {
          window.api.listDirectory(project.path, 10, showHiddenRef.current).then(setTree)
        }
        pendingCount = 0
      }, 500)
    }

    const unsub = window.api.onFsChange((event) => {
      if (event.rootPath !== project.path) return

      scheduleRefresh()

      setTree((prev) => {
        const parentDir = dirname(event.path)
        if (event.type === 'add' || event.type === 'addDir') {
          const name = event.path.split('/').pop() || ''
          if (name === 'node_modules' || name === '__pycache__') return prev
          if (!showHiddenRef.current && name.startsWith('.')) return prev
          const newEntry: FileTreeEntry = {
            name,
            path: event.path,
            isDirectory: event.type === 'addDir',
            children: event.type === 'addDir' ? [] : undefined
          }
          const updated = addToRoot(prev, project.path, newEntry, parentDir)
          return updated
        }
        if (event.type === 'unlink' || event.type === 'unlinkDir') {
          return removeFromTree(prev, event.path)
        }
        return prev
      })
    })

    return () => {
      if (refreshTimer) clearTimeout(refreshTimer)
      window.api.unwatchDirectory(project.path)
      unsub()
    }
  }, [project?.path])

  // Re-fetch tree when showHidden toggles (without remounting the watcher)
  const isFirstRender = useRef(true)
  useEffect(() => {
    if (isFirstRender.current) { isFirstRender.current = false; return }
    refreshTree()
  }, [showHidden])

  const handleContextMenu = useCallback((e: React.MouseEvent, entry: FileTreeEntry | null, parentPath: string) => {
    e.preventDefault()
    e.stopPropagation()
    setContextMenu({ x: e.clientX, y: e.clientY, entry, parentPath })
  }, [])

  const handleNewFile = useCallback(async (parentPath: string) => {
    setCreating({ parentPath, type: 'file' })
  }, [])

  const handleNewFolder = useCallback(async (parentPath: string) => {
    setCreating({ parentPath, type: 'folder' })
  }, [])

  const handleCreateSubmit = useCallback(async (name: string) => {
    if (!creating) return
    const fullPath = `${creating.parentPath}/${name}`
    const result = creating.type === 'file'
      ? await window.api.createFile(fullPath)
      : await window.api.createFolder(fullPath)
    if (!result.success) {
      console.error('Create failed:', result.error)
    }
    setCreating(null)
  }, [creating])

  const handleRename = useCallback(async (entry: FileTreeEntry, newName: string) => {
    const parentDir = dirname(entry.path)
    const newPath = `${parentDir}/${newName}`
    const result = await window.api.renameEntry(entry.path, newPath)
    if (result.success) {
      setTree((prev) => renameInTree(prev, entry.path, newPath, newName))
    } else {
      console.error('Rename failed:', result.error)
    }
    setRenaming(null)
  }, [])

  const handleDelete = useCallback(async (entry: FileTreeEntry) => {
    const result = await window.api.deleteEntry(entry.path, true)
    if (!result.success) {
      console.error('Delete failed:', result.error)
    }
  }, [])

  const handleFileClick = useCallback((filePath: string) => {
    useOrbiterStore.getState().openFileInEditor(id, filePath)
  }, [id])

  const handleFolderTerminal = useCallback((folderPath: string) => {
    useOrbiterStore.getState().openTerminal(folderPath, id)
  }, [id])

  const handleOpenInNewWindow = useCallback((entry: FileTreeEntry) => {
    useOrbiterStore.getState().openFileInNewEditor(id, entry.path)
  }, [id])

  const handleAddToContext = useCallback((entry: FileTreeEntry) => {
    const state = useOrbiterStore.getState()
    const conn = state.connections.find((c) => c.source === id)
    if (!conn) return
    state.addContextFile(conn.target, entry.path)
  }, [id])

  const handleServeFile = useCallback(async (entry: FileTreeEntry) => {
    const dir = entry.isDirectory ? entry.path : dirname(entry.path)
    const fileName = entry.isDirectory ? '' : entry.name
    try {
      const { port, serverId } = await window.api.startFileServer(dir)
      const url = `http://localhost:${port}/${fileName}`
      useOrbiterStore.getState().openBrowser(url, id, undefined, serverId)
    } catch (err) {
      console.error('Failed to start file server:', err)
    }
  }, [id])

  if (!project) return null

  // ─── Docked View ───
  if (project.docked) {
    const state = useOrbiterStore.getState()
    const childConns = state.connections.filter((c) => c.source === id)
    let claudeCount = 0, terminalCount = 0, browserCount = 0, editorCount = 0, otherCount = 0
    let runningCount = 0
    for (const conn of childConns) {
      if (state.cards[conn.target]) {
        claudeCount++
        if (state.cards[conn.target].status === 'running') runningCount++
      } else if (state.terminals[conn.target]) {
        terminalCount++
        if (state.terminals[conn.target].status === 'running') runningCount++
      } else if (state.browsers[conn.target]) {
        browserCount++
      } else if (state.editors[conn.target]) {
        editorCount++
      } else {
        otherCount++
      }
    }
    const parts: string[] = []
    if (claudeCount) parts.push(`${claudeCount} Claude`)
    if (terminalCount) parts.push(`${terminalCount} Terminal`)
    if (browserCount) parts.push(`${browserCount} Browser`)
    if (editorCount) parts.push(`${editorCount} Editor`)
    if (otherCount) parts.push(`${otherCount} Other`)
    const summary = parts.join(' \u00b7 ') || 'No children'

    return (
      <div
        ref={cardRootRef}
        className="relative rounded-xl border border-border bg-surface-card shadow-2xl shadow-black/30"
        style={{ width: 280, height: 'auto' }}
      >
        <CardHandles />
        <div className="drag-handle__project cursor-grab active:cursor-grabbing p-4">
          <div className="flex items-center justify-between mb-2">
            <div className="flex items-center gap-2">
              <span className="text-lg">&#128193;</span>
              <span className="text-sm font-semibold text-theme-primary truncate max-w-[140px]">
                {project.name}
              </span>
            </div>
            <div className="flex items-center gap-1 nodrag">
              {/* Undock */}
              <button
                onClick={() => useOrbiterStore.getState().undockProject(id)}
                title="Undock — expand all children"
                className="rounded p-1 text-theme-muted hover:text-accent hover:bg-accent/10 transition"
              >
                <svg viewBox="0 0 16 16" fill="none" className="w-3.5 h-3.5" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M8 2L4 6M8 2L12 6M8 14L4 10M8 14L12 10" />
                </svg>
              </button>
              {/* Focus */}
              <button
                onClick={() => useOrbiterStore.getState().enterFocusMode(id)}
                title="Focus Mode"
                className="rounded p-1 text-theme-muted hover:text-theme-tertiary hover:bg-border transition"
              >
                <svg viewBox="0 0 16 16" fill="none" className="w-3.5 h-3.5" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M2 6V2h4M14 6V2h-4M2 10v4h4M14 10v4h-4" />
                </svg>
              </button>
              {/* Dismiss */}
              <button
                onClick={() => useOrbiterStore.getState().dismissProject(id)}
                title="Close Project"
                className="rounded p-0.5 text-theme-faint hover:text-red-400 hover:bg-red-400/10 transition"
              >
                <svg viewBox="0 0 16 16" fill="none" className="w-3 h-3" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
                  <path d="M4 4l8 8M12 4l-8 8" />
                </svg>
              </button>
            </div>
          </div>
          <div className="flex items-center gap-2 text-[10px] text-theme-muted">
            {runningCount > 0 && (
              <span className="flex items-center gap-1">
                <span className="h-1.5 w-1.5 rounded-full bg-status-running animate-pulse" />
                {runningCount} active
              </span>
            )}
            <span>{summary}</span>
          </div>
        </div>
      </div>
    )
  }

  return (
    <div
      ref={cardRootRef}
      className={inGroup ? 'flex flex-col h-full' : 'relative rounded-xl border border-border bg-surface-card shadow-2xl shadow-black/30'}
      style={inGroup ? { fontSize: `${16 * scale}px` } : { width: size.width, height: collapsed ? 'auto' : size.height, fontSize: `${16 * scale}px` }}
    >
      {/* ─── Header (slim) — hidden when inside a group ─── */}
      {!inGroup && (
      <div className="drag-handle__project flex items-center justify-between border-b border-border px-[0.75em] py-[0.5em] cursor-grab active:cursor-grabbing">
        <div className="flex items-center gap-[0.5em]">
          <span className="text-[0.875em]">&#128193;</span>
          <span className="text-[0.875em] font-medium text-theme-primary truncate max-w-[12.5em]">
            {project.name}
          </span>
        </div>
        <div data-tour="project-header" className="flex items-center gap-[0.25em] nodrag">
          <FontScaleControl nodeId={id} />
          <div className="w-px h-[0.75em] bg-border mx-[0.125em]" />
          {/* Dock */}
          <button
            onClick={() => useOrbiterStore.getState().dockProject(id)}
            title="Dock — collapse all children"
            className="p-[0.25em] text-theme-muted hover:text-theme-tertiary hover:bg-border rounded transition"
            aria-label="Dock project"
          >
            <svg viewBox="0 0 16 16" fill="none" className="w-[1em] h-[1em]" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
              <path d="M4 2L8 6M12 2L8 6M4 14L8 10M12 14L8 10" />
            </svg>
          </button>
          {/* Focus */}
          <button
            data-tour="focus-button"
            onClick={() => useOrbiterStore.getState().enterFocusMode(id)}
            title="Focus Mode"
            className="p-[0.25em] text-theme-muted hover:text-theme-tertiary hover:bg-border rounded transition"
            aria-label="Enter focus mode"
          >
            <svg viewBox="0 0 16 16" fill="none" className="w-[1em] h-[1em]" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
              <path d="M2 6V2h4M14 6V2h-4M2 10v4h4M14 10v4h-4" />
            </svg>
          </button>
          {/* Collapse */}
          <button
            onClick={() => toggleCollapse(id)}
            className="p-[0.25em] text-theme-muted hover:text-theme-tertiary hover:bg-border rounded transition"
            title={collapsed ? 'Expand' : 'Collapse'}
            aria-label={collapsed ? 'Expand card' : 'Collapse card'}
          >
            <ChevronIcon collapsed={collapsed} className="w-[1em] h-[1em]" />
          </button>
          {/* Close */}
          <button
            onClick={() => useOrbiterStore.getState().dismissProject(id)}
            title="Close Project"
            className="p-[0.25em] text-theme-faint hover:text-status-error hover:bg-status-error/10 rounded transition"
            aria-label="Close project"
          >
            <svg viewBox="0 0 16 16" fill="none" className="w-[1em] h-[1em]" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
              <path d="M4 4l8 8M12 4l-8 8" />
            </svg>
          </button>
        </div>
      </div>
      )}

      {/* ─── Action Toolbar (always visible) ─── */}
      <div data-tour="project-toolbar" className="nodrag flex items-center gap-[0.25em] px-[0.5em] py-[0.375em] border-b border-border-subtle overflow-visible relative z-10">
        <HeaderDropdown
          title="Spawn"
          icon={
            <span className="flex items-center gap-[0.25em]">
              <span className="font-mono font-bold">&gt;_</span>
              <span>Spawn</span>
            </span>
          }
        >
          {(close) => <SpawnDropdownContent close={close} projectPath={project.path} cardId={id} />}
        </HeaderDropdown>

        <button
          onClick={() => useOrbiterStore.getState().openDatabaseCard(id)}
          className="flex items-center gap-[0.25em] px-[0.5em] py-[0.25em] text-[0.625em] text-theme-muted hover:text-theme-secondary hover:bg-border-subtle rounded transition flex-shrink-0"
          aria-label="Open Database"
        >
          <svg viewBox="0 0 16 16" fill="none" className="w-[0.75em] h-[0.75em]" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" strokeLinejoin="round">
            <ellipse cx="8" cy="4" rx="5" ry="2" />
            <path d="M3 4v8c0 1.1 2.2 2 5 2s5-.9 5-2V4" />
            <path d="M3 8c0 1.1 2.2 2 5 2s5-.9 5-2" />
          </svg>
          <span>Database</span>
        </button>

        <HeaderDropdown
          title="Audit"
          icon={
            <span className="flex items-center gap-[0.25em]">
              <span>{'\u{1F50D}'}</span>
              <span>Audit</span>
            </span>
          }
        >
          {(close) => (
            <>
              <DropdownLabel label="Audit Type" />
              {(Object.entries(AUDIT_TYPE_META) as [AuditType, typeof AUDIT_TYPE_META[AuditType]][]).map(([type, meta]) => (
                <DropdownItem
                  key={type}
                  onClick={() => { close(); useOrbiterStore.getState().createAuditor(id, type) }}
                  label={meta.label}
                  icon={<span className="text-[10px]">{meta.icon}</span>}
                />
              ))}
            </>
          )}
        </HeaderDropdown>

        <HeaderDropdown
          title="File actions"
          icon={
            <span className="flex items-center gap-[0.25em]">
              <span>&#128193;</span>
              <span>Files</span>
            </span>
          }
        >
          {(close) => (
            <>
              <DropdownItem
                onClick={() => { close(); refreshTree() }}
                label="Refresh"
                icon={
                  <svg viewBox="0 0 16 16" fill="none" className="w-3 h-3" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
                    <path d="M13.5 8a5.5 5.5 0 0 1-9.8 3.4" />
                    <path d="M2.5 8a5.5 5.5 0 0 1 9.8-3.4" />
                    <path d="M12.3 2v2.6h-2.6" />
                    <path d="M3.7 14v-2.6h2.6" />
                  </svg>
                }
              />
              <DropdownSeparator />
              <DropdownItem
                onClick={() => { close(); setCreating({ parentPath: project.path, type: 'file' }) }}
                label="New File"
                icon={<span className="text-[10px]">&#128196;</span>}
              />
              <DropdownItem
                onClick={() => { close(); setCreating({ parentPath: project.path, type: 'folder' }) }}
                label="New Folder"
                icon={<span className="text-[10px]">&#128193;</span>}
              />
            </>
          )}
        </HeaderDropdown>

        <button
          onClick={() => setShowSettings(true)}
          className="flex items-center gap-[0.25em] px-[0.5em] py-[0.25em] text-[0.625em] text-theme-muted hover:text-theme-secondary hover:bg-border-subtle rounded transition flex-shrink-0 ml-auto"
          aria-label="Project Settings"
          title="Project Settings"
        >
          <svg viewBox="0 0 16 16" fill="none" className="w-[0.75em] h-[0.75em]" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" strokeLinejoin="round">
            <circle cx="8" cy="8" r="2.5" />
            <path d="M8 1v2M8 13v2M1 8h2M13 8h2M2.93 2.93l1.41 1.41M11.66 11.66l1.41 1.41M2.93 13.07l1.41-1.41M11.66 4.34l1.41-1.41" />
          </svg>
        </button>

        {cleanableCount > 0 && (
          <HeaderDropdown
            title="Clean up agents"
            icon={
              <span className="flex items-center gap-[0.25em]">
                <svg viewBox="0 0 16 16" fill="none" className="w-[0.75em] h-[0.75em]" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M3 13L7 3" />
                  <path d="M5 13h6" />
                  <path d="M7 3c0 0 1.5-1 3-1s2.5 1 3 2c.5 1-.5 2-2 2.5S7.5 7 7 9" />
                </svg>
                <span>Clean</span>
                <span className="ml-[0.0625em] px-[0.25em] py-[0.0625em] text-[0.75em] bg-theme-muted/20 text-theme-muted rounded-full min-w-[1.25em] text-center leading-tight">
                  {cleanableCount}
                </span>
              </span>
            }
          >
            {(close) => (
              <>
                <DropdownLabel label="Clean Up" />
                <DropdownItem
                  onClick={() => { close(); useOrbiterStore.getState().cleanupProjectAgents(id, 'completed') }}
                  label="Clean completed"
                  icon={
                    <svg viewBox="0 0 16 16" fill="none" className="w-3 h-3" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
                      <circle cx="8" cy="8" r="6" />
                      <path d="M5.5 8l2 2 3.5-4" />
                    </svg>
                  }
                />
                <DropdownSeparator />
                <DropdownItem
                  onClick={() => { close(); useOrbiterStore.getState().cleanupProjectAgents(id, 'all') }}
                  label="Clean all agents"
                  accent
                  icon={
                    <svg viewBox="0 0 16 16" fill="none" className="w-3 h-3" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
                      <path d="M4 4l8 8M12 4l-8 8" />
                    </svg>
                  }
                />
              </>
            )}
          </HeaderDropdown>
        )}
      </div>

      {!collapsed && (
        <div className="flex flex-1 overflow-hidden" style={{ height: 'calc(100% - 4.8125em)' }}>
          {/* Left docked editor (standalone project only) */}
          {dockedLeft && <DockedEditorPanel editor={dockedLeft} side="left" hostNodeId={id} />}

          {/* File tree content */}
          <div className="flex flex-col flex-1 min-w-0 overflow-hidden">
            {/* Search */}
            <div className="nodrag flex items-center gap-[0.375em] px-[0.5em] py-[0.375em] border-b border-border-subtle">
              <svg viewBox="0 0 16 16" fill="none" className="w-[0.75em] h-[0.75em] flex-shrink-0 text-theme-faint" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
                <circle cx="7" cy="7" r="4.5" />
                <path d="M10.5 10.5L14 14" />
              </svg>
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Filter files..."
                className="flex-1 bg-transparent text-[0.75em] text-theme-secondary placeholder:text-theme-faint outline-none font-mono min-w-0"
              />
              {search && (
                <button
                  onClick={() => setSearch('')}
                  className="text-theme-faint hover:text-theme-muted transition flex-shrink-0"
                >
                  <svg viewBox="0 0 16 16" fill="none" className="w-[0.75em] h-[0.75em]" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
                    <path d="M4 4l8 8M12 4l-8 8" />
                  </svg>
                </button>
              )}
              <button
                onClick={() => setShowHidden(!showHidden)}
                title={showHidden ? 'Hide dotfiles' : 'Show dotfiles'}
                className={`flex-shrink-0 px-[0.25em] py-[0.125em] rounded text-[0.625em] font-mono font-bold transition ${
                  showHidden
                    ? 'text-accent bg-accent/10 hover:text-accent'
                    : 'text-theme-faint hover:text-theme-muted hover:bg-border-subtle'
                }`}
              >
                .*
              </button>
            </div>

            <div
              className="nodrag nowheel overflow-y-auto px-[0.5em] py-[0.5em] text-[0.75em] font-mono flex-1 min-h-0"
              onContextMenu={(e) => handleContextMenu(e, null, project.path)}
            >
              {loading ? (
                <div className="flex h-full items-center justify-center text-theme-muted">
                  Loading...
                </div>
              ) : (
                <>
                  {creating && creating.parentPath === project.path && (
                    <InlineInput
                      defaultValue={creating.type === 'folder' ? 'new-folder' : 'new-file'}
                      onSubmit={handleCreateSubmit}
                      onCancel={() => setCreating(null)}
                      depth={0}
                    />
                  )}
                  <FileTree
                    entries={search ? filterTree(tree, search) : tree}
                  depth={0}
                  onFileClick={handleFileClick}
                  onFolderTerminal={handleFolderTerminal}
                  onContextMenu={handleContextMenu}
                  renaming={renaming}
                  onRenameSubmit={handleRename}
                  onRenameCancel={() => setRenaming(null)}
                  creating={creating}
                  onCreateSubmit={handleCreateSubmit}
                  onCreateCancel={() => setCreating(null)}
                />
              </>
            )}
            </div>
          </div>

          {/* Right docked editor (standalone project only) */}
          {dockedRight && <DockedEditorPanel editor={dockedRight} side="right" hostNodeId={id} />}
        </div>
      )}

      <CardHandles />
      {!collapsed && <ResizeGrip onMouseDown={onResizeStart} />}

      {contextMenu && (
        <ContextMenu
          menu={contextMenu}
          onClose={() => setContextMenu(null)}
          onNewFile={handleNewFile}
          onNewFolder={handleNewFolder}
          onRename={(entry) => setRenaming(entry)}
          onDelete={handleDelete}
          onAddToContext={handleAddToContext}
          onOpenInNewWindow={handleOpenInNewWindow}
          onOpenPreview={(entry) => {
            useOrbiterStore.getState().openFileInEditor(id, entry.path, { preview: true })
          }}
          onServe={handleServeFile}
        />
      )}

      {showSettings && (
        <ProjectSettingsModal projectId={id} onClose={() => setShowSettings(false)} />
      )}
    </div>
  )
}
