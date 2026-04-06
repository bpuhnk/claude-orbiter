import { useState, useEffect, useRef } from 'react'
import { createPortal } from 'react-dom'
import type { FileTreeEntry, FsChangeEvent } from '../../../shared/types'

// ─── Helpers ───

export function dirname(p: string): string {
  const i = p.lastIndexOf('/')
  return i > 0 ? p.substring(0, i) : '/'
}

export function sortEntries(entries: FileTreeEntry[]): FileTreeEntry[] {
  return [...entries].sort((a, b) => {
    if (a.isDirectory !== b.isDirectory) return a.isDirectory ? -1 : 1
    return a.name.localeCompare(b.name)
  })
}

export function addToTree(tree: FileTreeEntry[], parentDir: string, newEntry: FileTreeEntry): FileTreeEntry[] {
  return tree.map((entry) => {
    if (entry.path === parentDir && entry.isDirectory) {
      const children = entry.children || []
      if (children.some((c) => c.path === newEntry.path)) return entry
      return { ...entry, children: sortEntries([...children, newEntry]) }
    }
    if (entry.isDirectory && entry.children && parentDir.startsWith(entry.path + '/')) {
      return { ...entry, children: addToTree(entry.children, parentDir, newEntry) }
    }
    return entry
  })
}

export function removeFromTree(tree: FileTreeEntry[], targetPath: string): FileTreeEntry[] {
  return tree
    .filter((entry) => entry.path !== targetPath)
    .map((entry) => {
      if (entry.isDirectory && entry.children) {
        return { ...entry, children: removeFromTree(entry.children, targetPath) }
      }
      return entry
    })
}

export function renameInTree(tree: FileTreeEntry[], oldPath: string, newPath: string, newName: string): FileTreeEntry[] {
  return sortEntries(
    tree.map((entry) => {
      if (entry.path === oldPath) {
        return { ...entry, name: newName, path: newPath }
      }
      if (entry.isDirectory && entry.children) {
        return { ...entry, children: renameInTree(entry.children, oldPath, newPath, newName) }
      }
      return entry
    })
  )
}

export function addToRoot(tree: FileTreeEntry[], rootPath: string, newEntry: FileTreeEntry, parentDir: string): FileTreeEntry[] {
  if (parentDir === rootPath) {
    if (tree.some((c) => c.path === newEntry.path)) return tree
    return sortEntries([...tree, newEntry])
  }
  return addToTree(tree, parentDir, newEntry)
}

export function applyFsChange(tree: FileTreeEntry[], event: FsChangeEvent, showHidden = false): FileTreeEntry[] {
  const parentDir = dirname(event.path)
  const name = event.path.split('/').pop() || ''

  if (name === 'node_modules' || name === '__pycache__') return tree
  if (!showHidden && name.startsWith('.')) return tree

  if (event.type === 'add' || event.type === 'addDir') {
    return addToTree(tree, parentDir, {
      name,
      path: event.path,
      isDirectory: event.type === 'addDir',
      children: event.type === 'addDir' ? [] : undefined
    })
  }

  if (event.type === 'unlink' || event.type === 'unlinkDir') {
    return removeFromTree(tree, event.path)
  }

  return tree
}

// ─── Context Menu ───

export interface ContextMenuState {
  x: number
  y: number
  entry: FileTreeEntry | null
  parentPath: string
}

