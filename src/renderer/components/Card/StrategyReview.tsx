// ─── Strategy Review ───
// Displayed in OrchestratorCard when status === 'strategy-review'.
// Shows phase DAG, agent manifest, cost/time estimates, approve/reject buttons.

import type { CostRange, ExecutionStrategy } from '../../../shared/orchestrator-types'

interface StrategyReviewProps {
  strategy: ExecutionStrategy
  onApprove: () => void
  onReject: () => void
}

export function StrategyReview({ strategy, onApprove, onReject }: StrategyReviewProps) {
  const { parallelGroups, agentManifest, costEstimate, timeEstimate, brainReasoning } = strategy

  return (
    <div className="flex flex-col gap-0 text-[11px]">
      {/* Header */}
      <div className="px-3 py-2 border-b border-border-subtle">
        <div className="text-[10px] font-semibold text-theme-secondary uppercase tracking-wide">
          Execution Strategy
        </div>
      </div>

      {/* Sub-Plans (monolith mode) */}
      {strategy.subPlans && strategy.subPlans.length > 0 && (
        <div className="px-3 py-2 border-b border-border-subtle">
          <div className="text-[9px] font-medium text-theme-muted uppercase tracking-wide mb-1.5">
            Sub-Plans ({strategy.subPlans.length})
          </div>
          <div className="space-y-1">
            {strategy.subPlans.map((sp, i) => (
              <details key={sp.id}>
                <summary className="flex items-center gap-1.5 cursor-pointer hover:bg-border-subtle/50 rounded px-1 py-0.5 text-[10px]">
                  <span className="text-theme-faint font-mono w-4 flex-shrink-0">S{i + 1}</span>
                  <span className="text-theme-primary font-medium flex-1 truncate">{sp.title}</span>
                  <span className="text-[9px] text-theme-faint">{sp.phases.length} phases</span>
                  {sp.dependsOn.length > 0 && (
                    <span className="text-[9px] text-orange-400">needs {sp.dependsOn.join(', ')}</span>
                  )}
                </summary>
                <div className="pl-6 py-1 space-y-0.5">
                  <p className="text-[10px] text-theme-muted">{sp.description}</p>
                  {sp.phases.map((phase) => (
                    <div key={phase.id} className="flex items-center gap-1 text-[9px] text-theme-faint">
                      <span className="font-mono">{phase.id}</span>
                      <span className="text-theme-muted truncate">{phase.title}</span>
                    </div>
                  ))}
                </div>
              </details>
            ))}
          </div>
        </div>
      )}

      {/* Phase DAG */}
      <div className="px-3 py-2 border-b border-border-subtle">
        <div className="text-[9px] font-medium text-theme-muted uppercase tracking-wide mb-1.5">
          Phase DAG
        </div>
        <div className="space-y-1">
          {parallelGroups.map((group) => {
            const phaseNames = group.phaseIds.map((id) => {
              const phase = strategy.phases.find((p) => p.id === id)
              return phase?.title || id
            })
            const isParallel = group.phaseIds.length > 1
            return (
              <div key={group.groupIndex} className="flex items-center gap-1.5">
                <span className="text-[9px] text-theme-faint font-mono w-4 flex-shrink-0">
                  G{group.groupIndex + 1}
                </span>
                <div className="flex flex-wrap gap-1">
                  {phaseNames.map((name, i) => {
                    const phase = strategy.phases.find((p) => p.id === group.phaseIds[i])
                    const subCount = phase?.subAgents?.length ?? 0
                    return (
                      <span
                        key={i}
                        className="px-1.5 py-0.5 rounded bg-accent/10 text-accent text-[10px]"
                      >
                        {name}{subCount > 0 && <span className="text-blue-400 ml-1">[{subCount}]</span>}
                        <span className={`ml-1 text-[8px] ${phase?.agentModel?.includes('haiku') ? 'text-teal-400' : 'text-theme-faint'}`}>
                          {shortModel(phase?.agentModel || '')}
                        </span>
                      </span>
                    )
                  })}
                </div>
                {isParallel && (
                  <span className="text-[9px] text-emerald-400 font-medium ml-auto flex-shrink-0">
                    parallel
                  </span>
                )}
                {group.groupIndex > 0 && !isParallel && (
                  <span className="text-[9px] text-theme-faint ml-auto flex-shrink-0">
                    sequential
                  </span>
                )}
              </div>
            )
          })}
        </div>
      </div>

      {/* Agent Manifest */}
      <div className="px-3 py-2 border-b border-border-subtle">
        <div className="text-[9px] font-medium text-theme-muted uppercase tracking-wide mb-1.5">
          Agent Manifest
        </div>
        <div className="space-y-0.5">
          <ManifestRow
            label="Brain"
            count={agentManifest.brainCount}
            model={shortModel(agentManifest.brainModel)}
            costRange={{ low: costEstimate.brainCostUsd, high: costEstimate.brainCostUsd }}
          />
          <ManifestRow
            label="Dev"
            count={agentManifest.devCount}
            model={shortModel(agentManifest.devModel)}
            costRange={costEstimate.devCostRange}
          />
          <ManifestRow
            label="Reviewer"
            count={agentManifest.reviewCount}
            model={shortModel(agentManifest.reviewModel)}
            costRange={costEstimate.reviewCostRange}
          />
          <div className="flex items-center justify-between text-[9px] text-theme-faint pt-0.5">
            <span>Max concurrent: {agentManifest.maxConcurrentAgents}</span>
          </div>
        </div>
      </div>

      {/* Cost + Time Summary */}
      <div className="px-3 py-2 border-b border-border-subtle">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-3">
            <span className="text-[10px] text-theme-primary font-medium">
              Est. Cost: {formatCostRange(costEstimate.totalCostRange)}
            </span>
            <span className="text-theme-faint">&middot;</span>
            <span className="text-[10px] text-theme-primary font-medium">
              Est. Time: ~{timeEstimate.estimatedMinutes}m
            </span>
          </div>
        </div>
      </div>

      {/* Brain Reasoning (collapsible) */}
      {brainReasoning && (
        <div className="px-3 py-2 border-b border-border-subtle">
          <details>
            <summary className="text-[9px] font-medium text-theme-muted uppercase tracking-wide cursor-pointer hover:text-theme-secondary">
              Brain Reasoning
            </summary>
            <p className="text-[10px] text-theme-muted mt-1 whitespace-pre-wrap leading-relaxed">
              {brainReasoning}
            </p>
          </details>
        </div>
      )}

      {/* Action Buttons */}
      <div className="px-3 py-2 flex items-center justify-between gap-2">
        <button
          onClick={onReject}
          className="text-[10px] px-3 py-1.5 rounded border border-border text-theme-muted hover:text-status-error hover:border-status-error/50 transition"
        >
          Reject
        </button>
        <button
          onClick={onApprove}
          className="text-[10px] px-4 py-1.5 rounded bg-accent text-white hover:bg-accent/80 transition font-medium"
        >
          Approve {'\u25B6'}
        </button>
      </div>
    </div>
  )
}

function ManifestRow({ label, count, model, costRange }: {
  label: string; count: number; model: string; costRange: CostRange
}) {
  return (
    <div className="flex items-center justify-between text-[10px]">
      <span className="text-theme-muted">
        {label}: <span className="text-theme-primary font-medium">{count}x {model}</span>
      </span>
      <span className="text-theme-faint font-mono">{formatCostRange(costRange)}</span>
    </div>
  )
}

function formatCostRange(range: CostRange): string {
  if (Math.abs(range.low - range.high) < 0.01) return `~$${range.low.toFixed(2)}`
  return `~$${range.low.toFixed(2)} - $${range.high.toFixed(2)}`
}

function shortModel(model: string): string {
  if (model.includes('opus')) return 'Opus'
  if (model.includes('sonnet')) return 'Sonnet'
  if (model.includes('haiku')) return 'Haiku'
  return model
}
