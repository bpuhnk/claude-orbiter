// ─── Audit Estimate Panel ───

import { useOrbiterStore } from '../../stores/orbiter-store'

export function AuditEstimatePanel({ auditorId }: { auditorId: string }) {
  const auditor = useOrbiterStore((s) => s.auditors[auditorId])
  const startAudit = useOrbiterStore((s) => s.startAudit)

  if (!auditor) return null

  const estimate = auditor.costEstimate

  // Still computing
  if (!estimate) {
    return (
      <div className="flex items-center gap-2 py-4 justify-center">
        <span className="animate-spin text-sm">{'\u{1F9E0}'}</span>
        <span className="text-[11px] text-theme-secondary">Analyzing project structure...</span>
      </div>
    )
  }

  return (
    <div className="space-y-3">
      <div className="text-[10px] font-medium text-theme-secondary">Cost Estimate</div>

      {/* Heuristic range */}
      <div className="bg-surface-elevated rounded px-2.5 py-2 space-y-1">
        <div className="flex items-center justify-between">
          <span className="text-[10px] text-theme-secondary">Estimated scan cost</span>
          <span className="text-[11px] font-semibold text-theme-primary">
            ${estimate.heuristicEstimate.low.toFixed(2)} - ${estimate.heuristicEstimate.high.toFixed(2)}
          </span>
        </div>
        <div className="text-[9px] text-theme-faint">
          {auditor.partitions.length} partitions, ~{auditor.partitions.reduce((s, p) => s + p.lineCount, 0).toLocaleString()} lines
        </div>
      </div>

      {/* Breakdown */}
      {estimate.breakdown.length > 0 && (
        <div className="space-y-0.5">
          {estimate.breakdown.map((entry, i) => (
            <div key={i} className="flex items-center justify-between text-[9px]">
              <span className="text-theme-muted truncate">{entry.label}</span>
              <span className="text-theme-faint">
                ${entry.costRange.low.toFixed(3)} - ${entry.costRange.high.toFixed(3)}
              </span>
            </div>
          ))}
        </div>
      )}

      {/* Pre-scan refinement */}
      {!estimate.preScanEstimate && (
        <div className="text-[9px] text-theme-faint">
          This is a heuristic estimate based on file count. Actual cost may vary.
        </div>
      )}

      {/* Actions */}
      <div className="flex gap-1.5 pt-1">
        <button
          onClick={() => startAudit(auditorId)}
          className="flex-1 text-[10px] px-3 py-1.5 rounded bg-accent text-white hover:bg-accent-hover font-medium"
        >
          Start Audit
        </button>
      </div>
    </div>
  )
}
