// ─── Audit Configuration Panel ───

import { useState } from 'react'
import { useOrbiterStore } from '../../stores/orbiter-store'
import { AUDIT_TYPE_META, type AuditType } from '../../../shared/auditor-types'
import { CLAUDE_MODELS } from '../../lib/constants'

export function AuditConfigPanel({ auditorId }: { auditorId: string }) {
  const auditor = useOrbiterStore((s) => s.auditors[auditorId])
  const updateConfig = useOrbiterStore((s) => s.updateAuditorConfig)
  const startEstimate = useOrbiterStore((s) => s.startEstimate)
  const skipEstimate = useOrbiterStore((s) => s.skipEstimate)
  const [justRunIt, setJustRunIt] = useState(false)

  if (!auditor) return null

  const auditTypes = Object.entries(AUDIT_TYPE_META) as [AuditType, typeof AUDIT_TYPE_META[AuditType]][]

  return (
    <div className="space-y-3">
      {/* Audit Type Grid */}
      <div>
        <div className="text-[10px] font-medium text-theme-secondary mb-1.5">Audit Type</div>
        <div className="grid grid-cols-2 gap-1">
          {auditTypes.map(([type, meta]) => (
            <button
              key={type}
              onClick={() => updateConfig(auditorId, { auditType: type })}
              className={`flex items-center gap-1.5 px-2 py-1.5 rounded text-left text-[10px] transition-colors ${
                auditor.config.auditType === type
                  ? 'bg-accent/20 border border-accent text-theme-primary'
                  : 'bg-surface-elevated border border-transparent text-theme-secondary hover:bg-accent-muted'
              }`}
            >
              <span className="text-xs">{meta.icon}</span>
              <div className="min-w-0">
                <div className="font-medium truncate">{meta.label}</div>
                <div className="text-[8px] text-theme-faint truncate">{meta.description}</div>
              </div>
            </button>
          ))}
        </div>
      </div>

      {/* Model Selection */}
      <div className="flex gap-2">
        <div className="flex-1">
          <label className="text-[9px] text-theme-muted block mb-0.5">Scan Model</label>
          <select
            value={auditor.config.scanModel}
            onChange={(e) => updateConfig(auditorId, { scanModel: e.target.value })}
            className="w-full text-[10px] bg-surface-elevated border border-border-subtle rounded px-1.5 py-1 text-theme-secondary"
          >
            {CLAUDE_MODELS.map((m) => (
              <option key={m.value} value={m.value} className="bg-neutral-800 text-neutral-100">{m.label}</option>
            ))}
          </select>
        </div>
        <div className="flex-1">
          <label className="text-[9px] text-theme-muted block mb-0.5">Brain Model</label>
          <select
            value={auditor.config.brainModel}
            onChange={(e) => updateConfig(auditorId, { brainModel: e.target.value })}
            className="w-full text-[10px] bg-surface-elevated border border-border-subtle rounded px-1.5 py-1 text-theme-secondary"
          >
            {CLAUDE_MODELS.map((m) => (
              <option key={m.value} value={m.value} className="bg-neutral-800 text-neutral-100">{m.label}</option>
            ))}
          </select>
        </div>
      </div>

      {/* Actions */}
      <div className="flex items-center justify-between pt-1">
        <label className="flex items-center gap-1.5 text-[9px] text-theme-muted cursor-pointer">
          <input
            type="checkbox"
            checked={justRunIt}
            onChange={(e) => setJustRunIt(e.target.checked)}
            className="rounded border-border-subtle"
          />
          Just run it
        </label>
        <button
          onClick={() => justRunIt ? skipEstimate(auditorId) : startEstimate(auditorId)}
          className="text-[10px] px-3 py-1.5 rounded bg-accent text-white hover:bg-accent-hover font-medium"
        >
          {justRunIt ? 'Start Audit' : 'Estimate Cost'}
        </button>
      </div>
    </div>
  )
}
