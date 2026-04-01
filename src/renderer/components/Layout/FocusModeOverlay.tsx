import { useState, useEffect, useRef, useCallback } from 'react'
import { useOrbiterStore } from '../../stores/orbiter-store'
import { useMonacoEditor } from '../../hooks/useMonacoEditor'
import { useTerminal } from '../../hooks/useTerminal'
import { CardBody } from '../Card/CardBody'
import { CardInput } from '../Card/CardInput'
import type { EditorTab } from '../../../shared/types'

// ─── Editor Tab Bar ───

function EditorTabBar() {
  const tabs = useOrbiterStore((s) => s.focusModeTabs)
  const activeId = useOrbiterStore((s) => s.focusModeActiveTabId)

  if (tabs.length === 0) {
    return (
      <div className="flex items-center border-b border-border min-h-[32px] px-3">
        <span className="text-[11px] text-theme-faint">No files open</span>
      </div>
    )
  }

  return (
    <div className="flex items-center border-b border-border min-h-[32px] overflow-x-auto scrollbar-none">
      {tabs.map((tab) => (
        <div
          key={tab.id}
          className={`group/tab flex items-center gap-1 px-3 py-1.5 text-[11px] cursor-pointer border-r border-border-subtle min-w-0 flex-shrink-0 transition ${
            tab.id === activeId
              ? 'bg-surface-card text-theme-primary border-b-2 border-b-accent'
              : 'bg-transparent text-theme-muted hover:text-theme-tertiary hover:bg-border-subtle'
          }`}
          onClick={() => useOrbiterStore.getState().setFocusModeActiveTab(tab.id)}
        >
          <span className="truncate max-w-[120px]">{tab.label}</span>
          <button
            onClick={(e) => {
              e.stopPropagation()
              useOrbiterStore.getState().closeFocusModeTab(tab.id)
            }}
            className="ml-0.5 opacity-0 group-hover/tab:opacity-100 text-theme-muted hover:text-theme-tertiary transition flex-shrink-0"
          >
            &#10005;
          </button>
        </div>
      ))}
    </div>
  )
}

// ─── Bottom Tab Bar ───

function BottomTabBar() {
  const tabs = useOrbiterStore((s) => s.focusModeBottomTabs)
  const activeId = useOrbiterStore((s) => s.focusModeActiveBottomTabId)
  const collapsed = useOrbiterStore((s) => s.focusModeBottomCollapsed)

  return (
    <div className="flex items-center border-t border-border min-h-[32px] bg-surface-card">
      <div className="flex-1 flex items-center overflow-x-auto scrollbar-none">
        {tabs.length === 0 ? (
          <span className="px-3 text-[11px] text-theme-faint">No panels</span>
        ) : (
          tabs.map((tab) => (
            <div
              key={tab.id}
              className={`group/tab flex items-center gap-1 px-3 py-1.5 text-[11px] cursor-pointer border-r border-border-subtle min-w-0 flex-shrink-0 transition ${
                tab.id === activeId
                  ? 'text-theme-primary border-b-2 border-b-accent'
                  : 'text-theme-muted hover:text-theme-tertiary hover:bg-border-subtle'
              }`}
              onClick={() => useOrbiterStore.getState().setFocusModeActiveBottomTab(tab.id)}
            >
              {tab.type === 'terminal' && <span className="text-[9px] text-status-running/60 font-mono flex-shrink-0">&gt;_</span>}
              {tab.type === 'claude' && <span className="h-1.5 w-1.5 rounded-full bg-status-running flex-shrink-0" />}
              <span className="truncate max-w-[120px]">{tab.label}</span>
              <button
                onClick={(e) => {
                  e.stopPropagation()
                  useOrbiterStore.getState().closeFocusModeBottomTab(tab.id)
                }}
                className="ml-0.5 opacity-0 group-hover/tab:opacity-100 text-theme-muted hover:text-theme-tertiary transition flex-shrink-0"
              >
                &#10005;
              </button>
            </div>
          ))
        )}
      </div>
      <button
        onClick={() => useOrbiterStore.getState().toggleFocusModeBottomPanel()}
        className="px-2 py-1 text-theme-muted hover:text-theme-tertiary transition flex-shrink-0"
        title={collapsed ? 'Expand panel' : 'Collapse panel'}
      >
        <svg viewBox="0 0 16 16" fill="none" className="w-3 h-3" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
          {collapsed ? <path d="M4 10l4-4 4 4" /> : <path d="M4 6l4 4 4-4" />}
        </svg>
      </button>
    </div>
  )
}

