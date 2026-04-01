import { useEffect, useState, useCallback } from 'react'
import { Canvas } from './components/Layout/Canvas'
import { Sidebar } from './components/Layout/Sidebar'
import { StatusBar } from './components/Layout/StatusBar'
import { FocusModeOverlay } from './components/Layout/FocusModeOverlay'
import { WelcomeModal } from './components/Tutorial/WelcomeModal'
import { TutorialOverlay } from './components/Tutorial/TutorialOverlay'
import { CommandPalette } from './components/CommandPalette/CommandPalette'
import { SettingsContent } from './components/Settings/SettingsContent'
import { initializeIpcListeners, useOrbiterStore } from './stores/orbiter-store'
import { useSettingsStore } from './stores/settings-store'

export default function App() {
  const [paletteOpen, setPaletteOpen] = useState(false)

  const closePalette = useCallback(() => setPaletteOpen(false), [])

  useEffect(() => {
    initializeIpcListeners()
    useSettingsStore.getState().initialize()

    // Save session on window close
    const handleBeforeUnload = () => {
      useOrbiterStore.getState().saveSession()
    }
    window.addEventListener('beforeunload', handleBeforeUnload)
    return () => window.removeEventListener('beforeunload', handleBeforeUnload)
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
    </div>
  )
}
