import { useState, useCallback, useEffect, useRef } from 'react'
import { type NodeProps } from '@xyflow/react'
import { useOrbiterStore } from '../../stores/orbiter-store'
import { useResizable } from '../../hooks/useResizable'
import { CardHeader } from './CardHeader'
import { CardBody } from './CardBody'
import { CardInput } from './CardInput'
import { PinnedFiles } from './PinnedFiles'
import { CardHandles } from './CardHandles'
import { ResizeGrip } from './ResizeGrip'
import { useNodeScale } from './FontScaleControl'

const terminalStatuses = new Set(['completed', 'error', 'stopped'])

export function ClaudeCard({ id }: NodeProps) {
  const card = useOrbiterStore((s) => s.cards[id])
  const inFocusMode = useOrbiterStore((s) =>
    s.focusModeProjectId !== null && s.focusModeBottomTabs.some((t) => t.cardId === id)
  )
  const [expanded, setExpanded] = useState(false)
  const onResizeEnd = useCallback((s: { width: number; height: number }) => useOrbiterStore.getState().updateNodeSize(id, s), [id])
  const toolCount = card?.allowedTools?.length || 0
  const defaultWidth = card?.engineType === 'sdk' && toolCount > 0
    ? (toolCount > 6 ? 600 : 520)
    : 380
  const { size, onResizeStart } = useResizable({ defaultWidth, defaultHeight: 450, initialSize: card?.size, onResizeEnd })
  const wasDead = useRef(false)
  const scale = useNodeScale(id)

  // Keep card expanded when it transitions from alive → dead (e.g. user clicks Stop)
  // Reset expanded when card comes back alive (e.g. after error recovery)
  useEffect(() => {
    if (!card) return
    const isDead = terminalStatuses.has(card.status)
    if (isDead && !wasDead.current) {
      setExpanded(true)
    } else if (!isDead && wasDead.current) {
      setExpanded(false)
    }
    wasDead.current = isDead
  }, [card?.status])

  if (!card) return null

  const isDead = terminalStatuses.has(card.status)
  const isSubAgent = card.parentCardId !== null
  const isCollapsed = isDead ? !expanded : expanded

  return (
    <div
      role="region"
      aria-label={`Claude card: ${card.label}`}
      className={`relative rounded-xl border bg-surface-card shadow-2xl shadow-black/30 transition-opacity duration-300 flex flex-col ${
        isDead && !expanded ? 'opacity-50 border-border-subtle' : 'opacity-100 border-border'
      }`}
      style={{ width: size.width, height: isCollapsed ? 'auto' : size.height, fontSize: `${16 * scale}px` }}
    >
      <CardHandles />

      <div className="drag-handle__claude flex-shrink-0">
        <CardHeader
          card={card}
          collapsed={isCollapsed}
          onToggleCollapse={() => setExpanded(!expanded)}
          onDismiss={() => useOrbiterStore.getState().dismissCard(id)}
          onRename={(label) => useOrbiterStore.getState().renameNode(id, label)}
          onZoomToFit={() => useOrbiterStore.getState().zoomToNode(id)}
          onReset={card.templateId?.includes('planner') ? () => useOrbiterStore.getState().resetCard(id) : undefined}
          alwaysDismissable
        />
      </div>
      <div className="nodrag nowheel flex flex-col flex-1 min-h-0 overflow-hidden" style={{ display: isCollapsed ? 'none' : undefined }}>
        {inFocusMode ? (
          <div className="flex items-center justify-center h-full text-theme-faint text-xs">
            Viewing in Focus Mode
          </div>
        ) : (
          <>
            {card.pinnedFiles.length > 0 && (
              <PinnedFiles cardId={id} pinnedFiles={card.pinnedFiles} projectPath={card.cwd} />
            )}
            <CardBody card={card} />
            {!card.isTutorial && !isSubAgent && (card.status === 'spawning' || card.status === 'running' || card.status === 'idle' || card.status === 'error') && <CardInput card={card} />}
          </>
        )}
      </div>

      {!isCollapsed && <ResizeGrip onMouseDown={onResizeStart} />}
    </div>
  )
}