// ─── Resize Divider ───

function ResizeDivider() {
  const handleMouseDown = useCallback((e: React.MouseEvent) => {
    e.preventDefault()
    const startY = e.clientY
    const startHeight = useOrbiterStore.getState().focusModeBottomPanelHeight

    const handleMouseMove = (ev: MouseEvent) => {
      const delta = startY - ev.clientY
      const newHeight = Math.max(80, Math.min(600, startHeight + delta))
      useOrbiterStore.getState().setFocusModeBottomPanelHeight(newHeight)
    }

    const handleMouseUp = () => {
      document.removeEventListener('mousemove', handleMouseMove)
      document.removeEventListener('mouseup', handleMouseUp)
      document.body.style.cursor = ''
      document.body.style.userSelect = ''
    }

    document.body.style.cursor = 'row-resize'
    document.body.style.userSelect = 'none'
    document.addEventListener('mousemove', handleMouseMove)
    document.addEventListener('mouseup', handleMouseUp)
  }, [])

  return (
    <div
      className="h-1 bg-border-subtle hover:bg-accent/30 cursor-row-resize transition flex-shrink-0"
      onMouseDown={handleMouseDown}
    />
  )
}

// ─── Focused Editor ───

function FocusedEditor() {
  const tabs = useOrbiterStore((s) => s.focusModeTabs)
  const activeTabId = useOrbiterStore((s) => s.focusModeActiveTabId)

  const activeTabIndex = tabs.findIndex((t) => t.id === activeTabId)
  const editorTabs: EditorTab[] = tabs
    .filter((t) => t.type === 'editor' && t.filePath)
    .map((t) => ({
      filePath: t.filePath!,
      fileName: t.label,
      isDirty: false,
      language: 'plaintext',
    }))

  // Map activeTabIndex from focusModeTabs to editorTabs (which only has editor types)
  const activeEditorIndex = activeTabId
    ? editorTabs.findIndex((et) => et.filePath === tabs.find((t) => t.id === activeTabId)?.filePath)
    : 0

  const onDirtyChange = useCallback((_filePath: string, _dirty: boolean) => {
    // Dirty state is tracked by Monaco models, no store update needed for focus mode
  }, [])

  const { containerRef, cursorPosition, conflictFile, resolveConflict } = useMonacoEditor({
    editorId: 'focus-editor',
    tabs: editorTabs,
    activeTabIndex: Math.max(0, activeEditorIndex),
    onDirtyChange,
  })

  const activeTab = editorTabs[Math.max(0, activeEditorIndex)]

  return (
    <div className="flex-1 min-h-0 flex flex-col">
      {/* Conflict banner */}
      {conflictFile && (
        <div className="flex items-center gap-2 px-3 py-1.5 bg-yellow-500/10 border-b border-yellow-500/20 text-[11px] text-yellow-300 flex-shrink-0">
          <span className="flex-1 truncate">File changed on disk: {conflictFile.split('/').pop()}</span>
          <button
            onClick={() => resolveConflict('reload')}
            className="px-2 py-0.5 rounded bg-yellow-500/20 hover:bg-yellow-500/30 text-yellow-200 transition"
          >
            Reload
          </button>
          <button
            onClick={() => resolveConflict('keep')}
            className="px-2 py-0.5 rounded bg-border-subtle hover:bg-border text-theme-muted transition"
          >
            Keep mine
          </button>
        </div>
      )}

      {/* Monaco container */}
      <div className="flex-1 min-h-0">
        <div ref={containerRef} className="w-full h-full" />
      </div>

      {/* Status bar */}
      <div className="flex items-center justify-between px-3 py-1 border-t border-border-subtle text-[10px] text-theme-muted flex-shrink-0">
        <div className="flex items-center gap-3">
          {activeTab && (
            <>
              <span className="text-theme-muted">{activeTab.language}</span>
              <span>Ln {cursorPosition.line}, Col {cursorPosition.column}</span>
            </>
          )}
        </div>
        <span>UTF-8</span>
      </div>
    </div>
  )
}

// ─── Focused Terminal ───

