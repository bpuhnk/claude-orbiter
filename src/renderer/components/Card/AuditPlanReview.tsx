// ─── Audit Plan Review ───

import ReactMarkdown from 'react-markdown'
import remarkGfm from 'remark-gfm'
import { useOrbiterStore } from '../../stores/orbiter-store'

export function AuditPlanReview({ auditorId }: { auditorId: string }) {
  const auditor = useOrbiterStore((s) => s.auditors[auditorId])
  const executeWithOrchestrator = useOrbiterStore((s) => s.executeWithOrchestrator)
  const rejectPlan = useOrbiterStore((s) => s.rejectPlan)

  if (!auditor?.plan) return null

  return (
    <div className="space-y-2">
      <div className="text-[10px] font-medium text-theme-secondary">Remediation Plan</div>

      {/* Plan markdown */}
      <div className="bg-surface-elevated rounded px-2.5 py-2 max-h-48 overflow-y-auto">
        <div className="prose prose-invert prose-xs max-w-none text-[9px] leading-relaxed">
          <ReactMarkdown remarkPlugins={[remarkGfm]}>
            {auditor.plan.markdown}
          </ReactMarkdown>
        </div>
      </div>

      {/* Cost estimate */}
      <div className="flex items-center justify-between text-[9px] px-1">
        <span className="text-theme-muted">
          {auditor.plan.selectedFindingIds.length} findings addressed
        </span>
        <span className="text-theme-secondary font-medium">
          Est. cost: ${auditor.plan.estimatedCost.low.toFixed(2)} - ${auditor.plan.estimatedCost.high.toFixed(2)}
        </span>
      </div>

      {/* Actions */}
      <div className="flex gap-1.5 pt-1">
        <button
          onClick={() => rejectPlan(auditorId)}
          className="text-[9px] px-2 py-1 rounded bg-surface-elevated text-theme-secondary hover:bg-accent-muted"
        >
          Back
        </button>
        <button
          onClick={() => executeWithOrchestrator(auditorId)}
          className="flex-1 text-[10px] px-3 py-1.5 rounded bg-accent text-white hover:bg-accent-hover font-medium"
        >
          Execute Plan
        </button>
      </div>
    </div>
  )
}
