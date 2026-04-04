import { useMemo, useState, useRef, useEffect } from 'react'
import { useOrbiterStore } from '../../stores/orbiter-store'
import { OpenProjectDialog } from '../OpenProjectDialog'
import { CreateProjectDialog } from '../CreateProjectDialog'
import { FocusModeSidebar } from './FocusModeSidebar'
import { SettingsSidebar } from '../Settings/SettingsSidebar'
import { StatusIndicator } from '../StatusIndicator'
import { useSettingsStore } from '../../stores/settings-store'
import type { CardState } from '../../../shared/types'

// ─── Types for the sidebar tree ───

interface TreeChild {
  id: string
  type: 'claude' | 'terminal' | 'editor' | 'quickcmds'
  label: string
  status?: string
  shell?: string
  subChildren: { id: string; label: string; status: string }[]
}

interface ProjectTreeItem {
  project: { id: string; name: string; docked?: boolean }
  children: TreeChild[]
}

// ─── Status dot color ───

function statusColor(status?: string): string {
  if (status === 'running') return 'bg-status-running'
  if (status === 'idle') return 'bg-status-idle'
  if (status === 'completed') return 'bg-status-completed'
  if (status === 'error') return 'bg-status-error'
  if (status === 'spawning') return 'bg-status-spawning'
  if (status === 'stopped') return 'bg-status-stopped'
  return 'bg-status-completed'
}

// ─── Icon by node type ───

function ClaudeIcon({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 512 509.64" fill="currentColor" className={className}>
      <path d="M142.27 316.619l73.655-41.326 1.238-3.589-1.238-1.996-3.589-.001-12.31-.759-42.084-1.138-36.498-1.516-35.361-1.896-8.897-1.895-8.34-10.995.859-5.484 7.482-5.03 10.717.935 23.683 1.617 35.537 2.452 25.782 1.517 38.193 3.968h6.064l.86-2.451-2.073-1.517-1.618-1.517-36.776-24.922-39.81-26.338-20.852-15.166-11.273-7.683-5.687-7.204-2.451-15.721 10.237-11.273 13.75.935 3.513.936 13.928 10.716 29.749 23.027 38.848 28.612 5.687 4.727 2.275-1.617.278-1.138-2.553-4.271-21.13-38.193-22.546-38.848-10.035-16.101-2.654-9.655c-.935-3.968-1.617-7.304-1.617-11.374l11.652-15.823 6.445-2.073 15.545 2.073 6.547 5.687 9.655 22.092 15.646 34.78 24.265 47.291 7.103 14.028 3.791 12.992 1.416 3.968 2.449-.001v-2.275l1.997-26.641 3.69-32.707 3.589-42.084 1.239-11.854 5.863-14.206 11.652-7.683 9.099 4.348 7.482 10.716-1.036 6.926-4.449 28.915-8.72 45.294-5.687 30.331h3.313l3.792-3.791 15.342-20.372 25.782-32.227 11.374-12.789 13.27-14.129 8.517-6.724 16.1-.001 11.854 17.617-5.307 18.199-16.581 21.029-13.75 17.819-19.716 26.54-12.309 21.231 1.138 1.694 2.932-.278 44.536-9.479 24.062-4.347 28.714-4.928 12.992 6.066 1.416 6.167-5.106 12.613-30.71 7.583-36.018 7.204-53.636 12.689-.657.48.758.935 24.164 2.275 10.337.556h25.301l47.114 3.514 12.309 8.139 7.381 9.959-1.238 7.583-18.957 9.655-25.579-6.066-59.702-14.205-20.474-5.106-2.83-.001v1.694l17.061 16.682 31.266 28.233 39.152 36.397 1.997 8.999-5.03 7.102-5.307-.758-34.401-25.883-13.27-11.651-30.053-25.302-1.996-.001v2.654l6.926 10.136 36.574 54.975 1.895 16.859-2.653 5.485-9.479 3.311-10.414-1.895-21.408-30.054-22.092-33.844-17.819-30.331-2.173 1.238-10.515 113.261-4.929 5.788-11.374 4.348-9.478-7.204-5.03-11.652 5.03-23.027 6.066-30.052 4.928-23.886 4.449-29.674 2.654-9.858-.177-.657-2.173.278-22.37 30.71-34.021 45.977-26.919 28.815-6.445 2.553-11.173-5.789 1.037-10.337 6.243-9.2 37.257-47.392 22.47-29.371 14.508-16.961-.101-2.451h-.859l-98.954 64.251-17.618 2.275-7.583-7.103.936-11.652 3.589-3.791 29.749-20.474-.101.102.024.101z" />
    </svg>
  )
}

