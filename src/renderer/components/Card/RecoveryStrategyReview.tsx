// ─── Recovery Strategy Review ───
// Displayed in OrchestratorCard when status === 'recovery-review'.
// Shows completed phases, error context, important indicators, recovery DAG, cost summary.

import type { CostRange, RecoveryStrategy } from '../../../shared/orchestrator-types'

interface RecoveryStrategyReviewProps {
  recovery: RecoveryStrategy
  onApprove: () => void
  onReject: () => void
}

export function RecoveryStrategyReview({ recovery, onApprove, onReject }: RecoveryStrategyReviewProps) {
  const { completedPhases, errorContext, recoveryPhases, parallelGroups, agentManifest, costEstimate, importantIndicators, brainReasoning, costSpentSoFar } = recovery

  return (
    <div className="flex flex-col gap-0 text-[11px]">
      {/* Header */}
      <div className="px-3 py-2 border-b border-border-subtle">
        <div className="text-[10px] font-semibold text-theme-secondary uppercase tracking-wide">
          Recovery Strategy
        </div>
      </div>

      {/* Completed Phases */}
      {completedPhases.length > 0 && (
        <div className="px-3 py-2 border-b border-border-subtle">
          <details>
            <summary className="text-[9px] font-medium text-emerald-400 uppercase tracking-wide cursor-pointer hover:text-emerald-300">
              Completed ({completedPhases.length})
            </summary>
            <div className="space-y-0.5 mt-1">
              {completedPhases.map((p) => (
                <div key={p.phaseId} className="flex items-center justify-between text-[10px]">
                  <span className="text-theme-muted flex items-center gap-1">
                    <span className="text-emerald-400">{'\u2713'}</span>
                    {p.title}
                  </span>
                  <span className="text-theme-faint font-mono">${(p.devCostUsd + p.reviewCostUsd).toFixed(2)}</span>
                </div>
              ))}
            </div>
          </details>
        </div>
      )}

      {/* Error Context */}
      {errorContext.length > 0 && (
        <div className="px-3 py-2 border-b border-border-subtle">
          <div className="text-[9px] font-medium text-status-error uppercase tracking-wide mb-1.5">
            Failed ({errorContext.length})
          </div>
          <div className="space-y-1">
            {errorContext.map((e) => (
              <div key={e.phaseId} className="text-[10px]">
                <div className="flex items-center justify-between">
                  <span className="text-theme-primary font-medium">{e.title}</span>
                  <span className="text-status-error text-[9px]">
                    {e.retryCount}/{e.maxRetries} retries
                  </span>
                </div>
                {e.lastReviewFeedback && (
                  <p className="text-theme-faint text-[9px] mt-0.5 truncate">
                    {e.lastReviewFeedback}
                  </p>
                )}
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Important Indicators */}
      {importantIndicators.length > 0 && (
        <div className="px-3 py-2 border-b border-border-subtle">
          <div className="text-[9px] font-medium text-theme-muted uppercase tracking-wide mb-1.5">
            Requirements
          </div>
          <div className="space-y-1">
            {importantIndicators.map((ind, i) => (
              <div
                key={i}
                className={`flex items-start gap-1.5 px-1.5 py-1 rounded text-[10px] ${
                  ind.severity === 'critical'
                    ? 'bg-red-500/15 text-red-400'
                    : ind.severity === 'warning'
                      ? 'bg-amber-500/15 text-amber-400'
                      : 'bg-blue-500/10 text-blue-400'
                }`}
              >
                <span className="flex-shrink-0 font-medium uppercase text-[8px] mt-0.5">
                  {indicatorIcon(ind.type)}
                </span>
                <span>{ind.description}</span>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Recovery Phase DAG */}
      <div className="px-3 py-2 border-b border-border-subtle">
        <div className="text-[9px] font-medium text-theme-muted uppercase tracking-wide mb-1.5">
          Recovery Phases
        </div>
        <div className="space-y-1">
          {parallelGroups.map((group) => {
            const phaseNames = group.phaseIds.map((id) => {
              const phase = recoveryPhases.find((p) => p.id === id)
              return phase?.title || id
            })
            const isParallel = group.phaseIds.length > 1
            return (
              <div key={group.groupIndex} className="flex items-center gap-1.5">
                <span className="text-[9px] text-theme-faint font-mono w-4 flex-shrink-0">
                  G{group.groupIndex + 1}
                </span>
                <div className="flex flex-wrap gap-1">
                  {phaseNames.map((name, i) => (
                    <span
                      key={i}
                      className="px-1.5 py-0.5 rounded bg-accent/10 text-accent text-[10px]"
                    >
                      {name}
                    </span>
                  ))}
                </div>
                {isParallel && (
                  <span className="text-[9px] text-emerald-400 font-medium ml-auto flex-shrink-0">
                    parallel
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
        </div>
      </div>

      {/* Cost Summary */}
      <div className="px-3 py-2 border-b border-border-subtle">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-3">
            <span className="text-[10px] text-theme-muted">
              Spent: <span className="text-theme-primary font-medium">${costSpentSoFar.toFixed(2)}</span>
            </span>
            <span className="text-theme-faint">&middot;</span>
            <span className="text-[10px] text-theme-primary font-medium">
              Recovery: {formatCostRange(costEstimate.totalCostRange)}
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
          Approve Recovery {'\u25B6'}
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

function indicatorIcon(type: string): string {
  switch (type) {
    case 'database-migration': return 'DB'
    case 'api-key': return 'KEY'
    case 'destructive-operation': return 'DEL'
    case 'external-service': return 'EXT'
    case 'breaking-change': return 'BRK'
    default: return type.slice(0, 3).toUpperCase()
  }
}
