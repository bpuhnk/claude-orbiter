// ─── Audit Diff Panel ───
// Shows the diff between a re-audit and the original audit.

import { useMemo } from 'react'
import { useOrbiterStore } from '../../stores/orbiter-store'
import { diffFindings } from '../../stores/lib/auditor-engine'
import type { AuditFinding, FindingsDiff } from '../../../shared/auditor-types'

export function AuditDiffPanel({ auditorId }: { auditorId: string }) {
  const auditor = useOrbiterStore((s) => s.auditors[auditorId])
  const previousAudit = useOrbiterStore((s) =>
    auditor?.previousAuditId ? s.auditors[auditor.previousAuditId] : null,
  )

  const diff = useMemo<FindingsDiff | null>(() => {
    if (!auditor || !previousAudit) return null
    return diffFindings(previousAudit.allFindings, auditor.allFindings)
  }, [auditor, previousAudit])

  if (!diff) return null

  return (
    <div className="space-y-2 border-t border-border-subtle pt-2 mt-2">
      <div className="text-[10px] font-medium text-theme-secondary">Changes from previous audit</div>

      {/* Summary counts */}
      <div className="flex gap-3 text-[9px]">
        <span className="text-green-400">{diff.fixed.length} fixed</span>
        <span className="text-red-400">{diff.new.length} new</span>
        <span className="text-theme-faint">{diff.unchanged.length} unchanged</span>
      </div>

      {/* Fixed findings */}
      {diff.fixed.length > 0 && (
        <DiffSection label="Fixed" color="green" findings={diff.fixed} />
      )}

      {/* New findings */}
      {diff.new.length > 0 && (
        <DiffSection label="New" color="red" findings={diff.new} />
      )}

      {/* Unchanged (collapsed by default) */}
      {diff.unchanged.length > 0 && (
        <details className="text-[9px]">
          <summary className="text-theme-faint cursor-pointer hover:text-theme-muted">
            {diff.unchanged.length} unchanged findings
          </summary>
          <div className="mt-1 space-y-0.5">
            {diff.unchanged.map((f) => (
              <FindingLine key={f.id} finding={f} />
            ))}
          </div>
        </details>
      )}
    </div>
  )
}

function DiffSection({ label, color, findings }: { label: string; color: string; findings: AuditFinding[] }) {
  const textColor = color === 'green' ? 'text-green-400' : 'text-red-400'
  return (
    <div className="space-y-0.5">
      <div className={`text-[9px] font-medium ${textColor}`}>{label}</div>
      {findings.map((f) => (
        <FindingLine key={f.id} finding={f} />
      ))}
    </div>
  )
}

function FindingLine({ finding }: { finding: AuditFinding }) {
  return (
    <div className="flex items-center gap-1 text-[8px] text-theme-faint pl-2">
      <span className="uppercase font-bold" style={{ fontSize: '7px' }}>{finding.severity.slice(0, 4)}</span>
      <span className="truncate">{finding.title}</span>
      {finding.file && (
        <span className="text-theme-faint shrink-0 max-w-[60px] truncate">
          {finding.file.split('/').pop()}
        </span>
      )}
    </div>
  )
}