export function ContextMenu({
  menu,
  onClose,
  onNewFile,
  onNewFolder,
  onRename,
  onDelete,
  onAddToContext,
  onOpenInNewWindow,
  onOpenPreview,
  onServe
}: {
  menu: ContextMenuState
  onClose: () => void
  onNewFile: (parentPath: string) => void
  onNewFolder: (parentPath: string) => void
  onRename: (entry: FileTreeEntry) => void
  onDelete: (entry: FileTreeEntry) => void
  onAddToContext?: (entry: FileTreeEntry) => void
  onOpenInNewWindow?: (entry: FileTreeEntry) => void
  onOpenPreview?: (entry: FileTreeEntry) => void
  onServe?: (entry: FileTreeEntry) => void
}) {
  const ref = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const handler = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) onClose()
    }
    const dismiss = () => onClose()
    document.addEventListener('mousedown', handler, true)
    document.addEventListener('wheel', dismiss, true)
    document.addEventListener('scroll', dismiss, true)
    const keyHandler = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose() }
    document.addEventListener('keydown', keyHandler)
    return () => {
      document.removeEventListener('mousedown', handler, true)
      document.removeEventListener('wheel', dismiss, true)
      document.removeEventListener('scroll', dismiss, true)
      document.removeEventListener('keydown', keyHandler)
    }
  }, [onClose])

  const targetDir = menu.entry?.isDirectory ? menu.entry.path : menu.parentPath

  return createPortal(
    <div
      ref={ref}
      className="fixed z-[100] min-w-[160px] rounded-lg border border-border bg-surface-elevated shadow-xl py-1 text-xs"
      style={{ left: menu.x, top: menu.y }}
    >
      {menu.entry && (
        <>
          {onAddToContext && (
            <button
              onClick={() => { onAddToContext(menu.entry!); onClose() }}
              className="w-full px-3 py-1.5 text-left text-accent hover:bg-accent/10 transition"
            >
              Add to context
            </button>
          )}
          {onOpenInNewWindow && !menu.entry.isDirectory && (
            <button
              onClick={() => { onOpenInNewWindow(menu.entry!); onClose() }}
              className="w-full px-3 py-1.5 text-left text-theme-tertiary hover:bg-border transition"
            >
              Open in new window
            </button>
          )}
          {onOpenPreview && !menu.entry.isDirectory && /\.md$/i.test(menu.entry.name) && (
            <button
              onClick={() => { onOpenPreview(menu.entry!); onClose() }}
              className="w-full px-3 py-1.5 text-left text-theme-tertiary hover:bg-border transition"
            >
              Open Preview
            </button>
          )}
          {onServe && !menu.entry.isDirectory && /\.html?$/i.test(menu.entry.name) && (
            <button
              onClick={() => { onServe(menu.entry!); onClose() }}
              className="w-full px-3 py-1.5 text-left text-accent-info hover:bg-accent-info/10 transition"
            >
              Open with Server
            </button>
          )}
          <div className="my-1 border-t border-border-subtle" />
        </>
      )}
      <button
        onClick={() => { onNewFile(targetDir); onClose() }}
        className="w-full px-3 py-1.5 text-left text-theme-tertiary hover:bg-border transition"
      >
        New File
      </button>
      <button
        onClick={() => { onNewFolder(targetDir); onClose() }}
        className="w-full px-3 py-1.5 text-left text-theme-tertiary hover:bg-border transition"
      >
        New Folder
      </button>
      {menu.entry && (
        <>
          <div className="my-1 border-t border-border-subtle" />
          <button
            onClick={() => { onRename(menu.entry!); onClose() }}
            className="w-full px-3 py-1.5 text-left text-theme-tertiary hover:bg-border transition"
          >
            Rename
          </button>
          <button
            onClick={() => { onDelete(menu.entry!); onClose() }}
            className="w-full px-3 py-1.5 text-left text-status-error hover:bg-red-400/10 transition"
          >
            Delete
          </button>
        </>
      )}
    </div>,
    document.body
  )
}

// ─── Inline Name Input ───

export function InlineInput({
  defaultValue,
  onSubmit,
  onCancel,
  depth
}: {
  defaultValue: string
  onSubmit: (value: string) => void
  onCancel: () => void
  depth: number
}) {
  const inputRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    inputRef.current?.focus()
    inputRef.current?.select()
  }, [])

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Enter') {
      const val = inputRef.current?.value.trim()
      if (val) onSubmit(val)
    } else if (e.key === 'Escape') {
      onCancel()
    }
  }

  return (
    <div className="flex items-center py-[0.125em]" style={{ paddingLeft: `${depth * 0.75 + 0.25}em` }}>
      <input
        ref={inputRef}
        defaultValue={defaultValue}
        onKeyDown={handleKeyDown}
        onBlur={onCancel}
        className="flex-1 bg-border border border-accent rounded px-[0.25em] py-[0.125em] text-[0.75em] text-theme-primary outline-none font-mono"
      />
    </div>
  )
}

