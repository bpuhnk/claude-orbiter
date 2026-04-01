import { useEffect, useState, useCallback } from 'react'
import { Canvas } from './components/Layout/Canvas'
import { Sidebar } from './components/Layout/Sidebar'
import { StatusBar } from './components/Layout/StatusBar'
import { FocusModeOverlay } from './components/Layout/FocusModeOverlay'
import { WelcomeModal } from './components/Tutorial/WelcomeModal'
import { TutorialOverlay } from './components/Tutorial/TutorialOverlay'
import { CommandPalette } from './components/CommandPalette/CommandPalette'
import { SettingsContent } from './components/Settings/SettingsContent'
import { CostDashboard } from './components/CostDashboard'
import { initializeIpcListeners, useOrbiterStore } from './stores/orbiter-store'
import { useSettingsStore } from './stores/settings-store'

function buildSessionData(state: ReturnType<typeof useOrbiterStore.getState>): import('../shared/types').SessionData | null {
  const cards = Object.values(state.cards).filter((c) => !c.isTutorial)
  const projects = Object.values(state.projects).filter((p) => !p.isTutorial)
  if (cards.length === 0 && projects.length === 0) return null

  return {
    version: 1,
    name: state.sessionName || 'autosave',
    savedAt: Date.now(),
    cards: cards.map((c) => ({
      id: c.id, sessionId: c.sessionId, parentCardId: c.parentCardId,
      parentToolUseId: c.parentToolUseId, taskId: c.taskId, status: c.status,
      model: c.model, cwd: c.cwd, label: c.label, messages: c.messages,
      costUsd: c.costUsd, tokenUsage: c.tokenUsage, startedAt: c.startedAt,
      completedAt: c.completedAt, childCardIds: c.childCardIds,
      contextFiles: c.contextFiles, pinnedFiles: c.pinnedFiles,
      planMode: c.planMode, position: c.position, size: c.size,
      permissionMode: c.permissionMode, allowedTools: c.allowedTools,
    })),
    projects: projects.map((p) => ({
      id: p.id, name: p.name, path: p.path, position: p.position, size: p.size,
      docked: p.docked, dockedChildOffsets: p.dockedChildOffsets,
    })),
    terminals: Object.values(state.terminals).map((t) => ({
      id: t.id, cwd: t.cwd, shell: t.shell, model: t.model, label: t.label,
      parentProjectId: t.parentProjectId, position: t.position, size: t.size,
    })),
    connections: state.connections,
    globalFontScale: state.globalFontScale,
    fontScales: state.fontScales,
    activeThemeName: state.activeThemeName,
  }
}

function RecoveryBanner({ savedAt, onRestore, onDismiss }: {
  savedAt: number
  onRestore: () => void
  onDismiss: () => void
}) {
  const timeAgo = Math.round((Date.now() - savedAt) / 60_000)
  const label = timeAgo < 1 ? 'just now' : timeAgo < 60 ? `${timeAgo}m ago` : `${Math.round(timeAgo / 60)}h ago`

  return (
    <div className="fixed top-0 left-0 right-0 z-[200] flex items-center justify-center bg-amber-500/90 px-4 py-2 shadow-lg">
      <span className="text-sm text-black font-medium mr-3">
        Auto-saved session found ({label}). Restore it?
      </span>
      <button
        onClick={onRestore}
        className="rounded bg-black/20 px-3 py-1 text-xs text-black font-semibold hover:bg-black/30 transition mr-2"
      >
        Restore
      </button>
      <button
        onClick={onDismiss}
        className="rounded px-3 py-1 text-xs text-black/70 hover:text-black transition"
      >
        Start Fresh
      </button>
    </div>
  )
}

