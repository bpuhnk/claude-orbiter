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
import { ConfigurationPanel } from './ConfigurationPanel'
import { CardTicker } from './CardTicker'
import { DockedToolPanel } from './DockedToolPanel'
import { useNodeScale } from './FontScaleControl'

const terminalStatuses = new Set(['completed', 'error', 'stopped'])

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
  // `expanded` inverts meaning on dead cards: alive → expanded=true means ticker, dead → expanded=true means full.
  // Seed so initial isCollapsed matches persisted card.collapsed (fallback: spawnCollapsed, else false).
  const [expanded, setExpanded] = useState(() => {
    const wantCollapsed = card?.collapsed ?? card?.spawnCollapsed ?? false
    const deadAtMount = card ? terminalStatuses.has(card.status) : false
    return deadAtMount ? !wantCollapsed : wantCollapsed
  })
  const toggleCardCollapseAction = useOrbiterStore((s) => s.toggleCardCollapse)
  const toggleCollapsed = useCallback(() => {
    setExpanded((e) => !e)
    toggleCardCollapseAction(id)
  }, [id, toggleCardCollapseAction])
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
  // Cards with spawnCollapsed stay collapsed even on death (orchestrator/auditor spawned cards)
  useEffect(() => {
    if (!card) return
    const isDead = terminalStatuses.has(card.status)
    if (isDead && !wasDead.current) {
      setExpanded(!card.spawnCollapsed)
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
  const isConfiguringMode = linkedOrch?.status === 'configuring'
  const isBrainMode = linkedOrch && (linkedOrch.status === 'analyzing' || linkedOrch.status === 'strategy-review')
  const isBrainError = linkedOrch?.status === 'error' && !linkedOrch.visible

  const hasDockedTools = card.dockedChildIds.length > 0 && !isCollapsed
  const panelWidth = hasDockedTools
    ? (card.activeDockedChildId ? card.dockedPanelWidth + 32 : 32)
    : 0
  const totalWidth = size.width + panelWidth

  return (
    <div
      role="region"
      aria-label={`Claude card: ${card.label}`}
      className={`relative rounded-xl border bg-surface-card shadow-2xl shadow-black/30 transition-opacity duration-300 flex flex-row ${
        isDead && !expanded ? 'opacity-50 border-border-subtle' : 'opacity-100 border-border'
      } ${isConfiguringMode ? 'ring-1 ring-accent/30' : isBrainMode ? 'ring-1 ring-purple-500/30' : isBrainError ? 'ring-1 ring-red-500/30' : ''}`}
      style={{ width: totalWidth, minWidth: isCollapsed ? 280 : undefined, height: isCollapsed ? 'auto' : size.height, fontSize: `${16 * scale}px` }}
    >
      {/* Main card body */}
      <div className="flex flex-col flex-1 min-w-0 overflow-hidden" style={{ width: size.width }}>
        <CardHandles />

        {isCollapsed ? (
          <div className="drag-handle__claude">
            <CardTicker
              card={card}
              isBrainMode={!!isBrainMode}
              orchStatus={linkedOrch?.status}
              onToggleCollapse={toggleCollapsed}
              onDismiss={() => useOrbiterStore.getState().dismissCard(id)}
              onZoomToFit={() => useOrbiterStore.getState().zoomToNode(id)}
            />
          </div>
        ) : (
          <div className="drag-handle__claude flex-shrink-0">
            <CardHeader
              card={{ ...card, label: isConfiguringMode ? `${card.label} — Configure Orchestrator` : isBrainMode ? `${card.label} — Orchestrating` : isBrainError ? `${card.label} — Brain Error` : card.label }}
              collapsed={isCollapsed}
              onToggleCollapse={toggleCollapsed}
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
          ) : isConfiguringMode ? (
            <ConfigurationPanel
              orchestratorId={linkedOrch.id}
              config={linkedOrch.config}
              hasPlan={!!linkedOrch.rawPlan}
              planText={linkedOrch.rawPlan}
              onCancel={() => useOrbiterStore.getState().dismissOrchestrator(linkedOrch.id)}
            />
          ) : isBrainMode ? (
            <BrainModeContent
              orch={linkedOrch}
              onApprove={() => approveStrategy(linkedOrch.id)}
              onReject={() => rejectStrategy(linkedOrch.id)}
            />
          ) : isBrainError ? (
            <BrainErrorContent
              orch={linkedOrch}
              onRetry={() => {
                useOrbiterStore.getState().confirmConfiguration(linkedOrch.id)
              }}
              onDismiss={() => {
                useOrbiterStore.getState().dismissOrchestrator(linkedOrch.id)
              }}
            />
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

      {/* Docked tool sub-agent panel */}
      {hasDockedTools && <DockedToolPanel parentCardId={id} />}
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

function BrainErrorContent({ orch, onRetry, onDismiss }: {
  orch: import('../../../shared/orchestrator-types').OrchestratorEntry
  onRetry: () => void
  onDismiss: () => void
}) {
  const [showAnalysis, setShowAnalysis] = useState(true)
  const [showLog, setShowLog] = useState(false)
  const lastError = [...orch.activityLog].reverse().find((e) => e.type === 'brain-error')

  // Read the brain card's messages to extract the full analysis text
  const brainAnalysis = useOrbiterStore((s) => {
    if (!orch.brainCardId) return null
    const brainCard = s.cards[orch.brainCardId]
    if (!brainCard) return null
    for (let i = brainCard.messages.length - 1; i >= 0; i--) {
      if (brainCard.messages[i].role === 'assistant') {
        const texts = brainCard.messages[i].content
          .filter((c): c is { type: 'text'; text: string } => c.type === 'text')
          .map((c) => c.text)
        if (texts.length > 0) return texts.join('\n')
      }
    }
    return null
  })

  return (
    <div className="flex flex-col flex-1 min-h-0">
      {/* Error header */}
      <div className="flex items-center gap-2 px-3 py-2 border-b border-red-500/20 bg-red-500/5">
        <span className="text-sm">{'\u26A0\uFE0F'}</span>
        <div className="flex-1 min-w-0">
          <p className="text-[11px] text-red-400 font-medium">Brain Analysis Failed</p>
          {lastError && (
            <p className="text-[10px] text-theme-muted truncate">{lastError.message}</p>
          )}
        </div>
      </div>

      {/* Actions */}
      <div className="px-3 py-2 border-b border-border-subtle flex gap-2">
        <button
          onClick={onRetry}
          className="flex-1 rounded-md px-3 py-1.5 text-xs font-medium bg-accent text-white hover:bg-accent/80 transition"
        >
          Retry
        </button>
        <button
          onClick={onDismiss}
          className="flex-1 rounded-md px-3 py-1.5 text-xs font-medium border border-border text-theme-muted hover:text-theme-secondary hover:border-border-subtle transition"
        >
          Dismiss
        </button>
      </div>

      {/* Brain's final analysis */}
      {brainAnalysis && (
        <div className="border-b border-border-subtle flex-1 min-h-0 flex flex-col">
          <button
            onClick={() => setShowAnalysis(!showAnalysis)}
            className="flex items-center justify-between w-full px-3 py-1.5 text-[10px] text-theme-muted hover:text-theme-secondary transition"
          >
            <span className="font-medium">{'\u{1F9E0}'} Final Analysis</span>
            <span>{showAnalysis ? '\u25BC' : '\u25B6'}</span>
          </button>
          {showAnalysis && (
            <div className="px-3 pb-2 flex-1 min-h-0 overflow-y-auto">
              <pre className="text-[10px] text-theme-secondary whitespace-pre-wrap break-words font-sans leading-relaxed">
                {brainAnalysis}
              </pre>
            </div>
          )}
        </div>
      )}

      {/* Activity log (collapsed by default) */}
      {orch.activityLog.length > 0 && (
        <div className="border-t border-border-subtle flex-shrink-0">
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
                  <span className={`text-[10px] ${entry.type === 'brain-error' ? 'text-red-400' : 'text-purple-400'}`}>
                    {entry.type === 'brain-error' ? '\u274C' : '\u{1F9E0}'} {entry.message}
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

