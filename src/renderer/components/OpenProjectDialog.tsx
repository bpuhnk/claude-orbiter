import { useState } from 'react'
import { useOrbiterStore } from '../stores/orbiter-store'
import { useSettingsStore } from '../stores/settings-store'
import { CLAUDE_MODELS, PERMISSION_MODES } from '../lib/constants'
import type { PermissionMode } from '../../shared/types'

interface Props {
  onClose: () => void
}

export function OpenProjectDialog({ onClose }: Props) {
  const [dirPath, setDirPath] = useState<string | null>(null)
  const claudeDefaults = useSettingsStore((s) => s.claude)
  const [model, setModel] = useState(claudeDefaults.defaultModel)
  const [permissionMode, setPermissionMode] = useState<PermissionMode>(claudeDefaults.defaultPermissionMode)
  const openProject = useOrbiterStore((s) => s.openProject)

  const handleSelectDir = async () => {
    const selected = await window.api.selectDirectory()
    if (selected) setDirPath(selected)
  }

  const handleOpen = () => {
    if (!dirPath) return
    openProject(dirPath, model, permissionMode)
    onClose()
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-[var(--surface-overlay)]" onClick={onClose}>
      <div
        className="w-[420px] rounded-xl border border-border bg-surface-card p-5 shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <h2 className="text-base font-semibold text-theme-primary mb-4">Open Project</h2>

        <div className="mb-4">
          <label className="block text-xs text-theme-muted mb-1.5">Project Directory</label>
          <button
            onClick={handleSelectDir}
            className="w-full rounded-md border border-border bg-border-subtle px-3 py-2 text-left text-sm text-theme-secondary hover:bg-border-subtle transition"
          >
            {dirPath || 'Select a directory...'}
          </button>
        </div>

        <div className="mb-4">
          <label className="block text-xs text-theme-muted mb-1.5">Model</label>
          <select
            value={model}
            onChange={(e) => setModel(e.target.value)}
            className="w-full rounded-md border border-border bg-border-subtle px-3 py-2 text-sm text-theme-secondary outline-none focus:border-accent"
          >
            {CLAUDE_MODELS.map((m) => (
              <option key={m.value} value={m.value} className="bg-neutral-800 text-neutral-100">
                {m.label}
              </option>
            ))}
          </select>
        </div>

        <div className="mb-6">
          <label className="block text-xs text-theme-muted mb-1.5">Permissions</label>
          <select
            value={permissionMode}
            onChange={(e) => setPermissionMode(e.target.value as typeof permissionMode)}
            className="w-full rounded-md border border-border bg-border-subtle px-3 py-2 text-sm text-theme-secondary outline-none focus:border-accent"
          >
            {PERMISSION_MODES.map((m) => (
              <option key={m.value} value={m.value} className="bg-neutral-800 text-neutral-100">
                {m.label}
              </option>
            ))}
          </select>
          <p className="mt-1 text-[10px] text-theme-muted">
            {PERMISSION_MODES.find((m) => m.value === permissionMode)?.description}
          </p>
        </div>

        <div className="flex justify-end gap-2">
          <button
            onClick={onClose}
            className="rounded-md px-4 py-2 text-sm text-theme-muted hover:text-theme-secondary hover:bg-border-subtle transition"
          >
            Cancel
          </button>
          <button
            onClick={handleOpen}
            disabled={!dirPath}
            className="rounded-md bg-accent px-4 py-2 text-sm font-medium text-white transition hover:bg-accent/80 disabled:opacity-30"
          >
            Open
          </button>
        </div>
      </div>
    </div>
  )
}
