// ─── GroupCard ───
// Tabbed container that renders grouped cards. Each tab shows one member card.

import { type NodeProps } from '@xyflow/react'
import { useOrbiterStore } from '../../stores/orbiter-store'
import { useResizable } from '../../hooks/useResizable'
import { CardHandles } from './CardHandles'
import { ResizeGrip } from './ResizeGrip'
import { GroupContext } from './GroupContext'
import { DockedEditorPanel } from './DockedEditorPanel'
import { getCardType } from '../../stores/card-registry'
import { isProjectGroup } from '../../stores/slices/group-slice'

// Icons per card typeId
const TAB_ICONS: Record<string, string> = {
  projectCard: '\u{1F4C1}',
  databaseCard: '\u{1F5C4}',
  quickCommandsCard: '\u26A1',
  terminalCard: '\u{1F4BB}',
  planQueueCard: '\u{1F4CB}',
}

function getTabLabel(typeId: string, cardId: string, state: ReturnType<typeof useOrbiterStore.getState>): string {
  if (typeId === 'projectCard') return state.projects[cardId]?.name || 'Project'
  if (typeId === 'databaseCard') {
    const db = state.databases[cardId]
    if (db?.config?.database) return db.config.database
    if (db?.config?.filePath) return db.config.filePath.split('/').pop() || 'Database'
    return 'Database'
  }
  if (typeId === 'quickCommandsCard') return 'Commands'
  if (typeId === 'terminalCard') return state.terminals[cardId]?.label || 'Terminal'
  if (typeId === 'planQueueCard') return 'Queue'
  return typeId
}