function NodeIcon({ type, status, shell }: { type: TreeChild['type'] | 'project' | 'claude-sub'; status?: string; shell?: string }) {
  if (type === 'project') {
    return <span className="text-status-spawning text-[10px] flex-shrink-0">&#128193;</span>
  }
  if (type === 'claude' || type === 'claude-sub') {
    return <StatusIndicator status={status || 'idle'} size="sm" />
  }
  if (type === 'terminal') {
    if (shell === 'claude') {
      return <ClaudeIcon className={`w-2.5 h-2.5 flex-shrink-0 ${status === 'stopped' ? 'text-theme-faint' : 'text-accent-muted'}`} />
    }
    return <span className="text-[9px] text-status-running/60 font-mono flex-shrink-0">&gt;_</span>
  }
  if (type === 'editor') {
    return <span className="text-[9px] text-accent-info/60 flex-shrink-0">&lt;/&gt;</span>
  }
  if (type === 'quickcmds') {
    return <span className="text-[9px] text-accent-muted font-mono flex-shrink-0">&gt;_</span>
  }
  return null
}

// ─── Chevron ───

function ChevronIcon({ open, className }: { open: boolean; className?: string }) {
  return (
    <svg viewBox="0 0 16 16" fill="none" className={className} stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      {open
        ? <path d="M4 6l4 4 4-4" />
        : <path d="M6 4l4 4-4 4" />
      }
    </svg>
  )
}

// ─── Sidebar ───

export function Sidebar() {
  const settingsMode = useOrbiterStore((s) => s.settingsModeActive)
  const focusModeProjectId = useOrbiterStore((s) => s.focusModeProjectId)

  // Settings sidebar takes priority (stacks on top of focus mode)
  if (settingsMode) {
    return <SettingsSidebar />
  }

  if (focusModeProjectId) {
    return <FocusModeSidebar projectId={focusModeProjectId} />
  }

  return <NormalSidebar />
}

