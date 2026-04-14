// ─── Project Settings Modal ───
// Settings + manage exports panel for ProjectCard.
// Accessed via gear icon in project toolbar.

import { useState, useEffect, useCallback } from 'react'
import { createPortal } from 'react-dom'
import { useOrbiterStore } from '../../stores/orbiter-store'
import { listExportedFiles, deleteExportedFiles } from '../../lib/markdown-export'

interface ProjectSettingsModalProps {
  projectId: string
  onClose: () => void
}

export function ProjectSettingsModal({ projectId, onClose }: ProjectSettingsModalProps) {
  const project = useOrbiterStore((s) => s.projects[projectId])
  const setExportPath = useOrbiterStore((s) => s.setProjectExportPath)
  const [tab, setTab] = useState<'settings' | 'exports'>('settings')

  if (!project) return null

  return createPortal(
    <div
      className="fixed inset-0 z-[300] flex items-center justify-center bg-black/50"
      onClick={(e) => { if (e.target === e.currentTarget) onClose() }}
    >
      <div className="w-[520px] max-h-[70vh] flex flex-col rounded-xl border border-border bg-surface-card shadow-2xl shadow-black/40">
        {/* Header */}
        <div className="flex items-center justify-between px-4 py-3 border-b border-border">
          <div className="flex items-center gap-3">
            <span className="text-sm">&#128193;</span>
            <span className="text-sm font-semibold text-theme-primary">{project.name}</span>
            <span className="text-xs text-theme-faint">Settings</span>
          </div>
          <button
            onClick={onClose}
            className="p-1 text-theme-faint hover:text-theme-muted rounded transition"
          >
            <svg viewBox="0 0 16 16" fill="none" className="w-4 h-4" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
              <path d="M4 4l8 8M12 4l-8 8" />
            </svg>
          </button>
        </div>

        {/* Tabs */}
        <div className="flex border-b border-border-subtle px-4">
          <button
            onClick={() => setTab('settings')}
            className={`px-3 py-2 text-xs font-medium border-b-2 transition ${
              tab === 'settings'
                ? 'border-accent text-accent'
                : 'border-transparent text-theme-muted hover:text-theme-secondary'
            }`}
          >
            Export Settings
          </button>
          <button
            onClick={() => setTab('exports')}
            className={`px-3 py-2 text-xs font-medium border-b-2 transition ${
              tab === 'exports'
                ? 'border-accent text-accent'
                : 'border-transparent text-theme-muted hover:text-theme-secondary'
            }`}
          >
            Manage Exports
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-4">
          {tab === 'settings' ? (
            <ExportSettings projectId={projectId} project={project} setExportPath={setExportPath} />
          ) : (
            <ManageExports exportPath={project.exportPath} />
          )}
        </div>
      </div>
    </div>,
    document.body
  )
}

// ─── Export Settings Tab ───