export function GroupCard({ id }: NodeProps) {
  const group = useOrbiterStore((s) => s.groups[id])
  const setActiveGroupTab = useOrbiterStore((s) => s.setActiveGroupTab)
  const removeTabFromGroup = useOrbiterStore((s) => s.removeTabFromGroup)
  const splitTabToStandalone = useOrbiterStore((s) => s.splitTabToStandalone)

  // Docked editors targeting this group
  const dockedLeft = useOrbiterStore((s) =>
    Object.values(s.editors).find((e) => e.dockedTo?.targetId === id && e.dockedTo.side === 'left') || null
  )
  const dockedRight = useOrbiterStore((s) =>
    Object.values(s.editors).find((e) => e.dockedTo?.targetId === id && e.dockedTo.side === 'right') || null
  )

  const initialSize = group?.size
  const hasDockedEditor = !!(dockedLeft || dockedRight)
  const { size, onResizeStart } = useResizable({
    defaultWidth: 480, defaultHeight: 500,
    minWidth: 360, minHeight: 300,
    maxWidth: hasDockedEditor ? 1800 : 900,
    maxHeight: hasDockedEditor ? 1400 : 900,
    initialSize,
    onResizeEnd: (s) => useOrbiterStore.getState().updateNodeSize(id, s),
  })

  if (!group) return null

  const activeTab = group.tabs[group.activeTabIndex]
  if (!activeTab) return null

  const ActiveComponent = getCardType(activeTab.typeId)?.component
  if (!ActiveComponent) return null

  // Derive title from the group
  const state = useOrbiterStore.getState()
  const projectTab = group.tabs.find((t) => t.typeId === 'projectCard')
  const isProjectGrp = isProjectGroup(group)
  const title = projectTab
    ? state.projects[projectTab.cardId]?.name || 'Workspace'
    : group.category === 'terminal'
      ? 'Terminals'
      : 'Group'

  const hasDocked = !!(dockedLeft || dockedRight)

  return (
    <div
      className="rounded-xl border border-border bg-surface-card shadow-card overflow-hidden flex flex-col"
      style={{ width: size.width, height: size.height }}
    >
      {/* Drag handle + title */}
      <div className="drag-handle__group flex items-center gap-2 px-3 py-1.5 bg-surface-elevated border-b border-border-subtle cursor-grab select-none shrink-0">
        <span className="text-xs font-medium text-theme-primary truncate flex-1">{title}</span>
        {/* Detach docked editor(s) button */}
        {hasDocked && (
          <div className="flex items-center gap-1 nodrag">
            {dockedLeft && (
              <button
                onClick={() => useOrbiterStore.getState().undockEditor(dockedLeft.id)}
                title="Detach left editor"
                className="p-0.5 text-theme-faint hover:text-theme-tertiary hover:bg-border rounded transition"
              >
                <svg viewBox="0 0 16 16" fill="none" className="w-3 h-3" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M8 2l2 2-2 2M4 10l-2-2 2-2" />
                </svg>
              </button>
            )}
            {dockedRight && (
              <button
                onClick={() => useOrbiterStore.getState().undockEditor(dockedRight.id)}
                title="Detach right editor"
                className="p-0.5 text-theme-faint hover:text-theme-tertiary hover:bg-border rounded transition"
              >
                <svg viewBox="0 0 16 16" fill="none" className="w-3 h-3" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M8 2l2 2-2 2M4 10l-2-2 2-2" />
                </svg>
              </button>
            )}
          </div>
        )}
        {!isProjectGrp && (
          <button
            onClick={() => useOrbiterStore.getState().dissolveGroup(id)}
            className="text-theme-muted hover:text-theme-tertiary transition text-xs"
            title="Ungroup all"
          >
            &#10005;
          </button>
        )}
        {isProjectGrp && projectTab && (
          <div className="flex items-center gap-1 nodrag">
            <button
              onClick={() => useOrbiterStore.getState().dismissProject(projectTab.cardId)}
              title="Close Project"
              className="p-0.5 text-theme-faint hover:text-status-error hover:bg-status-error/10 rounded transition"
            >
              <svg viewBox="0 0 16 16" fill="none" className="w-3 h-3" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
                <path d="M4 4l8 8M12 4l-8 8" />
              </svg>
            </button>
          </div>
        )}
      </div>

      {/* Main content area — horizontal split when editors are docked */}
      <div className="flex flex-1 overflow-hidden">
        {/* Left docked editor */}
        {dockedLeft && (
          <DockedEditorPanel editor={dockedLeft} side="left" hostNodeId={id} />
        )}

        {/* Group tabs + active tab content (center) */}
        <div className="flex-1 flex flex-col overflow-hidden min-w-0">
          {/* Tab bar */}
          <div className="flex items-center border-b border-border-subtle bg-surface-elevated/50 shrink-0 overflow-x-auto">
            {group.tabs.map((tab, i) => {
              const isActive = i === group.activeTabIndex
              const icon = TAB_ICONS[tab.typeId] || '\u25CF'
              const label = getTabLabel(tab.typeId, tab.cardId, state)
              return (
                <div
                  key={tab.cardId}
                  className={`group flex items-center gap-1 px-2.5 py-1.5 text-[11px] cursor-pointer border-r border-border-subtle transition shrink-0 ${
                    isActive
                      ? 'bg-surface-card text-theme-primary'
                      : 'text-theme-muted hover:text-theme-secondary hover:bg-surface-card/50'
                  }`}
                  onClick={() => setActiveGroupTab(id, i)}
                >
                  <span className="text-[10px]">{icon}</span>
                  <span className="truncate max-w-[100px]">{label}</span>
                  {tab.typeId === 'planQueueCard' && <QueueTabBadge cardId={tab.cardId} />}
                  {/* Split button — hidden for project cards and permanent tabs in project groups */}
                  {tab.typeId !== 'projectCard' && !(isProjectGrp && tab.typeId === 'quickCommandsCard') && (
                    <button
                      onClick={(e) => { e.stopPropagation(); splitTabToStandalone(id, i) }}
                      className="opacity-0 group-hover:opacity-100 text-theme-muted hover:text-theme-secondary transition ml-0.5"
                      title="Detach tab"
                    >
                      <svg viewBox="0 0 12 12" className="w-2.5 h-2.5" fill="none" stroke="currentColor" strokeWidth="1.5">
                        <path d="M8 2l2 2-2 2M4 10l-2-2 2-2" strokeLinecap="round" strokeLinejoin="round" />
                      </svg>
                    </button>
                  )}
                  {/* Close button — hidden for project cards and permanent tabs in project groups */}
                  {tab.typeId !== 'projectCard' && !(isProjectGrp && tab.typeId === 'quickCommandsCard') && (
                    <button
                      onClick={(e) => { e.stopPropagation(); removeTabFromGroup(id, i) }}
                      className="opacity-0 group-hover:opacity-100 text-theme-muted hover:text-status-error transition ml-0.5"
                      title="Close tab"
                    >
                      &#10005;
                    </button>
                  )}
                </div>
              )
            })}
          </div>

          {/* Active tab content */}
          <div className="flex-1 overflow-hidden">
            <GroupContext.Provider value={{ groupId: id }}>
              <ActiveComponent id={activeTab.cardId} data={{}} type={activeTab.typeId} />
            </GroupContext.Provider>
          </div>
        </div>

        {/* Right docked editor */}
        {dockedRight && (
          <DockedEditorPanel editor={dockedRight} side="right" hostNodeId={id} />
        )}
      </div>

      <CardHandles />
      <ResizeGrip onMouseDown={onResizeStart} />
    </div>
  )
}

function QueueTabBadge({ cardId }: { cardId: string }) {
  const badge = useOrbiterStore((s) => {
    const qc = s.planQueueCards[cardId]
    if (!qc) return null
    const queue = s.planQueues[qc.projectId]
    if (!queue) return null
    const active = queue.filter((e) => e.status !== 'completed')
    if (active.length === 0) return null
    const needsAttention = active.some((e) => e.status === 'ready' || e.status === 'stale')
    return { count: active.length, accent: needsAttention }
  })

  if (!badge) return null

  return (
    <span className={`ml-0.5 px-1 py-0 rounded-full text-[8px] font-bold leading-tight ${
      badge.accent
        ? 'bg-accent/20 text-accent'
        : 'bg-border-subtle text-theme-faint'
    }`}>
      {badge.count}
    </span>
  )
}
