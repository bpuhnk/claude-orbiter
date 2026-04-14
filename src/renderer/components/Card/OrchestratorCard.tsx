// ─── Orchestrator Card ───

import { useState, useCallback, useMemo, useEffect, useRef } from 'react'
import { type NodeProps } from '@xyflow/react'
import ReactMarkdown from 'react-markdown'
import remarkGfm from 'remark-gfm'
import rehypeHighlight from 'rehype-highlight'
import { useOrbiterStore } from '../../stores/orbiter-store'
import { useResizable } from '../../hooks/useResizable'
import { CardHandles } from './CardHandles'
import { ResizeGrip } from './ResizeGrip'
import { PhaseRow } from './PhaseRow'
import { StrategyReview } from './StrategyReview'
import { RecoveryStrategyReview } from './RecoveryStrategyReview'
import { ConfigurationPanel } from './ConfigurationPanel'
import type { OrchestratorEntry } from '../../../shared/orchestrator-types'

export function OrchestratorCard({ id }: NodeProps) {
  const orch = useOrbiterStore((s) => s.orchestrators[id])
  const dismissOrchestrator = useOrbiterStore((s) => s.dismissOrchestrator)
  const startWorkflow = useOrbiterStore((s) => s.startWorkflow)
  const pauseWorkflow = useOrbiterStore((s) => s.pauseWorkflow)
  const resumeWorkflow = useOrbiterStore((s) => s.resumeWorkflow)
  const approveStrategy = useOrbiterStore((s) => s.approveStrategy)
  const rejectStrategy = useOrbiterStore((s) => s.rejectStrategy)
  const quickRetry = useOrbiterStore((s) => s.quickRetry)
  const retryWithRecovery = useOrbiterStore((s) => s.retryWithRecovery)
  const approveRecoveryStrategy = useOrbiterStore((s) => s.approveRecoveryStrategy)
  const rejectRecoveryStrategy = useOrbiterStore((s) => s.rejectRecoveryStrategy)

  const [showLog, setShowLog] = useState(orch?.status !== 'completed')
  const prevStatusRef = useRef(orch?.status)
  useEffect(() => {
    if (prevStatusRef.current !== 'completed' && orch?.status === 'completed') {
      setShowLog(false)
    }
    prevStatusRef.current = orch?.status
  }, [orch?.status])

  const onResizeEnd = useCallback(
    (s: { width: number; height: number }) => useOrbiterStore.getState().updateNodeSize(id, s),
    [id],
  )
  const { size, onResizeStart } = useResizable({
    defaultWidth: 420, defaultHeight: 500, initialSize: orch?.size, onResizeEnd,
  })

  if (!orch) return null

  const completedCount = orch.phases.filter((p) => p.status === 'done' || p.status === 'skipped').length
  const totalCount = orch.phases.length
  const runningPhase = orch.phases.find((p) =>
    p.status === 'dev-running' || p.status === 'review-running' || p.status === 'retrying'
  )
  const isCompleted = orch.status === 'completed'

  // Extract the final brain summary (last brain-summary entry) for completed state
  const finalSummary = useMemo(() => {
    if (!isCompleted) return null
    const summaries = orch.activityLog.filter((e) => e.type === 'brain-summary')
    return summaries.length > 0 ? summaries[summaries.length - 1].message : null
  }, [isCompleted, orch.activityLog])

  return (
    <div
      role="region"
      aria-label={`Orchestrator: ${orch.label}`}
      className="relative rounded-xl border border-border bg-surface-card shadow-2xl shadow-black/30 flex flex-col overflow-hidden"
      style={{ width: size.width, height: size.height }}
    >
      <CardHandles />

      {/* Header */}
      <div className="drag-handle__orchestrator flex items-center justify-between px-3 py-2 border-b border-border cursor-grab select-none flex-shrink-0">
        <div className="flex items-center gap-2 min-w-0">
          <span className="text-sm">{'\u{1F3AF}'}</span>
          <span className="text-xs font-semibold text-theme-primary truncate">{orch.label}</span>
          <StatusBadge status={orch.status} />
        </div>
        <div className="flex items-center gap-1 flex-shrink-0">
          {orch.status === 'idle' && orch.phases.length > 0 && (
            <ActionButton onClick={() => startWorkflow(id)} title="Start">
              {'\u25B6'}
            </ActionButton>
          )}
          {orch.status === 'running' && (
            <ActionButton onClick={() => pauseWorkflow(id)} title="Pause">
              {'\u23F8'}
            </ActionButton>
          )}
          {orch.status === 'paused' && (
            <ActionButton onClick={() => resumeWorkflow(id)} title="Resume">
              {'\u25B6'}
            </ActionButton>
          )}
          {orch.status === 'error' && (
            <>
              <ActionButton onClick={() => quickRetry(id)} title="Quick Retry">
                {'\u26A1'}
              </ActionButton>
              {orch.subPlans.length === 0 && (
                <ActionButton onClick={() => retryWithRecovery(id)} title="Recovery Plan">
                  {'\u{1F9E0}'}
                </ActionButton>
              )}
            </>
          )}
          <ActionButton onClick={() => dismissOrchestrator(id)} title="Close" danger>
            {'\u2715'}
          </ActionButton>
        </div>
      </div>

      {/* Status Bar */}
      {(orch.phases.length > 0 || orch.subPlans.length > 0 || (orch.status !== 'waiting-for-plan' && orch.status !== 'configuring')) && (
        <div className="flex items-center gap-2 px-3 py-1.5 border-b border-border-subtle text-[10px] text-theme-muted flex-shrink-0">
          <span className="px-1 py-0.5 rounded bg-border-subtle text-theme-faint font-mono text-[9px]">
            {orch.config.engineType.toUpperCase()}
          </span>
          {orch.config.monolithMode && orch.subPlans.length > 0 && (
            <span className="px-1 py-0.5 rounded bg-purple-500/10 text-purple-400 font-mono text-[9px]">
              MONOLITH
            </span>
          )}
          {orch.subPlans.length > 0 && (
            <span>Sub-plan {orch.subPlans.filter((sp) => sp.status === 'completed').length}/{orch.subPlans.length}</span>
          )}
          {orch.phases.length > 0 && <span>Phase {completedCount}/{totalCount}</span>}
          {runningPhase && (
            <>
              <span className="text-theme-faint">&middot;</span>
              <span className="truncate">{runningPhase.title}</span>
            </>
          )}
          {orch.status === 'completed' && <span className="text-emerald-400 font-medium">Complete</span>}
          {orch.status === 'error' && <span className="text-red-400 font-medium">Error</span>}
          <span className="ml-auto flex items-center gap-2 flex-shrink-0">
            {totalCost(orch) > 0 && (
              <span className="font-mono">${totalCost(orch).toFixed(2)}</span>
            )}
            <span className="text-theme-faint">{formatElapsed(orch.createdAt)}</span>
          </span>
        </div>
      )}

      {/* Body */}
      <div className="flex-1 overflow-y-auto min-h-0 nodrag nowheel">
        {/* Configuration State — User configures before analysis */}
        {orch.status === 'configuring' && (
          <ConfigurationPanel
            orchestratorId={id}
            config={orch.config}
            hasPlan={!!orch.rawPlan}
            planText={orch.rawPlan}
          />
        )}

        {/* Queued State — waiting for active orchestrator to complete */}
        {orch.status === 'queued' && (
          <QueuedStatePanel orchestratorId={id} orch={orch} />
        )}

        {/* Analyzing State — Brain working */}
        {orch.status === 'analyzing' && (
          <div className="flex flex-col items-center justify-center h-full px-4 text-center gap-3">
            <div className="animate-spin text-2xl">{'\u{1F9E0}'}</div>
            <p className="text-xs text-theme-secondary font-medium">Brain analyzing plan...</p>
            <p className="text-[10px] text-theme-faint">
              The orchestrator brain is reading the codebase and designing an execution strategy.
            </p>
          </div>
        )}

        {/* Strategy Review State */}
        {orch.status === 'strategy-review' && orch.strategy && (
          <StrategyReview
            strategy={orch.strategy}
            onApprove={() => approveStrategy(id)}
            onReject={() => rejectStrategy(id)}
          />
        )}

        {/* Recovery Analyzing State — Brain re-analyzing */}
        {orch.status === 'recovery-analyzing' && (
          <div className="flex flex-col items-center justify-center h-full px-4 text-center gap-3">
            <div className="animate-spin text-2xl">{'\u{1F9E0}'}</div>
            <p className="text-xs text-purple-400 font-medium">Recovery analysis...</p>
            <p className="text-[10px] text-theme-faint">
              Brain is analyzing the partially-modified codebase and generating a recovery plan.
            </p>
          </div>
        )}

        {/* Recovery Strategy Review State */}
        {orch.status === 'recovery-review' && orch.recoveryStrategy && (
          <RecoveryStrategyReview
            recovery={orch.recoveryStrategy}
            onApprove={() => approveRecoveryStrategy(id)}
            onReject={() => rejectRecoveryStrategy(id)}
          />
        )}

        {/* Error Banner — shows the most recent error prominently */}
        {orch.status === 'error' && (() => {
          const lastError = [...orch.activityLog].reverse().find((e) => e.type === 'error')
          return lastError ? (
            <div className="mx-2 mt-2 px-3 py-2 rounded bg-red-500/10 border border-red-500/20">
              <p className="text-[10px] text-red-400 font-medium mb-0.5">Last Error</p>
              <p className="text-[10px] text-red-300/80 leading-relaxed">{lastError.message}</p>
            </div>
          ) : null
        })()}

        {/* Sub-Plan List (monolith mode) */}
        {orch.subPlans.length > 0 && !isCompleted && (
          <div>
            {orch.subPlans.map((sp) => (
              <SubPlanRow key={sp.id} subPlan={sp} />
            ))}
          </div>
        )}

        {/* Phase List — hidden when completed (collapsed into activity log) */}
        {orch.phases.length > 0 && !isCompleted && (
          <div>
            {orch.phases.map((phase) => (
              <PhaseRow key={phase.id} phase={phase} engineType={orch.config.engineType} workflowId={orch.workflowId} orchestratorId={id} hiddenChildIds={orch.hiddenChildIds} />
            ))}
          </div>
        )}

        {/* Completed: Final Summary */}
        {isCompleted && finalSummary && (
          <div className="border-t border-border-subtle">
            <div className="px-3 py-3 markdown-body text-[11px] text-theme-primary overflow-y-auto">
              <ReactMarkdown remarkPlugins={[remarkGfm]} rehypePlugins={[rehypeHighlight]}>
                {finalSummary}
              </ReactMarkdown>
            </div>
          </div>
        )}

        {/* Activity Log — collapsed by default when completed */}
        {orch.activityLog.length > 0 && (
          <div className="border-t border-border-subtle">
            <button
              onClick={() => setShowLog(!showLog)}
              className="flex items-center justify-between w-full px-3 py-1.5 text-[10px] text-theme-muted hover:text-theme-secondary transition"
            >
              <span className="font-medium">
                {isCompleted ? `${completedCount} steps completed` : 'Activity Log'}
              </span>
              <span>{showLog ? '\u25BC' : '\u25B6'} {orch.activityLog.length}</span>
            </button>
            {showLog && (
              <div className="px-3 pb-2 max-h-[150px] overflow-y-auto">
                {orch.activityLog.slice().reverse().map((entry) => {
                  const isBrain = entry.type.startsWith('brain-') || entry.type === 'strategy-approved'
                  return (
                    <div key={entry.id} className="flex items-start gap-2 py-0.5">
                      <span className="text-[9px] text-theme-faint flex-shrink-0 font-mono w-10">
                        {new Date(entry.timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                      </span>
                      <span className={`text-[10px] ${isBrain ? 'text-purple-400' : 'text-theme-muted'}`}>
                        {isBrain ? '\u{1F9E0} ' : ''}{entry.message}
                      </span>
                    </div>
                  )
                })}
              </div>
            )}
          </div>
        )}
      </div>

      <ResizeGrip onMouseDown={onResizeStart} />
    </div>
  )
}

// ─── Sub-components ───

function StatusBadge({ status }: { status: string }) {
  const colors: Record<string, string> = {
    'idle': 'bg-blue-500/10 text-blue-400',
    'configuring': 'bg-cyan-500/10 text-cyan-400',
    'queued': 'bg-indigo-500/10 text-indigo-400',
    'waiting-for-plan': 'bg-yellow-500/10 text-yellow-400',
    'analyzing': 'bg-purple-500/10 text-purple-400',
    'strategy-review': 'bg-amber-500/10 text-amber-400',
    'running': 'bg-emerald-500/10 text-emerald-400',
    'paused': 'bg-orange-500/10 text-orange-400',
    'completed': 'bg-emerald-500/10 text-emerald-400',
    'error': 'bg-red-500/10 text-red-400',
    'recovery-analyzing': 'bg-purple-500/10 text-purple-400',
    'recovery-review': 'bg-amber-500/10 text-amber-400',
  }
  const labels: Record<string, string> = {
    'idle': 'Ready',
    'configuring': 'Configure',
    'queued': 'Queued',
    'waiting-for-plan': 'Waiting',
    'analyzing': 'Analyzing',
    'strategy-review': 'Review Strategy',
    'running': 'Running',
    'paused': 'Paused',
    'completed': 'Done',
    'error': 'Error',
    'recovery-analyzing': 'Recovery...',
    'recovery-review': 'Recovery Review',
  }
  return (
    <span className={`text-[9px] px-1.5 py-0.5 rounded font-medium ${colors[status] || ''}`}>
      {labels[status] || status}
    </span>
  )
}

function formatElapsed(createdAt: number): string {
  const mins = Math.floor((Date.now() - createdAt) / 60000)
  if (mins < 1) return '<1m'
  if (mins < 60) return `${mins}m`
  return `${Math.floor(mins / 60)}h ${mins % 60}m`
}

function totalCost(orch: OrchestratorEntry): number {
  return orch.brainCostUsd + orch.phases.reduce((sum, p) => sum + (p.devCostUsd || 0) + (p.reviewCostUsd || 0), 0)
}

function SubPlanRow({ subPlan }: { subPlan: import('../../../shared/orchestrator-types').SubPlanDefinition }) {
  const zoomToNode = useOrbiterStore((s) => s.zoomToNode)
  const statusColors: Record<string, string> = {
    pending: 'text-theme-faint',
    running: 'text-blue-400',
    completed: 'text-emerald-400',
    error: 'text-red-400',
    skipped: 'text-theme-faint',
  }
  const statusIcons: Record<string, string> = {
    pending: '\u23F3',
    running: '\u{1F3AF}',
    completed: '\u2705',
    error: '\u274C',
    skipped: '\u23ED',
  }

  return (
    <div className="border-b border-border-subtle last:border-b-0">
      <div className="flex items-center gap-2 px-3 py-1.5 text-xs">
        <span className={`text-sm ${subPlan.status === 'running' ? 'animate-pulse' : ''} ${statusColors[subPlan.status] || ''}`}>
          {statusIcons[subPlan.status] || '\u23F3'}
        </span>
        <span className="flex-1 truncate text-theme-primary font-medium">{subPlan.title}</span>
        <span className="text-[9px] text-theme-faint">{subPlan.phases.length} phases</span>
        {subPlan.childOrchestratorId && (
          <button
            onClick={() => zoomToNode(subPlan.childOrchestratorId!)}
            className="text-[9px] px-1.5 py-0.5 rounded bg-purple-500/10 text-purple-400 hover:bg-purple-500/20 transition"
          >
            {subPlan.childOrchestratorId}
          </button>
        )}
      </div>
    </div>
  )
}

function QueuedStatePanel({ orchestratorId, orch }: { orchestratorId: string; orch: OrchestratorEntry }) {
  const zoomToNode = useOrbiterStore((s) => s.zoomToNode)
  const startQueuedPlan = useOrbiterStore((s) => s.startQueuedPlan)
  const removeFromQueue = useOrbiterStore((s) => s.removeFromQueue)

  // Find the queue entry for this orchestrator
  const queueEntry = useOrbiterStore((s) => {
    if (!orch.projectId) return null
    const queue = s.planQueues[orch.projectId]
    return queue?.find((e) => e.orchestratorId === orchestratorId) || null
  })

  // Find the active orchestrator's label for display
  const activeOrchLabel = useOrbiterStore((s) => {
    if (!orch.projectId) return null
    const active = Object.values(s.orchestrators).find(
      (o) => o.projectId === orch.projectId && o.id !== orchestratorId &&
        ['analyzing', 'strategy-review', 'running', 'recovery-analyzing', 'recovery-review'].includes(o.status)
    )
    return active?.label || null
  })

  const isReady = queueEntry?.status === 'ready'
  const isStale = queueEntry?.status === 'stale'
  const position = queueEntry ? queueEntry.position + 1 : '?'

  return (
    <div className="flex flex-col gap-3 px-4 py-4">
      {/* Queue position */}
      <div className="flex items-center gap-2">
        <span className="text-2xl">{isReady ? '\u2705' : isStale ? '\u26A0\uFE0F' : '\u23F3'}</span>
        <div>
          <p className="text-xs font-medium text-theme-primary">
            {isReady ? 'Ready to start' : isStale ? 'Files changed since plan was written' : `Queued (#${position})`}
          </p>
          {!isReady && !isStale && activeOrchLabel && (
            <p className="text-[10px] text-theme-faint">Waiting for {activeOrchLabel} to complete</p>
          )}
        </div>
      </div>

      {/* Config summary */}
      <div className="grid grid-cols-2 gap-x-4 gap-y-1 text-[10px] text-theme-muted px-1">
        <span>Dev Model</span>
        <span className="text-theme-secondary font-mono">{orch.config.devModel.split('-').slice(-2).join('-')}</span>
        <span>Review</span>
        <span className="text-theme-secondary">{orch.config.reviewEnabled ? 'Enabled' : 'Disabled'}</span>
        <span>Engine</span>
        <span className="text-theme-secondary font-mono">{orch.config.engineType.toUpperCase()}</span>
        {orch.config.monolithMode && (
          <>
            <span>Mode</span>
            <span className="text-purple-400 font-mono">Monolith</span>
          </>
        )}
      </div>

      {/* Staleness report */}
      {isStale && queueEntry?.stalenessReport && (
        <div className="rounded bg-amber-500/10 border border-amber-500/20 px-3 py-2">
          <p className="text-[10px] text-amber-400 font-medium mb-1">
            {queueEntry.stalenessReport.conflictingFiles.length} file(s) overlap with changes
          </p>
          <div className="space-y-0.5">
            {queueEntry.stalenessReport.conflictingFiles.map((f) => (
              <p key={f} className="text-[9px] text-amber-300/70 font-mono truncate">{f}</p>
            ))}
          </div>
        </div>
      )}

      {/* Navigate to planner */}
      {orch.plannerCardId && (
        <button
          onClick={() => zoomToNode(orch.plannerCardId!)}
          className="text-[10px] text-accent hover:text-accent/80 transition text-left"
        >
          View plan in planner card &rarr;
        </button>
      )}

      {/* Actions */}
      <div className="flex gap-2">
        {(isReady || isStale) && orch.projectId && queueEntry && (
          <button
            onClick={() => startQueuedPlan(orch.projectId!, queueEntry.id)}
            className="flex-1 text-[11px] px-3 py-1.5 rounded bg-emerald-500/20 text-emerald-400 hover:bg-emerald-500/30 transition font-medium"
          >
            {isStale ? 'Start Anyway' : 'Start'}
          </button>
        )}
        {isStale && orch.plannerCardId && (
          <button
            onClick={() => zoomToNode(orch.plannerCardId!)}
            className="flex-1 text-[11px] px-3 py-1.5 rounded bg-amber-500/10 text-amber-400 hover:bg-amber-500/20 transition font-medium"
          >
            Re-audit
          </button>
        )}
        {orch.projectId && queueEntry && (
          <button
            onClick={() => removeFromQueue(orch.projectId!, queueEntry.id)}
            className="text-[11px] px-3 py-1.5 rounded bg-red-500/10 text-red-400 hover:bg-red-500/20 transition"
          >
            Cancel
          </button>
        )}
      </div>
    </div>
  )
}

function ActionButton({ onClick, title, danger, children }: {
  onClick: () => void; title: string; danger?: boolean; children: React.ReactNode
}) {
  return (
    <button
      onClick={onClick}
      title={title}
      className={`rounded p-1 text-xs transition ${
        danger
          ? 'text-theme-muted hover:text-status-error hover:bg-status-error/10'
          : 'text-theme-muted hover:text-theme-secondary hover:bg-border-subtle'
      }`}
    >
      {children}
    </button>
  )
}
