// ─── Findings Review Panel ───

import { useState, useMemo } from 'react'
import { useOrbiterStore } from '../../stores/orbiter-store'
import type { AuditFinding, FindingSeverity, FindingTriage } from '../../../shared/auditor-types'

const SEVERITY_ORDER: FindingSeverity[] = ['critical', 'high', 'medium', 'low', 'info']
const SEVERITY_COLORS: Record<string, string> = {
  critical: 'bg-red-600 text-white',
  high: 'bg-orange-500 text-white',
  medium: 'bg-yellow-500 text-black',
  low: 'bg-blue-500 text-white',
  info: 'bg-gray-500 text-white',
}

export function FindingsReviewPanel({ auditorId }: { auditorId: string }) {
  const auditor = useOrbiterStore((s) => s.auditors[auditorId])
  const triageFinding = useOrbiterStore((s) => s.triageFinding)
  const bulkTriageFindings = useOrbiterStore((s) => s.bulkTriageFindings)
  const generatePlan = useOrbiterStore((s) => s.generatePlan)
  const exportToVault = useOrbiterStore((s) => s.exportToVault)

  const [activeSeverity, setActiveSeverity] = useState<FindingSeverity | 'all'>('all')
  const [expandedId, setExpandedId] = useState<string | null>(null)

  if (!auditor) return null

  const findings = auditor.allFindings
  const filteredFindings = activeSeverity === 'all'
    ? findings
    : findings.filter((f) => f.severity === activeSeverity)

  const severityCounts = useMemo(() => {
    const counts: Record<string, number> = { all: findings.length }
    for (const f of findings) {
      counts[f.severity] = (counts[f.severity] || 0) + 1
    }
    return counts
  }, [findings])

  const selectedFindings = findings.filter((f) => f.triageStatus === 'selected')
  const totalRemediationCost = useMemo(() => {
    let low = 0, high = 0
    for (const f of selectedFindings) {
      if (f.remediationCostEstimate) {
        low += f.remediationCostEstimate.low
        high += f.remediationCostEstimate.high
      }
    }
    return { low, high }
  }, [selectedFindings])

  return (
    <div className="space-y-2">
      {/* Severity filter tabs */}
      <div className="flex gap-0.5 overflow-x-auto">
        <FilterTab
          label="All"
          count={severityCounts.all || 0}
          active={activeSeverity === 'all'}
          onClick={() => setActiveSeverity('all')}
        />
        {SEVERITY_ORDER.map((sev) => (
          <FilterTab
            key={sev}
            label={sev.charAt(0).toUpperCase() + sev.slice(1)}
            count={severityCounts[sev] || 0}
            active={activeSeverity === sev}
            onClick={() => setActiveSeverity(sev)}
            severity={sev}
          />
        ))}
      </div>

      {/* Bulk actions */}
      <div className="flex gap-1 text-[9px]">
        <button
          onClick={() => {
            const critHigh = findings.filter((f) => f.severity === 'critical' || f.severity === 'high').map((f) => f.id)
            bulkTriageFindings(auditorId, critHigh, 'selected')
          }}
          className="px-1.5 py-0.5 rounded bg-surface-elevated text-theme-muted hover:text-theme-secondary"
        >
          Select Critical+High
        </button>
        <button
          onClick={() => bulkTriageFindings(auditorId, findings.map((f) => f.id), 'selected')}
          className="px-1.5 py-0.5 rounded bg-surface-elevated text-theme-muted hover:text-theme-secondary"
        >
          Select All
        </button>
        <button
          onClick={() => bulkTriageFindings(auditorId, findings.map((f) => f.id), 'pending')}
          className="px-1.5 py-0.5 rounded bg-surface-elevated text-theme-muted hover:text-theme-secondary"
        >
          Clear
        </button>
      </div>

      {/* Findings list */}
      <div className="space-y-0.5 max-h-48 overflow-y-auto">
        {filteredFindings.length === 0 ? (
          <div className="text-[10px] text-theme-faint py-4 text-center">No findings</div>
        ) : (
          filteredFindings.map((finding) => (
            <FindingRow
              key={finding.id}
              finding={finding}
              expanded={expandedId === finding.id}
              onToggle={() => setExpandedId(expandedId === finding.id ? null : finding.id)}
              onTriage={(triage) => triageFinding(auditorId, finding.id, triage)}
            />
          ))
        )}
      </div>

      {/* Footer: selected count + cost + action */}
      <div className="border-t border-border-subtle pt-2 space-y-1.5">
        <div className="flex items-center justify-between text-[9px]">
          <span className="text-theme-muted">
            {selectedFindings.length} selected
          </span>
          {selectedFindings.length > 0 && (
            <span className="text-theme-faint">
              Est. fix: ${totalRemediationCost.low.toFixed(2)} - ${totalRemediationCost.high.toFixed(2)}
            </span>
          )}
        </div>
        <div className="flex gap-1.5">
          <button
            onClick={() => exportToVault(auditorId)}
            className="text-[9px] px-2 py-1 rounded bg-surface-elevated text-theme-secondary hover:bg-accent-muted"
          >
            Export
          </button>
          <button
            onClick={() => generatePlan(auditorId)}
            disabled={selectedFindings.length === 0}
            className="flex-1 text-[10px] px-3 py-1.5 rounded bg-accent text-white hover:bg-accent-hover font-medium disabled:opacity-40 disabled:cursor-not-allowed"
          >
            Generate Plan ({selectedFindings.length})
          </button>
        </div>
      </div>
    </div>
  )
}