function FocusedTerminal({ terminalId }: { terminalId: string }) {
  const terminal = useOrbiterStore((s) => s.terminals[terminalId])
  const [scrollback, setScrollback] = useState<string | undefined>(undefined)
  const [ready, setReady] = useState(false)

  // Fetch fresh scrollback before mounting the terminal
  useEffect(() => {
    if (!terminal?.ptyId) {
      setReady(true)
      return
    }
    window.api.getTerminalScrollback(terminal.ptyId).then((sb) => {
      setScrollback(sb || undefined)
      setReady(true)
    })
  }, [terminal?.ptyId])

  const { termRef } = useTerminal({
    ptyId: ready ? (terminal?.ptyId || '') : '',
    status: terminal?.status || 'stopped',
    scrollback: ready ? scrollback : undefined,
  })

  if (!terminal) {
    return <div className="flex-1 flex items-center justify-center text-theme-faint text-xs">Terminal not found</div>
  }

  return (
    <div
      ref={termRef}
      className="w-full h-full overflow-hidden bg-surface-terminal"
    />
  )
}

// ─── Focused Claude ───

function FocusedClaude({ cardId }: { cardId: string }) {
  const card = useOrbiterStore((s) => s.cards[cardId])

  if (!card) {
    return <div className="flex-1 flex items-center justify-center text-theme-faint text-xs">Card not found</div>
  }

  const isDead = card.status === 'completed' || card.status === 'error' || card.status === 'stopped'

  return (
    <div className="flex flex-col h-full overflow-hidden bg-surface-card">
      <CardBody card={card} />
      {!isDead && (card.status === 'spawning' || card.status === 'running' || card.status === 'idle') && (
        <CardInput card={card} />
      )}
    </div>
  )
}

// ─── Main Overlay ───

export function FocusModeOverlay() {
  const focusModeProjectId = useOrbiterStore((s) => s.focusModeProjectId)
  const activeTabId = useOrbiterStore((s) => s.focusModeActiveTabId)
  const tabs = useOrbiterStore((s) => s.focusModeTabs)
  const bottomTabs = useOrbiterStore((s) => s.focusModeBottomTabs)
  const activeBottomTabId = useOrbiterStore((s) => s.focusModeActiveBottomTabId)
  const bottomPanelHeight = useOrbiterStore((s) => s.focusModeBottomPanelHeight)
  const bottomCollapsed = useOrbiterStore((s) => s.focusModeBottomCollapsed)

  // Escape key handler
  useEffect(() => {
    if (!focusModeProjectId) return
    const handler = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        const tag = (e.target as HTMLElement)?.tagName
        if (tag === 'INPUT' || tag === 'TEXTAREA') return
        useOrbiterStore.getState().exitFocusMode()
      }
    }
    document.addEventListener('keydown', handler)
    return () => document.removeEventListener('keydown', handler)
  }, [focusModeProjectId])

  if (!focusModeProjectId) return null

  const activeTab = tabs.find((t) => t.id === activeTabId)
  const activeBottomTab = bottomTabs.find((t) => t.id === activeBottomTabId)
  const hasEditorTabs = tabs.length > 0

  return (
    <div data-tour="focus-overlay" className="absolute inset-0 z-40 flex flex-col bg-surface-card">
      {/* Main editor area */}
      <div className="flex-1 flex flex-col min-h-0">
        <EditorTabBar />
        <div className="flex-1 min-h-0 flex flex-col">
          {hasEditorTabs && activeTab?.type === 'editor' ? (
            <FocusedEditor />
          ) : (
            <div className="flex-1 flex items-center justify-center text-theme-faint text-xs">
              Click a file in the sidebar to open it
            </div>
          )}
        </div>
      </div>

      {/* Resize divider */}
      {!bottomCollapsed && <ResizeDivider />}

      {/* Bottom panel */}
      <div data-tour="focus-bottom" className="flex flex-col flex-shrink-0" style={{ height: bottomCollapsed ? 32 : bottomPanelHeight }}>
        <BottomTabBar />
        {!bottomCollapsed && (
          <div className="flex-1 min-h-0 overflow-hidden">
            {activeBottomTab?.type === 'terminal' && activeBottomTab.cardId && (
              <FocusedTerminal terminalId={activeBottomTab.cardId} />
            )}
            {activeBottomTab?.type === 'claude' && activeBottomTab.cardId && (
              <FocusedClaude cardId={activeBottomTab.cardId} />
            )}
            {!activeBottomTab && (
              <div className="flex items-center justify-center h-full text-theme-faint text-xs">
                No panels open
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  )
}
