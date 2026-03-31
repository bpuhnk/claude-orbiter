import { useState } from 'react'
import { useOrbiterStore } from '../stores/orbiter-store'
import type { PermissionMode } from '../../shared/types'

const MODELS = [
  { value: 'claude-sonnet-4-6', label: 'Claude Sonnet 4.6' },
  { value: 'claude-opus-4-6', label: 'Claude Opus 4.6' },
  { value: 'claude-haiku-4-5-20251001', label: 'Claude Haiku 4.5' },
]

const PERMISSION_MODES = [
  { value: 'default', label: 'Default', description: 'Asks for approval on risky operations' },
  { value: 'acceptEdits', label: 'Accept Edits', description: 'Auto-approves file edits, asks for bash' },
  { value: 'bypassPermissions', label: 'Bypass Permissions', description: 'No approval needed (use in trusted projects)' },
] as const

interface Props {
  onClose: () => void
}

export function OpenProjectDialog({ onClose }: Props) {
  const [dirPath, setDirPath] = useState<string | null>(null)
  const [model, setModel] = useState(MODELS[0].value)
  const [permissionMode, setPermissionMode] = useState<PermissionMode>('bypassPermissions')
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
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60" onClick={onClose}>
      <div
        className="w-[420px] rounded-xl border border-white/10 bg-surface-card p-5 shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <h2 className="text-base font-semibold text-white/90 mb-4">Open Project</h2>

        <div className="mb-4">
          <label className="block text-xs text-white/50 mb-1.5">Project Directory</label>
          <button
            onClick={handleSelectDir}
            className="w-full rounded-md border border-white/10 bg-white/5 px-3 py-2 text-left text-sm text-white/80 hover:bg-white/[0.07] transition"
          >
            {dirPath || 'Select a directory...'}
          </button>
        </div>

        <div className="mb-4">
          <label className="block text-xs text-white/50 mb-1.5">Model</label>
          <select
            value={model}
            onChange={(e) => setModel(e.target.value)}
            className="w-full rounded-md border border-white/10 bg-white/5 px-3 py-2 text-sm text-white/80 outline-none focus:border-accent/50"
          >
            {MODELS.map((m) => (
              <option key={m.value} value={m.value} className="bg-surface-card text-white">
                {m.label}
              </option>
            ))}
          </select>
        </div>

        <div className="mb-6">
          <label className="block text-xs text-white/50 mb-1.5">Permissions</label>
          <select
            value={permissionMode}
            onChange={(e) => setPermissionMode(e.target.value as typeof permissionMode)}
            className="w-full rounded-md border border-white/10 bg-white/5 px-3 py-2 text-sm text-white/80 outline-none focus:border-accent/50"
          >
            {PERMISSION_MODES.map((m) => (
              <option key={m.value} value={m.value} className="bg-surface-card text-white">
                {m.label}
              </option>
            ))}
          </select>
          <p className="mt-1 text-[10px] text-white/30">
            {PERMISSION_MODES.find((m) => m.value === permissionMode)?.description}
          </p>
        </div>

        <div className="flex justify-end gap-2">
          <button
            onClick={onClose}
            className="rounded-md px-4 py-2 text-sm text-white/50 hover:text-white/80 hover:bg-white/5 transition"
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
