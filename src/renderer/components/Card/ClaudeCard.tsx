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
import { StrategyReview } from './StrategyReview'
import { CardTicker } from './CardTicker'
import { useNodeScale } from './FontScaleControl'

const terminalStatuses = new Set(['completed', 'error', 'stopped'])

function hasPlanReady(messages: import('../../../shared/types').ConversationMessage[]): boolean {
  return messages.some((m) =>
    m.role === 'assistant' && m.content.some((c) => c.type === 'tool_use' && c.name === 'ExitPlanMode')
  )
}

export function ClaudeCard({ id }: NodeProps) {
  const card = useOrbiterStore((s) => s.cards[id])
  const linkedOrch = useOrbiterStore((s) => {
    const orchId = s.cards[id]?.orchestratorId
    return orchId ? s.orchestrators[orchId] : null
  })
  const approveStrategy = useOrbiterStore((s) => s.approveStrategy)
  const rejectStrategy = useOrbiterStore((s) => s.rejectStrategy)
  const inFocusMode = useOrbiterStore((s) =>
    s.focusModeProjectId !== null && s.focusModeBottomTabs.some((t) => t.cardId === id)
  )
  const [expanded, setExpanded] = useState(card?.spawnCollapsed ?? false)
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

  // Sync expanded state when spawnCollapsed changes (e.g. planner auto-collapses on strategy approval)
  useEffect(() => {
    if (card?.spawnCollapsed) setExpanded(true)
  }, [card?.spawnCollapsed])

  if (!card) return null

  const isDead = terminalStatuses.has(card.status)
  const isSubAgent = card.parentCardId !== null
  const isCollapsed = isDead ? !expanded : expanded
  const isBrainMode = linkedOrch && (linkedOrch.status === 'analyzing' || linkedOrch.status === 'strategy-review')

  return (
    <div
      role="region"
      aria-label={`Claude card: ${card.label}`}
      className={`relative rounded-xl border bg-surface-card shadow-2xl shadow-black/30 transition-opacity duration-300 flex flex-col ${
        isDead && !expanded ? 'opacity-50 border-border-subtle' : 'opacity-100 border-border'
      } ${isBrainMode ? 'ring-1 ring-purple-500/30' : ''}`}
      style={{ width: size.width, minWidth: isCollapsed ? 280 : undefined, height: isCollapsed ? 'auto' : size.height, fontSize: `${16 * scale}px` }}
    >
      <CardHandles />

      {isCollapsed ? (
        <div className="drag-handle__claude">
          <CardTicker
            card={card}
            isBrainMode={!!isBrainMode}
            orchStatus={linkedOrch?.status}
            onToggleCollapse={() => setExpanded(!expanded)}
            onDismiss={() => useOrbiterStore.getState().dismissCard(id)}
            onZoomToFit={() => useOrbiterStore.getState().zoomToNode(id)}
          />
        </div>
      ) : (
        <div className="drag-handle__claude flex-shrink-0">
          <CardHeader
            card={{ ...card, label: isBrainMode ? `${card.label} — Orchestrating` : card.label }}
            collapsed={isCollapsed}
            onToggleCollapse={() => setExpanded(!expanded)}
            onDismiss={() => useOrbiterStore.getState().dismissCard(id)}
            onRename={(label) => useOrbiterStore.getState().renameNode(id, label)}
            onZoomToFit={() => useOrbiterStore.getState().zoomToNode(id)}
            onReset={card.templateId?.includes('planner') ? () => useOrbiterStore.getState().resetCard(id) : undefined}
            alwaysDismissable
          />
        </div>
      )}
      <div className="nodrag nowheel flex flex-col flex-1 min-h-0 overflow-hidden" style={{ display: isCollapsed ? 'none' : undefined }}>
        {inFocusMode ? (
          <div className="flex items-center justify-center h-full text-theme-faint text-xs">
            Viewing in Focus Mode
          </div>
        ) : isBrainMode ? (
          <BrainModeContent
            orch={linkedOrch}
            onApprove={() => approveStrategy(linkedOrch.id)}
            onReject={() => rejectStrategy(linkedOrch.id)}
          />
        ) : (
          <>
            {card.pinnedFiles.length > 0 && (
              <PinnedFiles cardId={id} pinnedFiles={card.pinnedFiles} projectPath={card.cwd} />
            )}
            <CardBody card={card} />
            {card.status === 'idle' && hasPlanReady(card.messages) && !card.orchestratorId && (
              <ImplementButton cardId={id} />
            )}
            {!card.isTutorial && !isSubAgent && (card.status === 'spawning' || card.status === 'running' || card.status === 'idle' || card.status === 'error') && <CardInput card={card} />}
          </>
        )}
      </div>

      {!isCollapsed && <ResizeGrip onMouseDown={onResizeStart} />}
    </div>
  )
}

