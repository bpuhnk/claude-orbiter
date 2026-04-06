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
import { SetupWizard } from './components/SetupWizard'
import { AgentTemplatePicker } from './components/AgentCards/AgentTemplatePicker'
import { AgentEditor } from './components/AgentCards/AgentEditor'
import { getEngineType } from '../shared/agent-template-types'
import { PromptLibrary } from './components/PromptLibrary/PromptLibrary'
import { PromptEditor } from './components/PromptLibrary/PromptEditor'
import { HandoffContextMenu } from './components/Card/HandoffContextMenu'
import { initializeIpcListeners, useOrbiterStore } from './stores/orbiter-store'
import { useSettingsStore } from './stores/settings-store'
import { useTemplateStore } from './stores/template-store'
import { usePromptStore } from './stores/prompt-store'
import { usePipelineStore } from './stores/pipeline-store'

function buildSessionData(state: ReturnType<typeof useOrbiterStore.getState>): import('../shared/types').SessionData | null {
  const cards = Object.values(state.cards).filter((c) => !c.isTutorial)
  const projects = Object.values(state.projects).filter((p) => !p.isTutorial)
  if (cards.length === 0 && projects.length === 0) return null

  return {
    version: 1,
    name: state.sessionName || 'autosave',
    savedAt: Date.now(),
    cards: cards.map((c) => ({
      id: c.id, engineType: c.engineType, sessionId: c.sessionId, parentCardId: c.parentCardId,
      parentToolUseId: c.parentToolUseId, taskId: c.taskId, status: c.status,
      model: c.model, cwd: c.cwd, label: c.label, messages: c.messages,
      costUsd: c.costUsd, tokenUsage: c.tokenUsage, startedAt: c.startedAt,
      completedAt: c.completedAt, childCardIds: c.childCardIds,
      contextFiles: c.contextFiles, pinnedFiles: c.pinnedFiles,
      planMode: c.planMode, position: c.position, size: c.size,
      permissionMode: c.permissionMode, allowedTools: c.allowedTools,
    })),
    projects: projects.map((p) => ({
      id: p.id, name: p.name, path: p.path, model: p.model, position: p.position, size: p.size,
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


export default function App() {
  const [paletteOpen, setPaletteOpen] = useState(false)
  const [costDashboardOpen, setCostDashboardOpen] = useState(false)
  const [showSetupWizard, setShowSetupWizard] = useState(false)
  const [showAgentPicker, setShowAgentPicker] = useState(false)
  const [agentPickerProjectId, setAgentPickerProjectId] = useState<string | undefined>(undefined)
  const [agentPickerHandoffMessage, setAgentPickerHandoffMessage] = useState<string | undefined>(undefined)
  const [agentPickerEngineFilter, setAgentPickerEngineFilter] = useState<'all' | 'sdk' | 'cli' | undefined>(undefined)
  const [agentPickerPipelineSourceId, setAgentPickerPipelineSourceId] = useState<string | undefined>(undefined)
  const [showAgentEditor, setShowAgentEditor] = useState(false)
  const [agentEditorInitial, setAgentEditorInitial] = useState<Record<string, unknown> | undefined>(undefined)
  const [showPromptLibrary, setShowPromptLibrary] = useState(false)
  const [showPromptEditor, setShowPromptEditor] = useState(false)
  const [promptEditorInitial, setPromptEditorInitial] = useState<{ prompt?: string } | undefined>(undefined)
  const [handoffMenu, setHandoffMenu] = useState<{ sourceCardId: string; message: string; x: number; y: number } | null>(null)
  const authProvider = useSettingsStore((s) => s.auth?.provider)

  const closePalette = useCallback(() => setPaletteOpen(false), [])

  useEffect(() => {
    initializeIpcListeners()
    useTemplateStore.getState().initialize()
    usePromptStore.getState().initialize()
    useSettingsStore.getState().initialize().then(() => {
      const authProvider = useSettingsStore.getState().auth?.provider
      if (!authProvider || authProvider === 'none') {
        setShowSetupWizard(true)
      }
    })

    // Save session on window close
    const handleBeforeUnload = () => {
      useOrbiterStore.getState().saveSession()
    }
    window.addEventListener('beforeunload', handleBeforeUnload)

    const handleCostDashboard = () => setCostDashboardOpen(true)
    const handleAgentPicker = (e: Event) => {
      const detail = (e as CustomEvent).detail
      setAgentPickerProjectId(detail?.projectId || undefined)
      setAgentPickerHandoffMessage(detail?.handoffMessage || undefined)
      setAgentPickerEngineFilter(detail?.engineFilter || undefined)
      setAgentPickerPipelineSourceId(detail?.pipelineSourceCardId || undefined)
      setShowAgentPicker(true)
    }
    const handleAgentEditor = (e: Event) => {
      const detail = (e as CustomEvent).detail
      if (detail) setAgentEditorInitial(detail)
      setShowAgentEditor(true)
    }
    const handlePromptLibrary = () => setShowPromptLibrary(true)
    const handleSaveAsPrompt = (e: Event) => {
      const detail = (e as CustomEvent).detail
      if (detail?.prompt) setPromptEditorInitial({ prompt: detail.prompt })
      setShowPromptEditor(true)
    }
    window.addEventListener('orbiter:open-agent-picker', handleAgentPicker)
    window.addEventListener('orbiter:open-agent-editor', handleAgentEditor)
    window.addEventListener('orbiter:open-prompt-library', handlePromptLibrary)
    const handleHandoffContextMenu = (e: Event) => {
      const detail = (e as CustomEvent).detail
      if (detail) setHandoffMenu(detail)
    }
    window.addEventListener('orbiter:save-as-prompt', handleSaveAsPrompt)
    window.addEventListener('orbiter:handoff-context-menu', handleHandoffContextMenu)
    const handleOpenPalette = () => setPaletteOpen(true)
    const handleClosePalette = () => setPaletteOpen(false)
    window.addEventListener('orbiter:open-command-palette', handleOpenPalette)
    window.addEventListener('orbiter:close-command-palette', handleClosePalette)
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

    return () => {
      window.removeEventListener('beforeunload', handleBeforeUnload)
      window.removeEventListener('orbiter:open-command-palette', handleOpenPalette)
      window.removeEventListener('orbiter:close-command-palette', handleClosePalette)
      window.removeEventListener('orbiter:cost-dashboard', handleCostDashboard)
      window.removeEventListener('orbiter:open-agent-picker', handleAgentPicker)
      window.removeEventListener('orbiter:open-agent-editor', handleAgentEditor)
      window.removeEventListener('orbiter:open-prompt-library', handlePromptLibrary)
      window.removeEventListener('orbiter:save-as-prompt', handleSaveAsPrompt)
      window.removeEventListener('orbiter:handoff-context-menu', handleHandoffContextMenu)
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
      {showSetupWizard && (
        <SetupWizard onComplete={() => setShowSetupWizard(false)} />
      )}
      {showAgentPicker && (
        <AgentTemplatePicker
          initialEngineFilter={agentPickerEngineFilter}
          onSelect={(template) => {
            const pendingMessage = agentPickerHandoffMessage
            const projectId = agentPickerProjectId
            const pipelineSourceId = agentPickerPipelineSourceId
            setShowAgentPicker(false)
            setAgentPickerProjectId(undefined)
            setAgentPickerHandoffMessage(undefined)
            setAgentPickerEngineFilter(undefined)
            setAgentPickerPipelineSourceId(undefined)

            // Helper: after the card is created, auto-create pipeline connection
            const createPipelineToNewest = (pipelineSource: string) => {
              setTimeout(() => {
                const state = useOrbiterStore.getState()
                const allCards = Object.values(state.cards)
                const newest = allCards.sort((a, b) => b.startedAt - a.startedAt)[0]
                if (newest && newest.id !== pipelineSource) {
                  // Open handoff setup dialog via custom event
                  window.dispatchEvent(new CustomEvent('orbiter:open-handoff-setup', {
                    detail: { sourceId: pipelineSource, targetId: newest.id },
                  }))
                }
              }, 500)
            }

            if (getEngineType(template) === 'cli') {
              useOrbiterStore.getState().spawnCliFromTemplate(template, projectId, pendingMessage)
              if (pipelineSourceId) createPipelineToNewest(pipelineSourceId)
            } else {
              useOrbiterStore.getState().spawnAgentCard(template, projectId)
              if (pendingMessage) {
                setTimeout(() => {
                  const state = useOrbiterStore.getState()
                  const agentCards = Object.values(state.cards).filter((c) => c.engineType === 'sdk')
                  const newest = agentCards.sort((a, b) => b.startedAt - a.startedAt)[0]
                  if (newest) {
                    state.addUserMessage(newest.id, pendingMessage)
                    state.sendCardMessage(newest.id, pendingMessage)
                  }
                }, 1000)
              }
              if (pipelineSourceId) createPipelineToNewest(pipelineSourceId)
            }
          }}
          onCreateCustom={() => {
            setShowAgentPicker(false)
            setShowAgentEditor(true)
          }}
          onClose={() => { setShowAgentPicker(false); setAgentPickerProjectId(undefined); setAgentPickerHandoffMessage(undefined); setAgentPickerEngineFilter(undefined); setAgentPickerPipelineSourceId(undefined) }}
        />
      )}
      {showAgentEditor && (
        <AgentEditor
          initial={agentEditorInitial as any}
          onSave={(template) => {
            setShowAgentEditor(false)
            setAgentEditorInitial(undefined)
            if (getEngineType(template) === 'cli') {
              useOrbiterStore.getState().spawnCliFromTemplate(template)
            } else {
              useOrbiterStore.getState().spawnAgentCard(template)
            }
          }}
          onClose={() => { setShowAgentEditor(false); setAgentEditorInitial(undefined) }}
        />
      )}
      {showPromptLibrary && (
        <PromptLibrary
          onSend={(promptText) => {
            const cardId = useOrbiterStore.getState().selectedCardId
            if (cardId) {
              useOrbiterStore.getState().addUserMessage(cardId, promptText)
              useOrbiterStore.getState().sendCardMessage(cardId, promptText)
            }
          }}
          onClose={() => setShowPromptLibrary(false)}
        />
      )}
      {handoffMenu && (
        <HandoffContextMenu
          sourceCardId={handoffMenu.sourceCardId}
          message={handoffMenu.message}
          position={{ x: handoffMenu.x, y: handoffMenu.y }}
          onClose={() => setHandoffMenu(null)}
        />
      )}
      {showPromptEditor && (
        <PromptEditor
          initial={promptEditorInitial}
          onClose={() => { setShowPromptEditor(false); setPromptEditorInitial(undefined) }}
        />
      )}
    </div>
  )
}