export default function App() {
  const [paletteOpen, setPaletteOpen] = useState(false)
  const [costDashboardOpen, setCostDashboardOpen] = useState(false)
  const [showRecovery, setShowRecovery] = useState(false)
  const [recoverySavedAt, setRecoverySavedAt] = useState(0)

  const closePalette = useCallback(() => setPaletteOpen(false), [])

  useEffect(() => {
    initializeIpcListeners()
    useSettingsStore.getState().initialize()

    // Save session on window close
    const handleBeforeUnload = () => {
      useOrbiterStore.getState().saveSession()
    }
    window.addEventListener('beforeunload', handleBeforeUnload)

    const handleCostDashboard = () => setCostDashboardOpen(true)
    window.addEventListener('orbiter:cost-dashboard', handleCostDashboard)

    // Auto-save: respond to main process requests for session data
    const cleanupAutoSave = window.api.autoSave.onRequest(() => {
      const state = useOrbiterStore.getState()
      const data = buildSessionData(state)
      if (data) window.api.autoSave.save(data)
    })

    // Auto-save on window blur / visibility change
    const handleBlur = () => {
      const state = useOrbiterStore.getState()
      const data = buildSessionData(state)
      if (data) window.api.autoSave.save(data)
    }
    window.addEventListener('blur', handleBlur)
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) handleBlur()
    })

    // Check for auto-save recovery on startup
    window.api.autoSave.checkRecovery().then((result) => {
      if (result.available && result.savedAt) {
        setRecoverySavedAt(result.savedAt)
        setShowRecovery(true)
      }
    })

    return () => {
      window.removeEventListener('beforeunload', handleBeforeUnload)
      window.removeEventListener('orbiter:cost-dashboard', handleCostDashboard)
      window.removeEventListener('blur', handleBlur)
      cleanupAutoSave()
    }
  }, [])

  // Global keyboard shortcut: Cmd+Shift+P or Ctrl+Shift+P
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      // Don't intercept when typing in inputs (unless it's our shortcut)
      if ((e.metaKey || e.ctrlKey) && e.shiftKey && (e.key === 'p' || e.key === 'P')) {
        e.preventDefault()
        setPaletteOpen((prev) => !prev)
        return
      }
      // Also support Cmd+K / Ctrl+K
      if ((e.metaKey || e.ctrlKey) && e.key === 'k' && !e.shiftKey) {
        e.preventDefault()
        setPaletteOpen((prev) => !prev)
      }
      // Cmd+, / Ctrl+, — toggle settings
      if ((e.metaKey || e.ctrlKey) && e.key === ',') {
        e.preventDefault()
        const store = useOrbiterStore.getState()
        if (store.settingsModeActive) store.exitSettings()
        else store.enterSettings()
      }
      // Check if user is typing in an input
      const tag = (e.target as HTMLElement)?.tagName
      const inInput = tag === 'INPUT' || tag === 'TEXTAREA'

      // Ctrl+Shift combos work everywhere (even in inputs)
      if ((e.metaKey || e.ctrlKey) && e.shiftKey) {
        // Ctrl+Shift+N — Create Project
        if (e.key === 'n' || e.key === 'N') {
          e.preventDefault()
          window.dispatchEvent(new CustomEvent('orbiter:create-project-dialog'))
          return
        }
        // Ctrl+Shift+F — Toggle Focus Mode
        if (e.key === 'f' || e.key === 'F') {
          e.preventDefault()
          const store = useOrbiterStore.getState()
          if (store.focusModeProjectId) {
            store.exitFocusMode()
          } else {
            // Focus the first project
            const projects = Object.values(store.projects).filter((p) => !p.isTutorial)
            if (projects.length > 0) store.enterFocusMode(projects[0].id)
          }
          return
        }
      }

      // Plain Ctrl+ combos — suppressed when in text inputs
      if ((e.metaKey || e.ctrlKey) && !e.shiftKey && !inInput) {
        // Ctrl+N — New Claude
        if (e.key === 'n') {
          e.preventDefault()
          window.api.spawnClaude({ cwd: '~' })
          return
        }
        // Ctrl+O — Open Project
        if (e.key === 'o') {
          e.preventDefault()
          window.dispatchEvent(new CustomEvent('orbiter:open-project-dialog'))
          return
        }
      }

      // Zoom: Ctrl+= / Ctrl+- / Ctrl+0
      if ((e.metaKey || e.ctrlKey) && (e.key === '=' || e.key === '+')) {
        e.preventDefault()
        const current = window.api.getZoomFactor()
        window.api.setZoomFactor(Math.min(current + 0.1, 3))
      }
      if ((e.metaKey || e.ctrlKey) && e.key === '-') {
        e.preventDefault()
        const current = window.api.getZoomFactor()
        window.api.setZoomFactor(Math.max(current - 0.1, 0.5))
      }
      if ((e.metaKey || e.ctrlKey) && e.key === '0') {
        e.preventDefault()
        window.api.setZoomFactor(1)
      }
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [])

  return (
    <div className="flex h-screen w-screen flex-col">
      <div className="flex flex-1 overflow-hidden">
        <Sidebar />
        <div className="relative flex-1">
          <div aria-hidden="true">
            <Canvas />
          </div>
          <FocusModeOverlay />
          <SettingsContent />
          {/* Screen reader live region for status announcements */}
          <div aria-live="polite" aria-atomic="true" className="sr-only" id="orbiter-status-announce" />
        </div>
      </div>
      <StatusBar />
      <WelcomeModal />
      <TutorialOverlay />
      <CommandPalette open={paletteOpen} onClose={closePalette} />
      {costDashboardOpen && <CostDashboard onClose={() => setCostDashboardOpen(false)} />}
      {showRecovery && (
        <RecoveryBanner
          savedAt={recoverySavedAt}
          onRestore={async () => {
            const result = await window.api.autoSave.load()
            if (result.success && result.data) {
              await useOrbiterStore.getState().restoreSession('__autosave__')
            }
            setShowRecovery(false)
          }}
          onDismiss={() => setShowRecovery(false)}
        />
      )}
    </div>
  )
}
