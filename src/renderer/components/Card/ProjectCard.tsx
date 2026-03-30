import { useState, useEffect, useRef, useCallback } from 'react'
import { type NodeProps } from '@xyflow/react'
import { useOrbiterStore } from '../../stores/orbiter-store'
import { useResizable } from '../../hooks/useResizable'
import { CardHandles } from './CardHandles'
import { ResizeGrip } from './ResizeGrip'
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

// ─── Claude Model Picker ───

const CLAUDE_MODELS = [
  { value: 'claude-sonnet-4-6', label: 'Sonnet 4.6' },
  { value: 'claude-opus-4-6', label: 'Opus 4.6' },
  { value: 'claude-haiku-4-5-20251001', label: 'Haiku 4.5' },
]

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

function ClaudeTerminalButton({ projectPath, projectId }: { projectPath: string; projectId: string }) {
  const [open, setOpen] = useState(false)
  const ref = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!open) return
    const handler = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false)
    }
    document.addEventListener('mousedown', handler)
    return () => document.removeEventListener('mousedown', handler)
  }, [open])

  const launch = (model: string) => {
    setLastModel(model)
    setOpen(false)
    useOrbiterStore.getState().openTerminal(projectPath, projectId, 'claude', model)
  }

  const currentModel = getLastModel()
  const currentLabel = CLAUDE_MODELS.find((m) => m.value === currentModel)?.label || 'Sonnet 4.6'

  return (
    <div ref={ref} className="relative flex items-center">
      <button
        onClick={() => launch(currentModel)}
        title={`Open Claude Terminal (${currentLabel})`}
        className="px-1 py-0.5 text-accent/50 hover:text-accent hover:bg-accent/10 rounded-l transition"
      >
        <svg viewBox="0 0 512 509.64" fill="currentColor" className="w-3.5 h-3.5">
          <path d="M142.27 316.619l73.655-41.326 1.238-3.589-1.238-1.996-3.589-.001-12.31-.759-42.084-1.138-36.498-1.516-35.361-1.896-8.897-1.895-8.34-10.995.859-5.484 7.482-5.03 10.717.935 23.683 1.617 35.537 2.452 25.782 1.517 38.193 3.968h6.064l.86-2.451-2.073-1.517-1.618-1.517-36.776-24.922-39.81-26.338-20.852-15.166-11.273-7.683-5.687-7.204-2.451-15.721 10.237-11.273 13.75.935 3.513.936 13.928 10.716 29.749 23.027 38.848 28.612 5.687 4.727 2.275-1.617.278-1.138-2.553-4.271-21.13-38.193-22.546-38.848-10.035-16.101-2.654-9.655c-.935-3.968-1.617-7.304-1.617-11.374l11.652-15.823 6.445-2.073 15.545 2.073 6.547 5.687 9.655 22.092 15.646 34.78 24.265 47.291 7.103 14.028 3.791 12.992 1.416 3.968 2.449-.001v-2.275l1.997-26.641 3.69-32.707 3.589-42.084 1.239-11.854 5.863-14.206 11.652-7.683 9.099 4.348 7.482 10.716-1.036 6.926-4.449 28.915-8.72 45.294-5.687 30.331h3.313l3.792-3.791 15.342-20.372 25.782-32.227 11.374-12.789 13.27-14.129 8.517-6.724 16.1-.001 11.854 17.617-5.307 18.199-16.581 21.029-13.75 17.819-19.716 26.54-12.309 21.231 1.138 1.694 2.932-.278 44.536-9.479 24.062-4.347 28.714-4.928 12.992 6.066 1.416 6.167-5.106 12.613-30.71 7.583-36.018 7.204-53.636 12.689-.657.48.758.935 24.164 2.275 10.337.556h25.301l47.114 3.514 12.309 8.139 7.381 9.959-1.238 7.583-18.957 9.655-25.579-6.066-59.702-14.205-20.474-5.106-2.83-.001v1.694l17.061 16.682 31.266 28.233 39.152 36.397 1.997 8.999-5.03 7.102-5.307-.758-34.401-25.883-13.27-11.651-30.053-25.302-1.996-.001v2.654l6.926 10.136 36.574 54.975 1.895 16.859-2.653 5.485-9.479 3.311-10.414-1.895-21.408-30.054-22.092-33.844-17.819-30.331-2.173 1.238-10.515 113.261-4.929 5.788-11.374 4.348-9.478-7.204-5.03-11.652 5.03-23.027 6.066-30.052 4.928-23.886 4.449-29.674 2.654-9.858-.177-.657-2.173.278-22.37 30.71-34.021 45.977-26.919 28.815-6.445 2.553-11.173-5.789 1.037-10.337 6.243-9.2 37.257-47.392 22.47-29.371 14.508-16.961-.101-2.451h-.859l-98.954 64.251-17.618 2.275-7.583-7.103.936-11.652 3.589-3.791 29.749-20.474-.101.102.024.101z" />
        </svg>
      </button>
      <button
        onClick={() => setOpen(!open)}
        title="Select model"
        className="px-0.5 py-0.5 text-[10px] text-accent/30 hover:text-accent hover:bg-accent/10 rounded-r border-l border-accent/20 transition"
      >
        &#9662;
      </button>
      {open && (
        <div className="absolute top-full right-0 mt-1 z-50 min-w-[140px] rounded-lg border border-white/10 bg-surface-card shadow-xl shadow-black/40 py-1">
          {CLAUDE_MODELS.map((m) => (
            <button
              key={m.value}
              onClick={() => launch(m.value)}
              className={`w-full text-left px-3 py-1.5 text-[11px] transition ${
                m.value === currentModel
                  ? 'text-accent bg-accent/10'
                  : 'text-white/70 hover:text-white hover:bg-white/5'
              }`}
            >
              {m.label}
              {m.value === currentModel && <span className="ml-2 text-accent/50">&#10003;</span>}
            </button>
          ))}
        </div>
      )}
    </div>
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

export function ProjectCard({ id }: NodeProps) {
  const project = useOrbiterStore((s) => s.projects[id])
  const [tree, setTree] = useState<FileTreeEntry[]>([])
  const [loading, setLoading] = useState(true)
  const [collapsed, setCollapsed] = useState(false)
  const onResizeEnd = useCallback((s: { width: number; height: number }) => useOrbiterStore.getState().updateNodeSize(id, s), [id])
  const { size, onResizeStart } = useResizable({ defaultWidth: 320, defaultHeight: 380, initialSize: project?.size, onResizeEnd })
  const cardRootRef = useRef<HTMLDivElement>(null)
  const [contextMenu, setContextMenu] = useState<ContextMenuState | null>(null)
  const [creating, setCreating] = useState<{ parentPath: string; type: 'file' | 'folder' } | null>(null)
  const [renaming, setRenaming] = useState<FileTreeEntry | null>(null)

  const refreshTree = useCallback(() => {
    if (!project) return
    window.api.listDirectory(project.path, 10).then(setTree)
  }, [project?.path])

  // Initial load + start watching
  useEffect(() => {
    if (!project) return
    setLoading(true)
    window.api.listDirectory(project.path, 10).then((entries) => {
      setTree(entries)
      setLoading(false)
    })

    window.api.watchDirectory(project.path)

    const unsub = window.api.onFsChange((event) => {
      if (event.rootPath !== project.path) return
      setTree((prev) => {
        const parentDir = dirname(event.path)
        if (event.type === 'add' || event.type === 'addDir') {
          const name = event.path.split('/').pop() || ''
          if (name.startsWith('.') || name === 'node_modules' || name === '__pycache__') return prev
          const newEntry: FileTreeEntry = {
            name,
            path: event.path,
            isDirectory: event.type === 'addDir',
            children: event.type === 'addDir' ? [] : undefined
          }
          return addToRoot(prev, project.path, newEntry, parentDir)
        }
        if (event.type === 'unlink' || event.type === 'unlinkDir') {
          return removeFromTree(prev, event.path)
        }
        return prev
      })
    })

    return () => {
      window.api.unwatchDirectory(project.path)
      unsub()
    }
  }, [project?.path])

  const handleContextMenu = useCallback((e: React.MouseEvent, entry: FileTreeEntry | null, parentPath: string) => {
    e.preventDefault()
    e.stopPropagation()
    const cardRect = cardRootRef.current?.getBoundingClientRect()
    const x = cardRect ? e.clientX - cardRect.left : e.clientX
    const y = cardRect ? e.clientY - cardRect.top : e.clientY
    setContextMenu({ x, y, entry, parentPath })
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

  if (!project) return null

  return (
    <div
      ref={cardRootRef}
      className="relative rounded-xl border border-white/10 bg-surface-card shadow-2xl shadow-black/30"
      style={{ width: size.width, height: collapsed ? 'auto' : size.height }}
    >
      <div className="drag-handle__project flex items-center justify-between border-b border-white/10 px-3 py-2 cursor-grab active:cursor-grabbing">
        <div className="flex items-center gap-2">
          <span className="text-sm">&#128193;</span>
          <span className="text-sm font-medium text-white/90 truncate max-w-[220px]">
            {project.name}
          </span>
        </div>
        <div className="flex items-center gap-1 nodrag">
          <button
            onClick={() => useOrbiterStore.getState().openTerminal(project.path, id)}
            title="Open Terminal"
            className="px-1 py-0.5 text-[10px] text-white/30 hover:text-white/60 hover:bg-white/10 rounded transition font-mono"
          >
            &gt;_
          </button>
          <ClaudeTerminalButton projectPath={project.path} projectId={id} />
          <button
            onClick={() => window.api.spawnClaude({ cwd: project.path, parentCardId: id })}
            title="New Claude Card"
            className="px-1 py-0.5 text-white/30 hover:text-white/60 hover:bg-white/10 rounded transition"
          >
            <svg viewBox="0 0 16 16" fill="none" className="w-3.5 h-3.5" stroke="currentColor" strokeWidth="1.2">
              <circle cx="8" cy="8" r="3" />
              <ellipse cx="8" cy="8" rx="7" ry="3" transform="rotate(-30 8 8)" />
            </svg>
          </button>
          <button
            onClick={() => useOrbiterStore.getState().openQuickCommands(id)}
            title="Quick Commands"
            className="px-1 py-0.5 text-[10px] text-white/30 hover:text-white/60 hover:bg-white/10 rounded transition"
          >
            &#9881;
          </button>
          <button
            onClick={() => setCreating({ parentPath: project.path, type: 'file' })}
            title="New File"
            className="px-1 py-0.5 text-[10px] text-white/30 hover:text-white/60 hover:bg-white/10 rounded transition"
          >
            +&#128196;
          </button>
          <button
            onClick={() => setCreating({ parentPath: project.path, type: 'folder' })}
            title="New Folder"
            className="px-1 py-0.5 text-[10px] text-white/30 hover:text-white/60 hover:bg-white/10 rounded transition"
          >
            +&#128193;
          </button>
          <button
            onClick={() => useOrbiterStore.getState().enterFocusMode(id)}
            title="Focus Mode"
            className="px-1 py-0.5 text-white/30 hover:text-white/60 hover:bg-white/10 rounded transition"
          >
            <svg viewBox="0 0 16 16" fill="none" className="w-3 h-3" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
              <path d="M2 6V2h4M14 6V2h-4M2 10v4h4M14 10v4h-4" />
            </svg>
          </button>
          <button
            onClick={() => setCollapsed(!collapsed)}
            className="rounded p-0.5 text-white/30 hover:text-white/60 hover:bg-white/10 transition"
            title={collapsed ? 'Expand' : 'Collapse'}
          >
            <ChevronIcon collapsed={collapsed} className="w-3.5 h-3.5" />
          </button>
          <button
            onClick={() => useOrbiterStore.getState().dismissProject(id)}
            title="Close Project"
            className="rounded p-0.5 text-white/20 hover:text-red-400 hover:bg-red-400/10 transition"
          >
            <svg viewBox="0 0 16 16" fill="none" className="w-3.5 h-3.5" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
              <path d="M4 4l8 8M12 4l-8 8" />
            </svg>
          </button>
        </div>
      </div>

      {!collapsed && (
        <div
          className="nodrag nowheel overflow-y-auto px-2 py-2 text-xs font-mono"
          style={{ height: 'calc(100% - 41px)' }}
          onContextMenu={(e) => handleContextMenu(e, null, project.path)}
        >
          {loading ? (
            <div className="flex h-full items-center justify-center text-white/30">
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
                entries={tree}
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
        />
      )}
    </div>
  )
}