function BrainModeContent({ orch, onApprove, onReject }: {
  orch: import('../../../shared/orchestrator-types').OrchestratorEntry
  onApprove: () => void
  onReject: () => void
}) {
  const [showLog, setShowLog] = useState(true)

  if (orch.status === 'strategy-review' && orch.strategy) {
    return <StrategyReview strategy={orch.strategy} onApprove={onApprove} onReject={onReject} />
  }

  // Analyzing state
  return (
    <div className="flex flex-col flex-1 min-h-0">
      <div className="flex flex-col items-center justify-center px-4 py-6 text-center gap-3">
        <div className="animate-spin text-2xl">{'\u{1F9E0}'}</div>
        <p className="text-xs text-purple-400 font-medium">Orchestrating Developers...</p>
        <p className="text-[10px] text-theme-faint">
          Analyzing the codebase and designing an execution strategy.
        </p>
      </div>

      {/* Brain activity log */}
      {orch.activityLog.length > 0 && (
        <div className="border-t border-border-subtle flex-1 min-h-0">
          <button
            onClick={() => setShowLog(!showLog)}
            className="flex items-center justify-between w-full px-3 py-1.5 text-[10px] text-theme-muted hover:text-theme-secondary transition"
          >
            <span className="font-medium">Brain Activity</span>
            <span>{showLog ? '\u25BC' : '\u25B6'} {orch.activityLog.length}</span>
          </button>
          {showLog && (
            <div className="px-3 pb-2 max-h-[200px] overflow-y-auto">
              {orch.activityLog.slice().reverse().map((entry) => (
                <div key={entry.id} className="flex items-start gap-2 py-0.5">
                  <span className="text-[9px] text-theme-faint flex-shrink-0 font-mono w-10">
                    {new Date(entry.timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                  </span>
                  <span className="text-[10px] text-purple-400">
                    {'\u{1F9E0}'} {entry.message}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  )
}

function ImplementButton({ cardId }: { cardId: string }) {
  const card = useOrbiterStore((s) => s.cards[cardId])
  const connections = useOrbiterStore((s) => s.connections)
  const projects = useOrbiterStore((s) => s.projects)
  const createOrchestrator = useOrbiterStore((s) => s.createOrchestrator)
  const receivePlan = useOrbiterStore((s) => s.receivePlan)
  const zoomToNode = useOrbiterStore((s) => s.zoomToNode)

  const handleClick = () => {
    if (!card) return
    // Extract last assistant message that contains text (skip tool_use-only messages like ExitPlanMode)
    let planText = ''
    for (let i = card.messages.length - 1; i >= 0; i--) {
      if (card.messages[i].role === 'assistant') {
        const text = card.messages[i].content
          .filter((c): c is { type: 'text'; text: string } => c.type === 'text')
          .map((c) => c.text)
          .join('\n')
        if (text) {
          planText = text
          break
        }
      }
    }
    if (!planText) return

    // Find project connected to this planner card
    const parentProjectId = connections.find((c) => c.target === cardId && projects[c.source])?.source
    const orchId = createOrchestrator(cardId, parentProjectId)
    receivePlan(orchId, planText)
  }

  return (
    <div className="px-3 py-2 border-t border-border-subtle flex-shrink-0">
      <button
        onClick={handleClick}
        className="w-full rounded-md px-3 py-1.5 text-xs font-medium bg-accent text-white hover:bg-accent/80 transition flex items-center justify-center gap-2"
      >
        <span>{'\u{1F3AF}'}</span>
        Implement with Orchestrator
      </button>
    </div>
  )
}
