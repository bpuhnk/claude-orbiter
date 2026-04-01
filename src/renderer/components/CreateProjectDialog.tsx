import { useState, useEffect, useCallback } from 'react'
import { useOrbiterStore } from '../stores/orbiter-store'
import { useSettingsStore } from '../stores/settings-store'
import { CLAUDE_MODELS, PERMISSION_MODES } from '../lib/constants'
import { PROJECT_TEMPLATES, PACKAGE_MANAGERS, type TemplateId, type PackageManager } from '../lib/project-templates'
import type { PermissionMode } from '../../shared/types'

function sanitizeProjectName(input: string): string {
  return input.trim()
    .replace(/\s+/g, '-')
    .replace(/[\/\\:*?"<>|]/g, '')
    .replace(/^\.+/, '')
    .replace(/-+/g, '-')
    .toLowerCase()
}

interface Props {
  onClose: () => void
}

export function CreateProjectDialog({ onClose }: Props) {
  const claudeDefaults = useSettingsStore.getState().claude
  const [projectName, setProjectName] = useState('')
  const [destination, setDestination] = useState<string | null>(null)
  const [model, setModel] = useState(claudeDefaults.defaultModel)
  const [permissionMode, setPermissionMode] = useState<PermissionMode>(claudeDefaults.defaultPermissionMode)
  const [templateId, setTemplateId] = useState<TemplateId>('empty')
  const [packageManager, setPackageManager] = useState<PackageManager>('npm')
  const [gitInit, setGitInit] = useState(true)
  const [spawnTerminal, setSpawnTerminal] = useState(true)
  const [initialPrompt, setInitialPrompt] = useState('')
  const [claudeTemplateId, setClaudeTemplateId] = useState<string>(claudeDefaults.defaultTemplateId || '')
  const [isCreating, setIsCreating] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [collision, setCollision] = useState(false)

  const sanitized = sanitizeProjectName(projectName)
  const template = PROJECT_TEMPLATES.find((t) => t.id === templateId)!
  const fullPath = destination && sanitized ? `${destination}/${sanitized}` : null

  // Check for directory collision
  useEffect(() => {
    if (!fullPath) { setCollision(false); return }
    let cancelled = false
    window.api.stat(fullPath).then((result) => {
      if (!cancelled) setCollision(result.exists)
    })
    return () => { cancelled = true }
  }, [fullPath])

  const handleSelectDir = useCallback(async () => {
    const dir = await window.api.selectDirectory()
    if (dir) setDestination(dir)
  }, [])

  const handleOpenExisting = useCallback(() => {
    if (!fullPath) return
    useOrbiterStore.getState().openProject(fullPath, model, permissionMode)
    onClose()
  }, [fullPath, model, permissionMode, onClose])

  const handleCreate = useCallback(async () => {
    if (!sanitized) { setError('Project name is required'); return }
    if (!destination) { setError('Select a destination directory'); return }
    if (collision) { setError('Directory already exists'); return }

    setIsCreating(true)
    setError(null)

    try {
      await useOrbiterStore.getState().createProject({
        name: sanitized,
        destination,
        model,
        permissionMode,
        templateId,
        packageManager,
        gitInit,
        initialPrompt: initialPrompt.trim() || undefined,
        spawnTerminal,
      })

      // Inject CLAUDE.md template if selected
      if (claudeTemplateId) {
        const allTemplates = useSettingsStore.getState().claude.claudeTemplates || []
        const selected = allTemplates.find((t) => t.id === claudeTemplateId)
        if (selected && selected.content) {
          const projectPath = `${destination}/${sanitized}`
          await window.api.writeFile(`${projectPath}/CLAUDE.md`, selected.content)
        }
      }

      onClose()
    } catch (err: any) {
      setError(err.message || 'Failed to create project')
    } finally {
      setIsCreating(false)
    }
  }, [sanitized, destination, collision, model, permissionMode, templateId, packageManager, gitInit, initialPrompt, spawnTerminal, onClose])

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center" style={{ backgroundColor: 'var(--surface-overlay)' }} onClick={onClose}>
      <div
        className="w-[480px] max-h-[85vh] overflow-y-auto rounded-xl border border-border bg-surface-card p-6 shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <h2 className="text-lg font-semibold text-theme-primary mb-5">Create New Project</h2>

        {/* Project Name */}
        <div className="mb-4">
          <label className="block text-xs text-theme-muted mb-1.5">Project Name</label>
          <input
            type="text"
            value={projectName}
            onChange={(e) => { setProjectName(e.target.value); setError(null) }}
            placeholder="my-awesome-project"
            className="w-full rounded-lg border border-border bg-border-subtle px-3 py-2 text-sm text-theme-primary placeholder-theme-faint outline-none focus:border-accent"
            autoFocus
          />
          {projectName && sanitized !== projectName.trim().toLowerCase() && (
            <p className="mt-1 text-[10px] text-theme-muted">Will be created as: <span className="text-theme-muted">{sanitized}</span></p>
          )}
        </div>

        {/* Destination */}
        <div className="mb-4">
          <label className="block text-xs text-theme-muted mb-1.5">Destination</label>
          <button
            onClick={handleSelectDir}
            className="w-full rounded-lg border border-border bg-border-subtle px-3 py-2 text-left text-sm text-theme-tertiary hover:bg-border transition"
          >
            {destination || 'Select directory...'}
          </button>
          {fullPath && (
            <p className="mt-1 text-[10px] text-theme-muted truncate">
              {fullPath}
            </p>
          )}
          {collision && (
            <div className="mt-1.5 flex items-center gap-2">
              <span className="text-[10px] text-yellow-400">Directory already exists</span>
              <button
                onClick={handleOpenExisting}
                className="text-[10px] text-accent hover:text-accent transition underline"
              >
                Open existing
              </button>
            </div>
          )}
        </div>

        {/* Template */}
        <div className="mb-4">
          <label className="block text-xs text-theme-muted mb-1.5">Template</label>
          <div className="flex gap-1.5 flex-wrap">
            {PROJECT_TEMPLATES.map((t) => (
              <button
                key={t.id}
                onClick={() => setTemplateId(t.id)}
                className={`rounded-lg px-3 py-1.5 text-xs transition ${
                  templateId === t.id
                    ? 'bg-accent-subtle text-accent border border-accent'
                    : 'bg-border-subtle text-theme-muted border border-border hover:bg-border'
                }`}
              >
                {t.label}
              </button>
            ))}
          </div>
        </div>

        {/* Package Manager */}
        {template.showPackageManager && (
          <div className="mb-4">
            <label className="block text-xs text-theme-muted mb-1.5">Package Manager</label>
            <div className="flex gap-1.5">
              {PACKAGE_MANAGERS.map((pm) => (
                <button
                  key={pm.value}
                  onClick={() => setPackageManager(pm.value)}
                  className={`rounded-lg px-3 py-1.5 text-xs font-mono transition ${
                    packageManager === pm.value
                      ? 'bg-accent-subtle text-accent border border-accent'
                      : 'bg-border-subtle text-theme-muted border border-border hover:bg-border'
                  }`}
                >
                  {pm.label}
                </button>
              ))}
            </div>
          </div>
        )}

        {/* Model */}
        <div className="mb-4">
          <label className="block text-xs text-theme-muted mb-1.5">Model</label>
          <select
            value={model}
            onChange={(e) => setModel(e.target.value)}
            className="w-full rounded-lg border border-border bg-border-subtle px-3 py-2 text-sm text-theme-primary outline-none focus:border-accent"
          >
            {CLAUDE_MODELS.map((m) => (
              <option key={m.value} value={m.value} className="bg-surface-card text-theme-primary">{m.label}</option>
            ))}
          </select>
        </div>

        {/* Permissions */}
        <div className="mb-4">
          <label className="block text-xs text-theme-muted mb-1.5">Permissions</label>
          <select
            value={permissionMode}
            onChange={(e) => setPermissionMode(e.target.value as PermissionMode)}
            className="w-full rounded-lg border border-border bg-border-subtle px-3 py-2 text-sm text-theme-primary outline-none focus:border-accent"
          >
            {PERMISSION_MODES.map((m) => (
              <option key={m.value} value={m.value} className="bg-surface-card text-theme-primary">{m.label} — {m.description}</option>
            ))}
          </select>
        </div>

        {/* CLAUDE.md Template */}
        {(claudeDefaults.claudeTemplates?.length > 0) && (
          <div className="mb-4">
            <label className="block text-xs text-theme-muted mb-1.5">CLAUDE.md Template</label>
            <select
              value={claudeTemplateId}
              onChange={(e) => setClaudeTemplateId(e.target.value)}
              className="w-full rounded-lg border border-border bg-border-subtle px-3 py-2 text-sm text-theme-primary outline-none focus:border-accent"
            >
              <option value="" className="bg-surface-card text-theme-primary">None — no CLAUDE.md</option>
              {(claudeDefaults.claudeTemplates || []).map((t) => (
                <option key={t.id} value={t.id} className="bg-surface-card text-theme-primary">{t.name}</option>
              ))}
            </select>
            <p className="mt-1 text-[10px] text-theme-faint">Injects a CLAUDE.md file into the new project</p>
          </div>
        )}

        {/* Checkboxes */}
        <div className="mb-4 flex flex-col gap-2">
          <label className="flex items-center gap-2 text-xs text-theme-secondary cursor-pointer">
            <input
              type="checkbox"
              checked={gitInit}
              onChange={(e) => setGitInit(e.target.checked)}
              className="rounded border-border bg-border-subtle text-accent focus:ring-accent"
            />
            Initialize git repository
          </label>
          <label className="flex items-center gap-2 text-xs text-theme-secondary cursor-pointer">
            <input
              type="checkbox"
              checked={spawnTerminal}
              onChange={(e) => setSpawnTerminal(e.target.checked)}
              className="rounded border-border bg-border-subtle text-accent focus:ring-accent"
            />
            Open terminal card
          </label>
        </div>

        {/* Initial Prompt */}
        <div className="mb-5">
          <label className="block text-xs text-theme-muted mb-1.5">Initial Prompt <span className="text-theme-faint">(optional)</span></label>
          <textarea
            value={initialPrompt}
            onChange={(e) => setInitialPrompt(e.target.value)}
            placeholder="e.g. Set up a REST API with Express and TypeScript..."
            rows={3}
            className="w-full rounded-lg border border-border bg-border-subtle px-3 py-2 text-xs text-theme-primary placeholder-theme-faint outline-none focus:border-accent resize-none leading-relaxed"
          />
        </div>

        {/* Error */}
        {error && (
          <p className="mb-4 text-xs text-red-400">{error}</p>
        )}

        {/* Actions */}
        <div className="flex justify-end gap-3">
          <button
            onClick={onClose}
            className="rounded-lg px-4 py-2 text-sm text-theme-muted hover:text-theme-secondary transition"
          >
            Cancel
          </button>
          <button
            onClick={handleCreate}
            disabled={isCreating || !sanitized || !destination || collision}
            className="rounded-lg bg-accent px-5 py-2 text-sm font-medium text-white transition hover:bg-accent/80 disabled:opacity-30 disabled:cursor-not-allowed"
          >
            {isCreating ? 'Creating...' : 'Create'}
          </button>
        </div>
      </div>
    </div>
  )
}
