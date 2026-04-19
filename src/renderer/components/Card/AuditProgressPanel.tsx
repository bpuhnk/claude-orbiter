// ─── Audit Progress Panel ───

import { useOrbiterStore } from '../../stores/orbiter-store'

export function AuditProgressPanel({ auditorId }: { auditorId: string }) {
  const auditor = useOrbiterStore((s) => s.auditors[auditorId])

  if (!auditor) return null

  const completedCount = auditor.partitions.filter((p) => p.status === 'complete').length
  const errorCount = auditor.partitions.filter((p) => p.status === 'error').length
  const totalCount = auditor.partitions.length
  const progress = totalCount > 0 ? (completedCount + errorCount) / totalCount : 0

  return (
    <div className="space-y-2">
      <div className="text-[10px] font-medium text-theme-secondary">Scanning...</div>

      {/* Overall progress bar */}
      <div className="space-y-1">
        <div className="flex items-center justify-between text-[9px]">
          <span className="text-theme-muted">{completedCount}/{totalCount} partitions</span>
          <span className="text-theme-faint">{Math.round(progress * 100)}%</span>
        </div>
        <div className="h-1.5 bg-surface-elevated rounded-full overflow-hidden">
          <div
            className="h-full bg-accent rounded-full transition-all duration-500"
            style={{ width: `${progress * 100}%` }}
          />
        </div>
      </div>

      {/* Partition rows */}
      <div className="space-y-0.5">
        {auditor.partitions.map((partition) => (
          <div key={partition.id} className="flex items-center gap-2 text-[9px] py-0.5">
            <PartitionStatusIcon status={partition.status} />
            <span className="text-theme-secondary truncate flex-1">
              {partition.directories.join(', ')}
            </span>
            <span className="text-theme-faint shrink-0">
              {partition.status === 'complete'
                ? `${partition.findings.length} findings`
                : partition.status === 'running'
                  ? 'scanning...'
                  : partition.status === 'error'
                    ? 'error'
                    : 'pending'}
            </span>
          </div>
        ))}
      </div>
    </div>
  )
}

function PartitionStatusIcon({ status }: { status: string }) {
  switch (status) {
    case 'complete': return <span className="text-green-400">{'\u2713'}</span>
    case 'running': return <span className="animate-spin text-orange-400">{'\u25CB'}</span>
    case 'error': return <span className="text-red-400">{'\u2717'}</span>
    default: return <span className="text-theme-faint">{'\u25CB'}</span>
  }
}
