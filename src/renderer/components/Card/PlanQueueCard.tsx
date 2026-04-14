// ─── Plan Queue Card ───
// Displays queued plans for a project as a tab in the project GroupCard.
// Supports compact (table) and expanded (detail) views.

import { useState } from 'react'
import { type NodeProps } from '@xyflow/react'
import { useOrbiterStore } from '../../stores/orbiter-store'
import type { PlanQueueEntry } from '../../../shared/orchestrator-types'

export function PlanQueueCard({ id }: NodeProps) {
  const queueCard = useOrbiterStore((s) => s.planQueueCards[id])
  const projectId = queueCard?.projectId
  const queue = useOrbiterStore((s) => (projectId ? s.planQueues[projectId] : null) || [])
  const orchestrators = useOrbiterStore((s) => s.orchestrators)
  const zoomToNode = useOrbiterStore((s) => s.zoomToNode)
  const startQueuedPlan = useOrbiterStore((s) => s.startQueuedPlan)
  const removeFromQueue = useOrbiterStore((s) => s.removeFromQueue)
  const reorderQueue = useOrbiterStore((s) => s.reorderQueue)

  const [expandedId, setExpandedId] = useState<string | null>(null)

  if (!queueCard || !projectId) return null

  const sorted = [...queue].sort((a, b) => a.position - b.position)
  const activeEntries = sorted.filter((e) => e.status !== 'completed')
  const completedEntries = sorted.filter((e) => e.status === 'completed')

  if (activeEntries.length === 0 && completedEntries.length === 0) {
    return (
      <div className="flex flex-col items-center justify-center h-full px-6 text-center gap-2">
        <span className="text-2xl">{'\uD83D\uDCCB'}</span>
        <p className="text-xs text-theme-secondary">No plans queued</p>
        <p className="text-[10px] text-theme-faint leading-relaxed">
          Complete a plan and click Orchestrator to get started.
          Plans are automatically queued when another orchestrator is already running.
        </p>
      </div>
    )
  }

  return (
    <div className="flex flex-col h-full overflow-y-auto">
      {/* Active queue entries */}
      {activeEntries.map((entry, idx) => {
        const orch = orchestrators[entry.orchestratorId]
        const isExpanded = expandedId === entry.id
        const planTitle = extractPlanTitle(orch?.rawPlan || '')

        return (
          <QueueRow
            key={entry.id}
            entry={entry}
            orch={orch}
            planTitle={planTitle}
            isExpanded={isExpanded}
            isFirst={idx === 0}
            isLast={idx === activeEntries.length - 1}
            projectId={projectId}
            onToggleExpand={() => setExpandedId(isExpanded ? null : entry.id)}
            onZoomToPlan={() => orch?.plannerCardId && zoomToNode(orch.plannerCardId)}
            onZoomToOrch={() => orch?.visible && zoomToNode(entry.orchestratorId)}
            onStart={() => startQueuedPlan(projectId, entry.id)}
            onRemove={() => removeFromQueue(projectId, entry.id)}
            onMoveUp={() => reorderQueue(projectId, entry.id, entry.position - 1)}
            onMoveDown={() => reorderQueue(projectId, entry.id, entry.position + 1)}
          />
        )
      })}

      {/* Completed entries (collapsed section) */}
      {completedEntries.length > 0 && (
        <CompletedSection entries={completedEntries} orchestrators={orchestrators} />
      )}
    </div>
  )
}

// ─── Sub-components ───

const STATUS_CONFIG: Record<PlanQueueEntry['status'], { color: string; bg: string; label: string; icon: string }> = {
  queued: { color: 'text-theme-muted', bg: 'bg-border-subtle', label: 'Queued', icon: '\u23F3' },
  ready: { color: 'text-emerald-400', bg: 'bg-emerald-500/10', label: 'Ready', icon: '\u2705' },
  stale: { color: 'text-amber-400', bg: 'bg-amber-500/10', label: 'Stale', icon: '\u26A0\uFE0F' },
  active: { color: 'text-accent', bg: 'bg-accent/10', label: 'Active', icon: '\uD83C\uDFAF' },
  completed: { color: 'text-theme-faint', bg: 'bg-border-subtle', label: 'Done', icon: '\u2714\uFE0F' },
}