// ─── File Tree Components ───

export interface FileTreeProps {
  entries: FileTreeEntry[]
  depth: number
  onFileClick: (filePath: string) => void
  onFolderTerminal?: (folderPath: string) => void
  onContextMenu: (e: React.MouseEvent, entry: FileTreeEntry | null, parentPath: string) => void
  renaming: FileTreeEntry | null
  onRenameSubmit: (entry: FileTreeEntry, newName: string) => void
  onRenameCancel: () => void
  creating: { parentPath: string; type: 'file' | 'folder' } | null
  onCreateSubmit: (name: string) => void
  onCreateCancel: () => void
}

export function FileTree(props: FileTreeProps) {
  const { entries, depth, ...rest } = props
  return (
    <>
      {entries.map((entry) => (
        <FileTreeNode key={entry.path} entry={entry} depth={depth} {...rest} />
      ))}
    </>
  )
}

function FileTreeNode({
  entry,
  depth,
  onFileClick,
  onFolderTerminal,
  onContextMenu,
  renaming,
  onRenameSubmit,
  onRenameCancel,
  creating,
  onCreateSubmit,
  onCreateCancel
}: { entry: FileTreeEntry; depth: number } & Omit<FileTreeProps, 'entries'>) {
  const [open, setOpen] = useState(depth < 1)
  const isRenaming = renaming?.path === entry.path

  if (isRenaming) {
    return (
      <InlineInput
        defaultValue={entry.name}
        onSubmit={(val) => onRenameSubmit(entry, val)}
        onCancel={onRenameCancel}
        depth={depth}
      />
    )
  }

  return (
    <div>
      <div
        className={`group flex items-center gap-[0.25em] py-[0.125em] rounded hover:bg-border-subtle transition cursor-pointer`}
        style={{ paddingLeft: `${depth * 0.75 + 0.25}em` }}
        onClick={entry.isDirectory ? () => setOpen(!open) : () => onFileClick(entry.path)}
        onContextMenu={(e) => onContextMenu(e, entry, dirname(entry.path))}
        onDoubleClick={(e) => {
          e.stopPropagation()
          if (!entry.isDirectory) onFileClick(entry.path)
        }}
      >
        {entry.isDirectory ? (
          <>
            <span className="text-[0.625em] text-theme-muted w-[0.75em] text-center">{open ? '\u25BC' : '\u25B6'}</span>
            <span className="text-status-spawning">&#128193;</span>
          </>
        ) : (
          <>
            <span className="w-[0.75em]" />
            <span className="text-theme-muted">&#128196;</span>
          </>
        )}
        <span className={`truncate ${entry.isDirectory ? 'text-theme-tertiary' : 'text-theme-muted'}`}>
          {entry.name}
        </span>
        {entry.isDirectory && onFolderTerminal && (
          <button
            onClick={(e) => {
              e.stopPropagation()
              onFolderTerminal(entry.path)
            }}
            className="opacity-0 group-hover:opacity-100 ml-auto px-[0.25em] text-[0.625em] text-theme-faint hover:text-accent font-mono transition"
            title="Open terminal here"
          >
            &gt;_
          </button>
        )}
      </div>
      {entry.isDirectory && open && (
        <>
          {creating && creating.parentPath === entry.path && (
            <InlineInput
              defaultValue={creating.type === 'folder' ? 'new-folder' : 'new-file'}
              onSubmit={onCreateSubmit}
              onCancel={onCreateCancel}
              depth={depth + 1}
            />
          )}
          {entry.children && (
            <FileTree
              entries={entry.children}
              depth={depth + 1}
              onFileClick={onFileClick}
              onFolderTerminal={onFolderTerminal}
              onContextMenu={onContextMenu}
              renaming={renaming}
              onRenameSubmit={onRenameSubmit}
              onRenameCancel={onRenameCancel}
              creating={creating}
              onCreateSubmit={onCreateSubmit}
              onCreateCancel={onCreateCancel}
            />
          )}
        </>
      )}
    </div>
  )
}
