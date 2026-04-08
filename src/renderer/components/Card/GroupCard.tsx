// ─── GroupCard ───
// Tabbed container that renders grouped cards. Each tab shows one member card.

import { type NodeProps } from '@xyflow/react'
import { useOrbiterStore } from '../../stores/orbiter-store'
import { useResizable } from '../../hooks/useResizable'
import { CardHandles } from './CardHandles'
import { ResizeGrip } from './ResizeGrip'
import { GroupContext } from './GroupContext'
import { getCardType } from '../../stores/card-registry'

// Icons per card typeId
const TAB_ICONS: Record<string, string> = {
  projectCard: '\u{1F4C1}',
  databaseCard: '\u{1F5C4}',
  quickCommandsCard: '\u26A1',
  terminalCard: '\u{1F4BB}',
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
  return typeId
}

export function GroupCard({ id }: NodeProps) {
  const group = useOrbiterStore((s) => s.groups[id])
  const setActiveGroupTab = useOrbiterStore((s) => s.setActiveGroupTab)
  const removeTabFromGroup = useOrbiterStore((s) => s.removeTabFromGroup)
  const splitTabToStandalone = useOrbiterStore((s) => s.splitTabToStandalone)

  const initialSize = group?.size
  const { size, onResizeStart } = useResizable({
    defaultWidth: 480, defaultHeight: 500,
    minWidth: 360, minHeight: 300,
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
  const title = projectTab
    ? state.projects[projectTab.cardId]?.name || 'Workspace'
    : group.category === 'terminal'
      ? 'Terminals'
      : 'Group'

  return (
    <div
      className="rounded-xl border border-border bg-surface-card shadow-card overflow-hidden flex flex-col"
      style={{ width: size.width, height: size.height }}
    >
      {/* Drag handle + title */}
      <div className="drag-handle__group flex items-center gap-2 px-3 py-1.5 bg-surface-elevated border-b border-border-subtle cursor-grab select-none shrink-0">
        <span className="text-xs font-medium text-theme-primary truncate flex-1">{title}</span>
        <button
          onClick={() => useOrbiterStore.getState().dissolveGroup(id)}
          className="text-theme-muted hover:text-theme-tertiary transition text-xs"
          title="Ungroup all"
        >
          &#10005;
        </button>
      </div>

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
              {/* Split button (not for project cards) */}
              {tab.typeId !== 'projectCard' && (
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
              {/* Close button (not for project cards) */}
              {tab.typeId !== 'projectCard' && (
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

      <CardHandles />
      <ResizeGrip onMouseDown={onResizeStart} />
    </div>
  )
}
