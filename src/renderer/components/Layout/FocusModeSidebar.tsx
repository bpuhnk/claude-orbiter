import { useState, useEffect, useRef, useCallback } from 'react'
import { useOrbiterStore } from '../../stores/orbiter-store'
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

export function FocusModeSidebar({ projectId }: { projectId: string }) {
  const project = useOrbiterStore((s) => s.projects[projectId])
  const [tree, setTree] = useState<FileTreeEntry[]>([])
  const [loading, setLoading] = useState(true)
  const sidebarRef = useRef<HTMLDivElement>(null)
  const [contextMenu, setContextMenu] = useState<ContextMenuState | null>(null)
  const [creating, setCreating] = useState<{ parentPath: string; type: 'file' | 'folder' } | null>(null)
  const [renaming, setRenaming] = useState<FileTreeEntry | null>(null)

  const isTutorial = project?.isTutorial ?? false

  // Load and watch directory
  useEffect(() => {
    if (!project) return
    if (isTutorial) {
      setTree(TUTORIAL_FILE_TREE)
      setLoading(false)
      return
    }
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
  }, [project?.path, isTutorial])

  const handleContextMenu = useCallback((e: React.MouseEvent, entry: FileTreeEntry | null, parentPath: string) => {
    e.preventDefault()
    e.stopPropagation()
    const rect = sidebarRef.current?.getBoundingClientRect()
    const x = rect ? e.clientX - rect.left : e.clientX
    const y = rect ? e.clientY - rect.top : e.clientY
    setContextMenu({ x, y, entry, parentPath })
  }, [])

  const handleNewFile = useCallback(async (parentPath: string) => {
    setCreating({ parentPath, type: 'file' })
  }, [])

  const handleNewFolder = useCallback(async (parentPath: string) => {
    setCreating({ parentPath, type: 'folder' })
  }, [])

  const handleCreateSubmit = useCallback(async (name: string) => {
    if (!creating || isTutorial) return
    const fullPath = `${creating.parentPath}/${name}`
    const result = creating.type === 'file'
      ? await window.api.createFile(fullPath)
      : await window.api.createFolder(fullPath)
    if (!result.success) {
      console.error('Create failed:', result.error)
    }
    setCreating(null)
  }, [creating, isTutorial])

  const handleRename = useCallback(async (entry: FileTreeEntry, newName: string) => {
    if (isTutorial) return
    const parentDir = dirname(entry.path)
    const newPath = `${parentDir}/${newName}`
    const result = await window.api.renameEntry(entry.path, newPath)
    if (result.success) {
      setTree((prev) => renameInTree(prev, entry.path, newPath, newName))
    } else {
      console.error('Rename failed:', result.error)
    }
    setRenaming(null)
  }, [isTutorial])

  const handleDelete = useCallback(async (entry: FileTreeEntry) => {
    if (isTutorial) return
    const result = await window.api.deleteEntry(entry.path, true)
    if (!result.success) {
      console.error('Delete failed:', result.error)
    }
  }, [isTutorial])

  const handleFileClick = useCallback((filePath: string) => {
    useOrbiterStore.getState().focusModeOpenFile(filePath)
  }, [])

  if (!project) return null

  return (
    <aside ref={sidebarRef} data-tour="focus-sidebar" className="relative flex w-60 min-w-[200px] flex-shrink-0 flex-col border-r border-border bg-surface-card overflow-hidden">
      {/* Header */}
      <div className="flex items-center justify-between border-b border-border p-3">
        <div className="flex items-center gap-2 min-w-0">
          <span className="text-sm flex-shrink-0">&#128193;</span>
          <span className="text-sm font-semibold text-theme-secondary truncate">
            {project.name}
          </span>
        </div>
        <button
          onClick={() => useOrbiterStore.getState().exitFocusMode()}
          title="Exit Focus Mode"
          className="p-1 text-theme-muted hover:text-theme-tertiary hover:bg-border rounded transition flex-shrink-0"
        >
          <svg viewBox="0 0 16 16" fill="none" className="w-3.5 h-3.5" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
            <path d="M4 2H2v4M12 2h2v4M4 14H2v-4M12 14h2v-4" />
          </svg>
        </button>
      </div>

      {/* Toolbar */}
      <div className="flex items-center gap-1 px-2 py-1 border-b border-border-subtle">
        <button
          onClick={() => setCreating({ parentPath: project.path, type: 'file' })}
          title="New File"
          className="px-1.5 py-0.5 text-[10px] text-theme-muted hover:text-theme-tertiary hover:bg-border rounded transition"
        >
          +&#128196;
        </button>
        <button
          onClick={() => setCreating({ parentPath: project.path, type: 'folder' })}
          title="New Folder"
          className="px-1.5 py-0.5 text-[10px] text-theme-muted hover:text-theme-tertiary hover:bg-border rounded transition"
        >
          +&#128193;
        </button>
      </div>

      {/* File tree */}
      <div
        className="flex-1 overflow-y-auto px-2 py-2 text-xs font-mono"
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
              entries={tree}
              depth={0}
              onFileClick={handleFileClick}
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

      {/* Context menu */}
      {contextMenu && (
        <ContextMenu
          menu={contextMenu}
          onClose={() => setContextMenu(null)}
          onNewFile={handleNewFile}
          onNewFolder={handleNewFolder}
          onRename={(entry) => setRenaming(entry)}
          onDelete={handleDelete}
          onOpenPreview={(entry) => {
            useOrbiterStore.getState().openFileInEditor(projectId, entry.path, { preview: true })
          }}
        />
      )}
    </aside>
  )
}
