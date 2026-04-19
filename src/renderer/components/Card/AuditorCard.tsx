// ─── Auditor Card ───

import { useState, useCallback } from 'react'
import { type NodeProps } from '@xyflow/react'
import { useOrbiterStore } from '../../stores/orbiter-store'
import { useResizable } from '../../hooks/useResizable'
import { CardHandles } from './CardHandles'
import { ResizeGrip } from './ResizeGrip'
import { AuditConfigPanel } from './AuditConfigPanel'
import { AuditEstimatePanel } from './AuditEstimatePanel'
import { AuditProgressPanel } from './AuditProgressPanel'
import { FindingsReviewPanel } from './FindingsReviewPanel'
import { AuditPlanReview } from './AuditPlanReview'
import { AuditDiffPanel } from './AuditDiffPanel'
import type { AuditorStatus } from '../../../shared/auditor-types'
import { AUDIT_TYPE_META } from '../../../shared/auditor-types'
import type { PhaseStatus } from '../../../shared/orchestrator-types'

export function AuditorCard({ id }: NodeProps) {
  const auditor = useOrbiterStore((s) => s.auditors[id])
  const dismissAuditor = useOrbiterStore((s) => s.dismissAuditor)
  const [showLog, setShowLog] = useState(false)

  const onResizeEnd = useCallback(
    (s: { width: number; height: number }) => useOrbiterStore.getState().updateNodeSize(id, s),
    [id],
  )
  const { size, onResizeStart } = useResizable({
    defaultWidth: 420, defaultHeight: 500, initialSize: auditor?.size, onResizeEnd,
  })

  if (!auditor) return null

  const meta = AUDIT_TYPE_META[auditor.auditType]
  return (
    <div
      role="region"
      aria-label={`Auditor: ${auditor.label}`}
      className="relative rounded-xl border border-border bg-surface-card shadow-2xl shadow-black/30 flex flex-col overflow-hidden"
      style={{ width: size.width, height: size.height }}
    >
      <CardHandles />

      {/* Header */}
      <div className="drag-handle__auditor flex items-center justify-between px-3 py-2 border-b border-border cursor-grab select-none flex-shrink-0">
        <div className="flex items-center gap-2 min-w-0">
          <span className="text-sm">{meta.icon}</span>
          <span className="text-xs font-semibold text-theme-primary truncate">{auditor.label}</span>
          <StatusBadge status={auditor.status} />
        </div>
        <div className="flex items-center gap-1 flex-shrink-0">
          {auditor.activityLog.length > 0 && (
            <button
              onClick={() => setShowLog(!showLog)}
              className="text-[9px] text-theme-muted hover:text-theme-secondary px-1"
              title="Toggle activity log"
            >
              {showLog ? 'Hide log' : 'Log'}
            </button>
          )}
          <button
            onClick={() => dismissAuditor(id)}
            className="text-theme-muted hover:text-theme-primary text-sm leading-none px-1"
            title="Dismiss"
          >
            &times;
          </button>
        </div>
      </div>

      {/* Body */}
      <div className="flex-1 overflow-y-auto px-3 py-2 space-y-2 nodrag nowheel">
        {/* Completed step summaries */}
        {auditor.status !== 'configuring' && (
          <StepSummary
            icon={meta.icon}
            label={`${meta.label} audit`}
            detail={auditor.partitions.length > 0 ? `${auditor.partitions.length} partitions` : undefined}
          />
        )}
        {(auditor.status === 'auditing' || auditor.status === 'findings-review' || auditor.status === 'planning' || auditor.status === 'plan-review' || auditor.status === 'executing' || auditor.status === 'completed') && auditor.costEstimate && (
          <StepSummary
            icon="\u{1F4B0}"
            label="Estimated"
            detail={`$${auditor.costEstimate.heuristicEstimate.low.toFixed(2)} - $${auditor.costEstimate.heuristicEstimate.high.toFixed(2)}`}
          />
        )}
        {(auditor.status === 'findings-review' || auditor.status === 'planning' || auditor.status === 'plan-review' || auditor.status === 'executing' || auditor.status === 'completed') && (
          <StepSummary
            icon="\u{1F50D}"
            label="Scanned"
            detail={`${auditor.allFindings.length} findings`}
          />
        )}

        {/* Active step panel */}
        {auditor.status === 'configuring' && <AuditConfigPanel auditorId={id} />}
        {auditor.status === 'estimating' && <AuditEstimatePanel auditorId={id} />}
        {auditor.status === 'auditing' && <AuditProgressPanel auditorId={id} />}
        {auditor.status === 'findings-review' && <FindingsReviewPanel auditorId={id} />}
        {auditor.status === 'findings-review' && auditor.previousAuditId && <AuditDiffPanel auditorId={id} />}
        {auditor.status === 'planning' && <PlanningSpinner />}
        {auditor.status === 'plan-review' && <AuditPlanReview auditorId={id} />}
        {auditor.status === 'executing' && <ExecutingPanel auditorId={id} />}
        {auditor.status === 'completed' && <CompletedPanel auditorId={id} />}
        {auditor.status === 'error' && <ErrorPanel auditorId={id} />}

        {/* Activity log */}
        {showLog && (
          <div className="border-t border-border-subtle pt-2 mt-2">
            <div className="text-[9px] text-theme-muted font-medium mb-1">Activity Log</div>
            <div className="space-y-0.5 max-h-40 overflow-y-auto">
              {auditor.activityLog.slice(-20).reverse().map((entry) => (
                <div key={entry.id} className="text-[9px] text-theme-faint flex gap-1">
                  <span className="text-theme-muted shrink-0">
                    {new Date(entry.timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                  </span>
                  <span className="truncate">{entry.message}</span>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>

      <ResizeGrip onResizeStart={onResizeStart} />
    </div>
  )
}

// ─── Sub-components ───

function StatusBadge({ status }: { status: AuditorStatus }) {
  const config: Record<string, { label: string; color: string }> = {
    'idle': { label: 'Idle', color: 'bg-gray-500' },
    'configuring': { label: 'Configure', color: 'bg-blue-500' },
    'estimating': { label: 'Estimating', color: 'bg-yellow-500' },
    'auditing': { label: 'Scanning', color: 'bg-orange-500' },
    'findings-review': { label: 'Review', color: 'bg-purple-500' },
    'planning': { label: 'Planning', color: 'bg-yellow-500' },
    'plan-review': { label: 'Plan Ready', color: 'bg-purple-500' },
    'executing': { label: 'Executing', color: 'bg-orange-500' },
    'completed': { label: 'Done', color: 'bg-green-500' },
    'error': { label: 'Error', color: 'bg-red-500' },
  }
  const { label, color } = config[status] || config.idle
  return (
    <span className={`${color} text-white text-[8px] font-bold px-1.5 py-0.5 rounded-full uppercase tracking-wide`}>
      {label}
    </span>
  )
}

function StepSummary({ icon, label, detail }: { icon: string; label: string; detail?: string }) {
  return (
    <div className="flex items-center gap-1.5 text-[10px] text-theme-muted">
      <span>{icon}</span>
      <span className="font-medium text-theme-secondary">{label}</span>
      {detail && <span className="text-theme-faint">{detail}</span>}
    </div>
  )
}

function PlanningSpinner() {
  return (
    <div className="flex items-center gap-2 py-4 justify-center">
      <span className="animate-spin text-sm">{'\u{1F9E0}'}</span>
      <span className="text-[11px] text-theme-secondary">Generating remediation plan...</span>
    </div>
  )
}

function ExecutingPanel({ auditorId }: { auditorId: string }) {
  const auditor = useOrbiterStore((s) => s.auditors[auditorId])
  const orch = useOrbiterStore((s) => auditor?.orchestratorId ? s.orchestrators[auditor.orchestratorId] : null)
  if (!auditor) return null

  const phases = orch?.phases || []
  const completed = phases.filter((p) => p.status === 'done' || p.status === 'review-pass').length
  const running = phases.filter((p) => p.status === 'dev-running' || p.status === 'review-running').length
  const failed = phases.filter((p) => p.status === 'error').length
  const total = phases.length
  const progress = total > 0 ? completed / total : 0

  const phaseStatusIcon = (status: PhaseStatus) => {
    switch (status) {
      case 'done': case 'review-pass': return '\u2705'
      case 'dev-running': case 'review-running': return '\u{1F504}'
      case 'error': return '\u274C'
      case 'retrying': return '\u{1F504}'
      case 'skipped': return '\u23ED'
      case 'pending': return '\u23F3'
      default: return '\u2022'
    }
  }

  return (
    <div className="space-y-2">
      <div className="flex items-center gap-2">
        <span className="animate-pulse text-sm">{'\u{1F3AF}'}</span>
        <span className="text-[11px] font-semibold text-theme-primary">Executing Remediation</span>
      </div>

      {total > 0 && (
        <>
          <div className="flex items-center gap-2 text-[9px] text-theme-secondary">
            <span>{completed}/{total} phases complete</span>
            {running > 0 && <span className="text-accent">{running} running</span>}
            {failed > 0 && <span className="text-red-400">{failed} failed</span>}
          </div>
          <div className="h-1.5 bg-surface-elevated rounded-full overflow-hidden">
            <div
              className="h-full bg-accent rounded-full transition-all duration-500"
              style={{ width: `${progress * 100}%` }}
            />
          </div>

          <div className="space-y-0.5 max-h-32 overflow-y-auto">
            {phases.map((phase) => (
              <div key={phase.id} className="flex items-center gap-1.5 text-[9px]">
                <span className="text-[8px]">{phaseStatusIcon(phase.status)}</span>
                <span className={`truncate ${
                  phase.status === 'dev-running' || phase.status === 'review-running'
                    ? 'text-theme-primary'
                    : phase.status === 'done' || phase.status === 'review-pass'
                      ? 'text-theme-muted'
                      : 'text-theme-faint'
                }`}>
                  {phase.title}
                </span>
              </div>
            ))}
          </div>
        </>
      )}

      {total === 0 && orch && (
        <div className="text-[10px] text-theme-secondary">
          {orch.status === 'analyzing' ? 'Brain analyzing plan...' : `Orchestrator: ${orch.status}`}
        </div>
      )}

      {auditor.orchestratorId && (
        <span className="text-[8px] text-theme-faint">{auditor.orchestratorId}</span>
      )}
    </div>
  )
}

function CompletedPanel({ auditorId }: { auditorId: string }) {
  const auditor = useOrbiterStore((s) => s.auditors[auditorId])
  const orch = useOrbiterStore((s) => auditor?.orchestratorId ? s.orchestrators[auditor.orchestratorId] : null)
  const exportToVault = useOrbiterStore((s) => s.exportToVault)
  const reAudit = useOrbiterStore((s) => s.reAudit)
  const [exportState, setExportState] = useState<'idle' | 'exporting' | 'done' | 'error'>('idle')
  if (!auditor) return null

  const selectedCount = auditor.allFindings.filter((f) => f.triageStatus === 'selected').length
  const orchPhases = orch?.phases || []
  const phasesCompleted = orchPhases.filter((p) => p.status === 'done' || p.status === 'review-pass').length
  const phasesFailed = orchPhases.filter((p) => p.status === 'error').length

  const handleExport = async () => {
    setExportState('exporting')
    try {
      await exportToVault(auditorId)
      setExportState('done')
      setTimeout(() => setExportState('idle'), 3000)
    } catch {
      setExportState('error')
      setTimeout(() => setExportState('idle'), 3000)
    }
  }

  const exportLabel = {
    idle: 'Export to Vault',
    exporting: 'Exporting...',
    done: 'Exported!',
    error: 'Export Failed',
  }[exportState]

  const exportClass = exportState === 'done'
    ? 'bg-green-600/20 text-green-400'
    : exportState === 'error'
      ? 'bg-red-600/20 text-red-400'
      : 'bg-surface-elevated text-theme-secondary hover:bg-accent-muted'

  return (
    <div className="space-y-2">
      <div className="flex items-center gap-2">
        <span className="text-sm">{'\u2705'}</span>
        <span className="text-[11px] font-semibold text-theme-primary">Audit Complete</span>
      </div>
      <div className="text-[10px] text-theme-secondary space-y-0.5">
        <div>{auditor.allFindings.length} findings total, {selectedCount} selected for remediation</div>
        {auditor.orchestratorId && orchPhases.length > 0 && (
          <div>
            Remediation: {phasesCompleted}/{orchPhases.length} phases completed
            {phasesFailed > 0 && <span className="text-red-400 ml-1">({phasesFailed} failed)</span>}
          </div>
        )}
        {auditor.orchestratorId && orchPhases.length === 0 && (
          <div>Remediation executed via {auditor.orchestratorId}</div>
        )}
      </div>
      <div className="flex gap-1.5 pt-1">
        <button
          onClick={handleExport}
          disabled={exportState === 'exporting'}
          className={`text-[9px] px-2 py-1 rounded transition-colors ${exportClass}`}
        >
          {exportLabel}
        </button>
        <button
          onClick={() => reAudit(auditorId)}
          className="text-[9px] px-2 py-1 rounded bg-accent text-white hover:bg-accent-hover"
        >
          Re-Audit
        </button>
      </div>
    </div>
  )
}

function ErrorPanel({ auditorId }: { auditorId: string }) {
  const auditor = useOrbiterStore((s) => s.auditors[auditorId])
  if (!auditor) return null
  return (
    <div className="space-y-2">
      <div className="flex items-center gap-2">
        <span className="text-sm">{'\u274C'}</span>
        <span className="text-[11px] font-semibold text-red-400">Error</span>
      </div>
      {auditor.errorMessage && (
        <div className="text-[10px] text-red-300 bg-red-500/10 rounded px-2 py-1">
          {auditor.errorMessage}
        </div>
      )}
    </div>
  )
}