function NormalSidebar() {
  const cards = useOrbiterStore((s) => s.cards)
  const projects = useOrbiterStore((s) => s.projects)
  const terminals = useOrbiterStore((s) => s.terminals)
  const editors = useOrbiterStore((s) => s.editors)
  const quickCommands = useOrbiterStore((s) => s.quickCommands)
  const connections = useOrbiterStore((s) => s.connections)
  const selectedCardId = useOrbiterStore((s) => s.selectedCardId)
  const selectCard = useOrbiterStore((s) => s.selectCard)

  const projectList = useMemo(() => Object.values(projects), [projects])
  const cardList = useMemo(() => Object.values(cards), [cards])

  const [menuOpen, setMenuOpen] = useState(false)
  const [dialogOpen, setDialogOpen] = useState(false)
  const [createDialogOpen, setCreateDialogOpen] = useState(false)

  // Listen for keyboard shortcut / command palette events to open dialogs
  useEffect(() => {
    const openProject = () => setDialogOpen(true)
    const createProject = () => setCreateDialogOpen(true)
    window.addEventListener('orbiter:open-project-dialog', openProject)
    window.addEventListener('orbiter:create-project-dialog', createProject)
    return () => {
      window.removeEventListener('orbiter:open-project-dialog', openProject)
      window.removeEventListener('orbiter:create-project-dialog', createProject)
    }
  }, [])
  const [expandedProjects, setExpandedProjects] = useState<Set<string>>(() => new Set())
  const menuRef = useRef<HTMLDivElement>(null)

  // Auto-expand new projects
  useEffect(() => {
    setExpandedProjects((prev) => {
      const next = new Set(prev)
      for (const p of projectList) {
        if (!next.has(p.id)) next.add(p.id)
      }
      return next
    })
  }, [projectList])

  useEffect(() => {
    if (!menuOpen) return
    const handleClick = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setMenuOpen(false)
      }
    }
    document.addEventListener('mousedown', handleClick)
    return () => document.removeEventListener('mousedown', handleClick)
  }, [menuOpen])

  // ─── Derive project tree ───

  const projectTree: ProjectTreeItem[] = useMemo(() => {
    return projectList.map((project) => {
      const children: TreeChild[] = connections
        .filter((c) => c.source === project.id)
        .map((c) => {
          const card = cards[c.target]
          const terminal = terminals[c.target]
          const editor = editors[c.target]
          const qc = quickCommands[c.target]

          if (card) {
            // Find sub-agent children of this card
            const subChildren = connections
              .filter((sc) => sc.source === c.target)
              .map((sc) => cards[sc.target])
              .filter(Boolean)
              .map((sub) => ({ id: sub.id, label: sub.label, status: sub.status }))

            return {
              id: c.target,
              type: 'claude' as const,
              label: card.label,
              status: card.status,
              subChildren,
            }
          }

          if (terminal) {
            return {
              id: c.target,
              type: 'terminal' as const,
              label: terminal.label,
              status: terminal.status,
              shell: terminal.shell,
              subChildren: [],
            }
          }

          if (editor) {
            const activeTab = editor.tabs[editor.activeTabIndex]
            const label = editor.tabs.length > 1
              ? `${activeTab?.fileName || 'Editor'} (+${editor.tabs.length - 1})`
              : activeTab?.fileName || 'Editor'
            return {
              id: c.target,
              type: 'editor' as const,
              label,
              subChildren: [],
            }
          }

          if (qc) {
            return {
              id: c.target,
              type: 'quickcmds' as const,
              label: qc.label || 'Commands',
              subChildren: [],
            }
          }

          return null
        })
        .filter(Boolean) as TreeChild[]

      return { project, children }
    })
  }, [projectList, connections, cards, terminals, editors, quickCommands])

  // Standalone Claude cards (not connected to any project, not a sub-agent)
  const standaloneCards: CardState[] = useMemo(() => {
    const projectChildIds = new Set(
      connections
        .filter((c) => projectList.some((p) => p.id === c.source))
        .map((c) => c.target)
    )
    const subAgentIds = new Set(
      cardList.filter((c) => c.parentCardId).map((c) => c.id)
    )
    return cardList.filter((c) => !projectChildIds.has(c.id) && !subAgentIds.has(c.id))
  }, [cardList, connections, projectList])

  // ─── Handlers ───

  const toggleProject = (projectId: string) => {
    setExpandedProjects((prev) => {
      const next = new Set(prev)
      if (next.has(projectId)) next.delete(projectId)
      else next.add(projectId)
      return next
    })
  }

  const handleFocus = (nodeId: string) => {
    useOrbiterStore.getState().focusNode(nodeId)
  }

  const handleCardFocus = (cardId: string) => {
    selectCard(cardId)
    useOrbiterStore.getState().focusNode(cardId)
  }

  const authProvider = useSettingsStore((s) => s.auth?.provider)

  const handleSpawn = () => {
    window.api.spawnClaude({ cwd: '~' })
    setMenuOpen(false)
  }

  const handleNewChat = () => {
    useOrbiterStore.getState().createSdkChat()
    setMenuOpen(false)
  }

  const handleNewAgentCard = () => {
    setMenuOpen(false)
    window.dispatchEvent(new CustomEvent('orbiter:open-agent-picker'))
  }

  const handleOpenProject = () => {
    setMenuOpen(false)
    setDialogOpen(true)
  }

  const handleCreateProject = () => {
    setMenuOpen(false)
    setCreateDialogOpen(true)
  }

  return (
    <aside data-tour="sidebar" className="flex w-60 min-w-[200px] flex-shrink-0 flex-col border-r border-border bg-surface-card overflow-hidden">
      <div className="flex items-center justify-between border-b border-border p-3">
        <h1 className="text-sm font-semibold tracking-wide text-theme-secondary">
          Claude Orbiter
        </h1>
      </div>

      <div className="relative p-3" ref={menuRef}>
        <button
          data-tour="new-button"
          onClick={() => setMenuOpen(!menuOpen)}
          className="w-full rounded-lg bg-accent px-3 py-2 text-sm font-medium text-white transition hover:bg-accent/80 flex items-center justify-center gap-1"
        >
          <span>+ New</span>
          <span className="text-[10px] ml-1">{menuOpen ? '\u25B2' : '\u25BC'}</span>
        </button>

        {menuOpen && (
          <div className="absolute left-3 right-3 top-full mt-1 z-50 rounded-lg border border-border bg-surface-elevated shadow-xl overflow-hidden">
            <button
              onClick={handleSpawn}
              className="w-full px-3 py-2.5 text-left text-sm text-theme-secondary hover:bg-border transition flex items-center gap-2"
            >
              <span className="text-xs">&#9679;</span>
              New Claude
            </button>
            {authProvider && authProvider !== 'none' && (
              <>
                <button
                  onClick={handleNewChat}
                  className="w-full px-3 py-2.5 text-left text-sm text-theme-secondary hover:bg-border transition flex items-center gap-2 border-t border-border-subtle"
                >
                  <span className="text-xs">&#128172;</span>
                  New Chat
                  <span className="ml-auto text-[9px] text-theme-faint">SDK</span>
                </button>
                <button
                  onClick={handleNewAgentCard}
                  className="w-full px-3 py-2.5 text-left text-sm text-theme-secondary hover:bg-border transition flex items-center gap-2 border-t border-border-subtle"
                >
                  <span className="text-xs">&#9679;</span>
                  New Agent Card...
                  <span className="ml-auto text-[9px] text-theme-faint">SDK</span>
                </button>
              </>
            )}
            <button
              onClick={handleOpenProject}
              className="w-full px-3 py-2.5 text-left text-sm text-theme-secondary hover:bg-border transition flex items-center gap-2 border-t border-border-subtle"
            >
              <span className="text-xs">&#128193;</span>
              Open Project
            </button>
            <button
              onClick={handleCreateProject}
              className="w-full px-3 py-2.5 text-left text-sm text-theme-secondary hover:bg-border transition flex items-center gap-2 border-t border-border-subtle"
            >
              <span className="text-xs">&#10010;</span>
              Create Project
            </button>
            <button
              onClick={() => {
                useOrbiterStore.getState().openQuickCommands()
                setMenuOpen(false)
              }}
              className="w-full px-3 py-2.5 text-left text-sm text-theme-secondary hover:bg-border transition flex items-center gap-2 border-t border-border-subtle"
            >
              <span className="text-xs font-mono">&gt;_</span>
              Quick Commands
            </button>
          </div>
        )}
      </div>

      <div className="flex-1 overflow-y-auto px-2">
        {/* Project Trees */}
        {projectTree.length > 0 && (
          <div className="mb-2" role="tree" aria-label="Projects">
            <div className="px-2 py-1.5 flex items-center justify-between">
              <span className="text-[10px] font-medium text-theme-muted uppercase tracking-wider">Projects</span>
              {projectList.length > 1 && (
                <button
                  onClick={() => {
                    const anyDocked = projectList.some((p) => p.docked)
                    if (anyDocked) useOrbiterStore.getState().undockAll()
                    else useOrbiterStore.getState().dockAll()
                  }}
                  className="text-[9px] text-theme-faint hover:text-theme-muted transition"
                >
                  {projectList.some((p) => p.docked) ? 'Undock All' : 'Dock All'}
                </button>
              )}
            </div>
            {projectTree.map(({ project, children }) => {
              const isExpanded = expandedProjects.has(project.id)
              const isDocked = project.docked
              return (
                <div key={project.id}>
                  {/* Project trunk */}
                  <div
                    role="treeitem"
                    aria-expanded={isExpanded}
                    aria-label={`${project.name}${isDocked ? ' (docked)' : ''}`}
                    tabIndex={0}
                    className="mb-0.5 w-full rounded-md px-2 py-1.5 text-left text-xs hover:bg-border-subtle transition flex items-center gap-1.5 group cursor-pointer"
                    onClick={() => handleFocus(project.id)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') { e.preventDefault(); handleFocus(project.id) }
                      if (e.key === 'ArrowRight' && !isExpanded) { e.preventDefault(); toggleProject(project.id) }
                      if (e.key === 'ArrowLeft' && isExpanded) { e.preventDefault(); toggleProject(project.id) }
                      if (e.key === 'ArrowDown') {
                        e.preventDefault()
                        const next = e.currentTarget.nextElementSibling?.querySelector('[tabindex]') as HTMLElement
                          || e.currentTarget.parentElement?.nextElementSibling?.querySelector('[tabindex]') as HTMLElement
                        next?.focus()
                      }
                      if (e.key === 'ArrowUp') {
                        e.preventDefault()
                        const prev = e.currentTarget.previousElementSibling?.querySelector('[tabindex]') as HTMLElement
                          || e.currentTarget.parentElement?.previousElementSibling?.querySelector('[role="treeitem"]:last-child') as HTMLElement
                        prev?.focus()
                      }
                    }}
                  >
                    <button
                      onClick={(e) => { e.stopPropagation(); toggleProject(project.id) }}
                      className="p-0 text-theme-faint hover:text-theme-muted transition flex-shrink-0"
                    >
                      <ChevronIcon open={isExpanded} className="w-3 h-3" />
                    </button>
                    <NodeIcon type="project" />
                    <span className="truncate text-theme-tertiary group-hover:text-theme-primary">{project.name}</span>
                    <span className="ml-auto flex items-center gap-1 flex-shrink-0">
                      {isDocked && (
                        <span className="text-[9px] text-accent-muted">docked</span>
                      )}
                      {!isExpanded && !isDocked && children.length > 0 && (
                        <span className="text-[9px] text-theme-faint">{children.length}</span>
                      )}
                      <button
                        onClick={(e) => {
                          e.stopPropagation()
                          if (isDocked) useOrbiterStore.getState().undockProject(project.id)
                          else useOrbiterStore.getState().dockProject(project.id)
                        }}
                        title={isDocked ? 'Undock' : 'Dock'}
                        className="p-0.5 text-theme-faint hover:text-theme-muted opacity-0 group-hover:opacity-100 transition"
                      >
                        <svg viewBox="0 0 16 16" fill="none" className="w-3 h-3" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
                          {isDocked
                            ? <path d="M8 2L4 6M8 2L12 6M8 14L4 10M8 14L12 10" />
                            : <path d="M4 2L8 6M12 2L8 6M4 14L8 10M12 14L8 10" />
                          }
                        </svg>
                      </button>
                      <button
                        onClick={(e) => { e.stopPropagation(); useOrbiterStore.getState().enterFocusMode(project.id) }}
                        title="Focus Mode"
                        className="p-0.5 text-theme-faint hover:text-theme-muted opacity-0 group-hover:opacity-100 transition"
                      >
                        <svg viewBox="0 0 16 16" fill="none" className="w-3 h-3" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
                          <path d="M2 6V2h4M14 6V2h-4M2 10v4h4M14 10v4h-4" />
                        </svg>
                      </button>
                      <button
                        onClick={(e) => { e.stopPropagation(); useOrbiterStore.getState().dismissProject(project.id) }}
                        title="Close Project"
                        className="p-0.5 text-theme-faint hover:text-red-400 opacity-0 group-hover:opacity-100 transition"
                      >
                        <svg viewBox="0 0 16 16" fill="none" className="w-3 h-3" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
                          <path d="M4 4l8 8M12 4l-8 8" />
                        </svg>
                      </button>
                    </span>
                  </div>

                  {/* Children (hidden when docked) */}
                  {isExpanded && !isDocked && (
                    <div role="group">
                      {children.map((child) => (
                        <div key={child.id}>
                          <button
                            role="treeitem"
                            tabIndex={0}
                            aria-label={`${child.label} (${child.type}${child.status ? ', ' + child.status : ''})`}
                            className={`mb-0.5 w-full rounded-md py-1 text-left text-[11px] hover:bg-border-subtle transition flex items-center gap-1.5 ${
                              child.type === 'claude' && selectedCardId === child.id ? 'bg-border text-theme-primary' : 'text-theme-muted hover:text-theme-tertiary'
                            }`}
                            style={{ paddingLeft: '28px' }}
                            onClick={() => child.type === 'claude' ? handleCardFocus(child.id) : handleFocus(child.id)}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter') { e.preventDefault(); child.type === 'claude' ? handleCardFocus(child.id) : handleFocus(child.id) }
                              if (e.key === 'ArrowDown') { e.preventDefault(); (e.currentTarget.closest('div')?.nextElementSibling?.querySelector('[tabindex]') as HTMLElement)?.focus() }
                              if (e.key === 'ArrowUp') { e.preventDefault(); (e.currentTarget.closest('div')?.previousElementSibling?.querySelector('[tabindex]') as HTMLElement)?.focus() }
                            }}
                          >
                            <NodeIcon type={child.type} status={child.status} shell={child.shell} />
                            <span className="truncate">{child.label}</span>
                          </button>
                          {child.subChildren.map((sub) => (
                            <button
                              key={sub.id}
                              className={`mb-0.5 w-full rounded-md py-1 text-left text-[11px] hover:bg-border-subtle transition flex items-center gap-1.5 ${
                                selectedCardId === sub.id ? 'bg-border text-theme-primary' : 'text-theme-muted hover:text-theme-tertiary'
                              }`}
                              style={{ paddingLeft: '44px' }}
                              onClick={() => handleCardFocus(sub.id)}
                            >
                              <NodeIcon type="claude-sub" status={sub.status} />
                              <span className="truncate">{sub.label}</span>
                            </button>
                          ))}
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )
            })}
          </div>
        )}

        {/* Standalone Claude instances (no project) */}
        {standaloneCards.length > 0 && (
          <div>
            <div className="px-2 py-1.5 text-[10px] font-medium text-theme-muted uppercase tracking-wider">Claude</div>
            {standaloneCards.map((card) => (
              <button
                key={card.id}
                onClick={() => handleCardFocus(card.id)}
                className={`mb-1 w-full rounded-md px-3 py-2 text-left text-xs transition ${
                  selectedCardId === card.id
                    ? 'bg-surface-elevated text-theme-primary'
                    : 'text-theme-tertiary hover:bg-border-subtle hover:text-theme-secondary'
                }`}
              >
                <div className="flex items-center gap-2">
                  <StatusIndicator status={card.status} size="sm" />
                  <span className="truncate">{card.label}</span>
                </div>
                {card.costUsd > 0 && (
                  <div className="mt-0.5 text-[10px] text-theme-muted">
                    ${card.costUsd.toFixed(4)}
                  </div>
                )}
              </button>
            ))}
          </div>
        )}
      </div>

      {/* Footer: Settings + Prompts + Tutorial */}
      <div className="border-t border-border-subtle p-3 flex items-center justify-between">
        <div className="flex items-center gap-3">
          <button
            onClick={() => useOrbiterStore.getState().enterSettings()}
            className="flex items-center gap-1.5 text-[11px] text-theme-muted hover:text-theme-secondary transition"
            title="Settings (Ctrl+,)"
          >
            <svg viewBox="0 0 16 16" fill="none" className="w-3.5 h-3.5" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
              <circle cx="8" cy="8" r="3" />
              <path d="M8 1v2M8 13v2M1 8h2M13 8h2M3.05 3.05l1.41 1.41M11.54 11.54l1.41 1.41M3.05 12.95l1.41-1.41M11.54 4.46l1.41-1.41" />
            </svg>
            Settings
          </button>
          <button
            onClick={() => window.dispatchEvent(new CustomEvent('orbiter:open-prompt-library'))}
            className="flex items-center gap-1.5 text-[11px] text-theme-muted hover:text-theme-secondary transition"
            title="Prompt Library"
          >
            <svg viewBox="0 0 16 16" fill="none" className="w-3.5 h-3.5" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
              <rect x="2" y="2" width="12" height="12" rx="1" />
              <path d="M5 5h6M5 8h6M5 11h3" />
            </svg>
            Prompts
          </button>
        </div>
        <button
          onClick={() => useOrbiterStore.getState().startTutorial()}
          className="w-full text-[11px] text-theme-faint hover:text-theme-muted transition text-center py-1"
        >
          Replay Tutorial
        </button>
      </div>

      {dialogOpen && <OpenProjectDialog onClose={() => setDialogOpen(false)} />}
      {createDialogOpen && <CreateProjectDialog onClose={() => setCreateDialogOpen(false)} />}
    </aside>
  )
}