function ExportSettings({
  projectId,
  project,
  setExportPath,
}: {
  projectId: string
  project: { exportPath?: string; path: string }
  setExportPath: (id: string, path: string | undefined) => void
}) {
  const [path, setPath] = useState(project.exportPath || '')
  const [status, setStatus] = useState<'idle' | 'valid' | 'invalid' | 'checking'>('idle')
  const [warning, setWarning] = useState<string | null>(null)

  useEffect(() => {
    setPath(project.exportPath || '')
    setStatus(project.exportPath ? 'valid' : 'idle')
  }, [project.exportPath])

  const handleBrowse = async () => {
    const selected = await window.api.selectDirectory()
    if (selected) {
      setPath(selected)
      await validatePath(selected)
    }
  }

  const validatePath = async (p: string) => {
    if (!p.trim()) {
      setStatus('idle')
      setWarning(null)
      return
    }
    setStatus('checking')
    setWarning(null)

    try {
      // Check if path exists or can be created
      const stat = await window.api.stat(p)
      if (stat.exists) {
        if (!stat.isDirectory) {
          setStatus('invalid')
          setWarning('Path exists but is not a directory')
          return
        }
      } else {
        const result = await window.api.createFolder(p)
        if (!result.success) {
          setStatus('invalid')
          setWarning(`Cannot create directory: ${result.error}`)
          return
        }
      }

      // Warn if inside a git repo
      const gitCheck = await window.api.stat(`${p}/.git`)
      if (gitCheck.exists) {
        setWarning('This path is inside a git repository. Export files will be tracked by git.')
      }

      // Warn if same as project path
      if (p === project.path || p.startsWith(project.path + '/')) {
        setWarning('Export path is inside your project directory. Consider using a separate location.')
      }

      setStatus('valid')
    } catch {
      setStatus('invalid')
      setWarning('Failed to validate path')
    }
  }

  const handleSave = () => {
    const trimmed = path.trim()
    setExportPath(projectId, trimmed || undefined)
  }

  const handleClear = () => {
    setPath('')
    setStatus('idle')
    setWarning(null)
    setExportPath(projectId, undefined)
  }

  return (
    <div className="space-y-4">
      <div>
        <label className="block text-xs font-medium text-theme-secondary mb-1.5">
          Markdown export path
        </label>
        <p className="text-[10px] text-theme-faint mb-2">
          When agent cards are cleaned up, Orbiter exports structured markdown files to this directory.
          Compatible with Obsidian, Dataview, or any markdown-based knowledge base.
        </p>
        <div className="flex gap-2">
          <input
            type="text"
            value={path}
            onChange={(e) => setPath(e.target.value)}
            onBlur={() => validatePath(path)}
            placeholder="No export path set (disabled)"
            className="flex-1 px-2.5 py-1.5 text-xs bg-surface border border-border rounded text-theme-secondary placeholder:text-theme-faint outline-none focus:border-accent transition font-mono"
          />
          <button
            onClick={handleBrowse}
            className="px-3 py-1.5 text-xs bg-surface border border-border rounded text-theme-secondary hover:text-theme-primary hover:border-border-subtle transition"
          >
            Browse
          </button>
        </div>

        {warning && (
          <p className="mt-1.5 text-[10px] text-amber-400 flex items-center gap-1">
            <span>&#9888;</span>
            {warning}
          </p>
        )}

        {status === 'invalid' && !warning && (
          <p className="mt-1.5 text-[10px] text-status-error">Invalid path</p>
        )}
      </div>

      <div className="flex items-center gap-2">
        <button
          onClick={handleSave}
          disabled={status === 'invalid' || status === 'checking'}
          className="px-3 py-1.5 text-xs font-medium rounded bg-accent text-white hover:bg-accent/90 disabled:opacity-50 disabled:cursor-not-allowed transition"
        >
          {path.trim() ? 'Save' : 'Disable Export'}
        </button>
        {project.exportPath && (
          <button
            onClick={handleClear}
            className="px-3 py-1.5 text-xs text-theme-muted hover:text-status-error transition"
          >
            Clear
          </button>
        )}
        {project.exportPath && (
          <span className="ml-auto text-[10px] text-emerald-400 flex items-center gap-1">
            <span>{'\u2713'}</span>
            Export enabled
          </span>
        )}
      </div>

      <div className="border-t border-border-subtle pt-3">
        <h3 className="text-[10px] font-semibold text-theme-faint uppercase tracking-wide mb-2">What gets exported</h3>
        <ul className="space-y-1 text-[10px] text-theme-muted">
          <li>YAML frontmatter with cost, model, tokens, timestamps, and linking metadata</li>
          <li>Original task prompt and execution history</li>
          <li>File diffs (git or snapshot-based)</li>
          <li>Result summary and error context</li>
          <li>Schema reference doc (orbiter-schema.md) on first export</li>
        </ul>
      </div>
    </div>
  )
}

// ─── Manage Exports Tab ───

interface ExportedFile {
  name: string
  path: string
  created: string
  status: string
  model: string
  cost: number
}