interface QueueRowProps {
  entry: PlanQueueEntry
  orch: ReturnType<typeof useOrbiterStore.getState>['orchestrators'][string] | undefined
  planTitle: string
  isExpanded: boolean
  isFirst: boolean
  isLast: boolean
  projectId: string
  onToggleExpand: () => void
  onZoomToPlan: () => void
  onZoomToOrch: () => void
  onStart: () => void
  onRemove: () => void
  onMoveUp: () => void
  onMoveDown: () => void
}

function QueueRow({
  entry, orch, planTitle, isExpanded, isFirst, isLast, projectId,
  onToggleExpand, onZoomToPlan, onZoomToOrch, onStart, onRemove, onMoveUp, onMoveDown,
}: QueueRowProps) {
  const cfg = STATUS_CONFIG[entry.status]
  const costRange = orch?.strategy?.costEstimate?.totalCostRange
  const timeEst = orch?.strategy?.timeEstimate?.estimatedMinutes

  return (
    <div className="border-b border-border-subtle last:border-b-0">
      {/* Compact row — always visible */}
      <div
        className="flex items-center gap-2 px-3 py-2 cursor-pointer hover:bg-surface-elevated/30 transition"
        onClick={onToggleExpand}
      >
        <span className="text-[10px] text-theme-faint font-mono w-4 text-right">{entry.position + 1}</span>
        <span className={`text-sm ${entry.status === 'active' ? 'animate-pulse' : ''}`}>{cfg.icon}</span>
        <span
          className="flex-1 text-[11px] text-theme-primary font-medium truncate cursor-pointer hover:text-accent transition"
          onClick={(e) => { e.stopPropagation(); onZoomToPlan() }}
          title="Navigate to planner card"
        >
          {planTitle}
        </span>
        {costRange && (
          <span className="text-[9px] text-theme-faint font-mono">
            ${costRange.low.toFixed(2)}-${costRange.high.toFixed(2)}
          </span>
        )}
        {timeEst && (
          <span className="text-[9px] text-theme-faint">~{timeEst}m</span>
        )}
        <span className={`text-[9px] px-1.5 py-0.5 rounded font-medium ${cfg.bg} ${cfg.color}`}>
          {cfg.label}
        </span>
        <span className="text-[9px] text-theme-faint">{isExpanded ? '\u25BC' : '\u25B6'}</span>
      </div>

      {/* Expanded detail — toggled */}
      {isExpanded && (
        <div className="px-4 pb-3 space-y-2">
          {/* Config summary */}
          {orch && (
            <div className="grid grid-cols-2 gap-x-4 gap-y-0.5 text-[9px] text-theme-muted">
              <span>Dev</span>
              <span className="font-mono text-theme-secondary">{orch.config.devModel.split('-').slice(-2).join('-')}</span>
              <span>Review</span>
              <span className="text-theme-secondary">{orch.config.reviewEnabled ? `Yes (${orch.config.reviewModel.split('-').slice(-2).join('-')})` : 'No'}</span>
              <span>Engine</span>
              <span className="text-theme-secondary font-mono">{orch.config.engineType.toUpperCase()}</span>
              {orch.config.monolithMode && (
                <>
                  <span>Mode</span>
                  <span className="text-purple-400 font-mono">Monolith</span>
                </>
              )}
            </div>
          )}

          {/* File manifest */}
          {entry.fileManifest.length > 0 && (
            <div>
              <p className="text-[9px] text-theme-faint mb-0.5">{entry.fileManifest.length} file(s) in plan:</p>
              <div className="max-h-16 overflow-y-auto space-y-0.5">
                {entry.fileManifest.map((f) => {
                  const isConflicting = entry.stalenessReport?.conflictingFiles.includes(f)
                  return (
                    <p key={f} className={`text-[9px] font-mono truncate ${isConflicting ? 'text-amber-400' : 'text-theme-muted'}`}>
                      {isConflicting && '\u26A0 '}{f}
                    </p>
                  )
                })}
              </div>
            </div>
          )}

          {/* Staleness warning */}
          {entry.status === 'stale' && entry.stalenessReport && (
            <div className="rounded bg-amber-500/10 border border-amber-500/20 px-2 py-1.5">
              <p className="text-[9px] text-amber-400 font-medium">
                {entry.stalenessReport.conflictingFiles.length} file(s) changed since this plan was written
              </p>
            </div>
          )}

          {/* Active orchestrator progress */}
          {entry.status === 'active' && orch && (
            <div className="flex items-center gap-2 text-[9px]">
              <span className="text-theme-muted">
                Phase {orch.phases.filter((p) => p.status === 'done' || p.status === 'skipped').length}/{orch.phases.length}
              </span>
              {orch.brainCostUsd + orch.phases.reduce((s, p) => s + p.devCostUsd + p.reviewCostUsd, 0) > 0 && (
                <span className="text-theme-faint font-mono">
                  ${(orch.brainCostUsd + orch.phases.reduce((s, p) => s + p.devCostUsd + p.reviewCostUsd, 0)).toFixed(2)}
                </span>
              )}
              {orch.visible && (
                <button
                  onClick={(e) => { e.stopPropagation(); onZoomToOrch() }}
                  className="text-accent hover:text-accent/80 transition"
                >
                  View &rarr;
                </button>
              )}
            </div>
          )}

          {/* Action buttons */}
          <div className="flex gap-1.5 pt-1">
            {(entry.status === 'ready' || entry.status === 'stale') && (
              <button
                onClick={onStart}
                className="text-[10px] px-2.5 py-1 rounded bg-emerald-500/20 text-emerald-400 hover:bg-emerald-500/30 transition font-medium"
              >
                {entry.status === 'stale' ? 'Start Anyway' : 'Start'}
              </button>
            )}
            {entry.status === 'stale' && (
              <button
                onClick={onZoomToPlan}
                className="text-[10px] px-2.5 py-1 rounded bg-amber-500/10 text-amber-400 hover:bg-amber-500/20 transition"
              >
                Re-audit
              </button>
            )}
            {entry.status === 'queued' && (
              <>
                {!isFirst && (
                  <button onClick={onMoveUp} className="text-[10px] px-1.5 py-1 rounded bg-border-subtle text-theme-muted hover:text-theme-secondary transition" title="Move up">
                    {'\u2191'}
                  </button>
                )}
                {!isLast && (
                  <button onClick={onMoveDown} className="text-[10px] px-1.5 py-1 rounded bg-border-subtle text-theme-muted hover:text-theme-secondary transition" title="Move down">
                    {'\u2193'}
                  </button>
                )}
              </>
            )}
            {entry.status !== 'active' && entry.status !== 'completed' && (
              <button
                onClick={onRemove}
                className="text-[10px] px-2.5 py-1 rounded bg-red-500/10 text-red-400 hover:bg-red-500/20 transition ml-auto"
              >
                Remove
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  )
}

function CompletedSection({
  entries,
  orchestrators,
}: {
  entries: PlanQueueEntry[]
  orchestrators: Record<string, ReturnType<typeof useOrbiterStore.getState>['orchestrators'][string]>
}) {
  const [show, setShow] = useState(false)

  return (
    <div className="border-t border-border-subtle">
      <button
        onClick={() => setShow(!show)}
        className="flex items-center justify-between w-full px-3 py-1.5 text-[10px] text-theme-muted hover:text-theme-secondary transition"
      >
        <span className="font-medium">{entries.length} completed</span>
        <span>{show ? '\u25BC' : '\u25B6'}</span>
      </button>
      {show && entries.map((entry) => {
        const orch = orchestrators[entry.orchestratorId]
        const title = extractPlanTitle(orch?.rawPlan || '')
        return (
          <div key={entry.id} className="flex items-center gap-2 px-3 py-1 text-[10px] text-theme-faint">
            <span>{'\u2714\uFE0F'}</span>
            <span className="truncate">{title}</span>
          </div>
        )
      })}
    </div>
  )
}

function extractPlanTitle(rawPlan: string): string {
  if (!rawPlan) return 'Untitled Plan'
  const match = rawPlan.match(/^#\s+(.+)/m)
  return match?.[1]?.trim() || 'Untitled Plan'
}