// ─── Sub-components ───

function FilterTab({
  label, count, active, onClick, severity,
}: {
  label: string; count: number; active: boolean; onClick: () => void; severity?: string
}) {
  return (
    <button
      onClick={onClick}
      className={`text-[8px] px-1.5 py-0.5 rounded-full transition-colors whitespace-nowrap ${
        active
          ? 'bg-accent text-white'
          : 'bg-surface-elevated text-theme-muted hover:text-theme-secondary'
      }`}
    >
      {label} {count > 0 && <span className="opacity-70">({count})</span>}
    </button>
  )
}

function FindingRow({
  finding, expanded, onToggle, onTriage,
}: {
  finding: AuditFinding
  expanded: boolean
  onToggle: () => void
  onTriage: (triage: FindingTriage) => void
}) {
  const isSelected = finding.triageStatus === 'selected'
  const isDismissed = finding.triageStatus === 'dismissed'

  return (
    <div className={`rounded border transition-colors ${
      isSelected ? 'border-accent/50 bg-accent/5'
        : isDismissed ? 'border-transparent bg-surface-elevated/50 opacity-50'
        : 'border-border-subtle bg-surface-elevated/30'
    }`}>
      {/* Header row */}
      <div
        className="flex items-center gap-1.5 px-2 py-1 cursor-pointer"
        onClick={onToggle}
      >
        <span className={`text-[7px] font-bold px-1 py-0.5 rounded ${SEVERITY_COLORS[finding.severity]}`}>
          {finding.severity.slice(0, 4).toUpperCase()}
        </span>
        <span className="text-[10px] text-theme-secondary truncate flex-1">{finding.title}</span>
        <span className="text-[8px] text-theme-faint shrink-0 max-w-[80px] truncate">
          {finding.file ? finding.file.split('/').pop() : ''}
          {finding.line ? `:${finding.line}` : ''}
        </span>
      </div>

      {/* Expanded content */}
      {expanded && (
        <div className="px-2 pb-2 space-y-1.5 border-t border-border-subtle">
          <div className="text-[9px] text-theme-faint pt-1">
            {finding.file}{finding.line ? `:${finding.line}` : ''}
            {finding.category && <span className="ml-1 text-theme-muted">({finding.category})</span>}
          </div>
          {finding.description && (
            <div className="text-[9px] text-theme-secondary">{finding.description}</div>
          )}
          {finding.recommendation && (
            <div className="text-[9px] text-theme-muted">
              <span className="font-medium">Fix: </span>{finding.recommendation}
            </div>
          )}
          <div className="flex gap-1 pt-0.5">
            <TriageButton
              label="Select"
              active={isSelected}
              onClick={() => onTriage(isSelected ? 'pending' : 'selected')}
              color="accent"
            />
            <TriageButton
              label="Acknowledge"
              active={finding.triageStatus === 'acknowledged'}
              onClick={() => onTriage('acknowledged')}
            />
            <TriageButton
              label="Dismiss"
              active={isDismissed}
              onClick={() => onTriage(isDismissed ? 'pending' : 'dismissed')}
            />
          </div>
        </div>
      )}
    </div>
  )
}

function TriageButton({
  label, active, onClick, color,
}: {
  label: string; active: boolean; onClick: () => void; color?: string
}) {
  const base = color === 'accent'
    ? active ? 'bg-accent text-white' : 'bg-surface-elevated text-theme-muted hover:text-theme-secondary'
    : active ? 'bg-accent-muted text-theme-primary' : 'bg-surface-elevated text-theme-muted hover:text-theme-secondary'
  return (
    <button onClick={onClick} className={`text-[8px] px-1.5 py-0.5 rounded transition-colors ${base}`}>
      {label}
    </button>
  )
}