function ManageExports({ exportPath }: { exportPath?: string }) {
  const [files, setFiles] = useState<ExportedFile[]>([])
  const [loading, setLoading] = useState(false)
  const [selected, setSelected] = useState<Set<string>>(new Set())
  const [deleting, setDeleting] = useState(false)

  const refresh = useCallback(async () => {
    if (!exportPath) return
    setLoading(true)
    try {
      const result = await listExportedFiles(exportPath)
      setFiles(result)
    } catch {
      setFiles([])
    }
    setLoading(false)
  }, [exportPath])

  useEffect(() => { refresh() }, [refresh])

  const handleDelete = async () => {
    if (selected.size === 0) return
    setDeleting(true)
    const paths = files.filter((f) => selected.has(f.path)).map((f) => f.path)
    await deleteExportedFiles(paths)
    setSelected(new Set())
    await refresh()
    setDeleting(false)
  }

  const toggleAll = () => {
    if (selected.size === files.length) {
      setSelected(new Set())
    } else {
      setSelected(new Set(files.map((f) => f.path)))
    }
  }

  if (!exportPath) {
    return (
      <div className="flex flex-col items-center justify-center py-8 text-theme-faint">
        <p className="text-xs">No export path configured.</p>
        <p className="text-[10px] mt-1">Set an export path in the Settings tab to start exporting.</p>
      </div>
    )
  }

  if (loading) {
    return (
      <div className="flex items-center justify-center py-8 text-theme-faint text-xs">
        Loading exports...
      </div>
    )
  }

  if (files.length === 0) {
    return (
      <div className="flex flex-col items-center justify-center py-8 text-theme-faint">
        <p className="text-xs">No exported files found.</p>
        <p className="text-[10px] mt-1">Files will appear here after agent cards are cleaned up.</p>
      </div>
    )
  }

  return (
    <div className="space-y-3">
      {/* Toolbar */}
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2">
          <button
            onClick={toggleAll}
            className="text-[10px] text-theme-muted hover:text-theme-secondary transition"
          >
            {selected.size === files.length ? 'Deselect all' : 'Select all'}
          </button>
          <span className="text-[10px] text-theme-faint">
            {files.length} file{files.length !== 1 ? 's' : ''}
          </span>
        </div>
        {selected.size > 0 && (
          <button
            onClick={handleDelete}
            disabled={deleting}
            className="px-2 py-1 text-[10px] text-status-error hover:bg-status-error/10 rounded transition disabled:opacity-50"
          >
            {deleting ? 'Deleting...' : `Delete ${selected.size} selected`}
          </button>
        )}
      </div>

      {/* File list */}
      <div className="space-y-1 max-h-[300px] overflow-y-auto">
        {files.map((file) => (
          <label
            key={file.path}
            className={`flex items-center gap-2 px-2 py-1.5 rounded text-xs cursor-pointer transition ${
              selected.has(file.path) ? 'bg-accent/10' : 'hover:bg-border-subtle/50'
            }`}
          >
            <input
              type="checkbox"
              checked={selected.has(file.path)}
              onChange={() => {
                const next = new Set(selected)
                if (next.has(file.path)) {
                  next.delete(file.path)
                } else {
                  next.add(file.path)
                }
                setSelected(next)
              }}
              className="rounded border-border text-accent focus:ring-accent"
            />
            <div className="flex-1 min-w-0">
              <div className="text-theme-secondary truncate font-mono text-[10px]">{file.name}</div>
              <div className="flex items-center gap-2 text-[9px] text-theme-faint mt-0.5">
                <span className={file.status === 'completed' ? 'text-emerald-400' : file.status === 'error' ? 'text-status-error' : ''}>
                  {file.status}
                </span>
                <span>{file.model}</span>
                {file.cost > 0 && <span>${file.cost.toFixed(4)}</span>}
                <span>{file.created.split('T')[0]}</span>
              </div>
            </div>
          </label>
        ))}
      </div>

      <div className="pt-2 border-t border-border-subtle">
        <p className="text-[9px] text-theme-faint">
          Only files with <code className="bg-surface px-1 rounded">source: orbiter</code> frontmatter are shown.
          Orbiter will never touch files it didn't create.
        </p>
      </div>
    </div>
  )
}
