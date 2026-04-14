// ─── Configuration Panel ───
// Displayed in OrchestratorCard when status === 'configuring'.
// Lets the user configure orchestrator settings before brain analysis begins.

import { useState } from 'react'
import { useOrbiterStore } from '../../stores/orbiter-store'
import { CLAUDE_MODELS } from '../../lib/constants'
import type { OrchestratorConfig } from '../../../shared/orchestrator-types'

interface ConfigurationPanelProps {
  orchestratorId: string
  config: OrchestratorConfig
  hasPlan: boolean
  planText?: string
  onCancel?: () => void
}

export function ConfigurationPanel({ orchestratorId, config, hasPlan, planText, onCancel }: ConfigurationPanelProps) {
  const updateConfig = useOrbiterStore((s) => s.updateOrchestratorConfig)
  const confirmConfiguration = useOrbiterStore((s) => s.confirmConfiguration)

  // Check if project has a running orchestrator (will queue instead of start)
  const willQueue = useOrbiterStore((s) => {
    const orch = s.orchestrators[orchestratorId]
    if (!orch?.projectId) return false
    const runningStatuses = new Set(['analyzing', 'strategy-review', 'running', 'recovery-analyzing', 'recovery-review'])
    return Object.values(s.orchestrators).some(
      (o) => o.projectId === orch.projectId && o.id !== orchestratorId && runningStatuses.has(o.status)
    )
  })
  const receivePlan = useOrbiterStore((s) => s.receivePlan)

  const [showPaste, setShowPaste] = useState(false)
  const [pasteText, setPasteText] = useState('')
  const [showPlanPreview, setShowPlanPreview] = useState(false)

  const handlePaste = () => {
    if (pasteText.trim()) {
      receivePlan(orchestratorId, pasteText.trim())
      setPasteText('')
      setShowPaste(false)
    }
  }

  return (
    <div className="flex flex-col gap-0 text-[11px]">
      {/* Header */}
      <div className="px-3 py-2 border-b border-border-subtle">
        <div className="text-[10px] font-semibold text-theme-secondary uppercase tracking-wide">
          Configuration
        </div>
      </div>

      {/* Plan Status */}
      <div className="px-3 py-2 border-b border-border-subtle">
        {hasPlan ? (
          <div className="space-y-1">
            <button
              onClick={() => setShowPlanPreview(!showPlanPreview)}
              className="flex items-center gap-2 text-[10px] w-full hover:bg-border-subtle/50 rounded px-1 py-0.5 -mx-1 transition"
            >
              <span className="text-emerald-400">{'\u2713'}</span>
              <span className="text-theme-secondary flex-1 text-left">Plan loaded</span>
              <span className="text-theme-faint text-[9px]">{showPlanPreview ? '\u25BC' : '\u25B6'} Review</span>
            </button>
            {showPlanPreview && planText && (
              <div className="mt-1 max-h-[200px] overflow-y-auto rounded border border-border-subtle bg-surface-base p-2">
                <pre className="text-[10px] text-theme-secondary whitespace-pre-wrap break-words font-sans leading-relaxed">
                  {planText}
                </pre>
              </div>
            )}
          </div>
        ) : (
          <div className="space-y-2">
            <div className="flex items-center gap-2 text-[10px] text-theme-muted">
              <span className="text-theme-faint">{'\u{1F4CB}'}</span>
              <span>No plan yet — paste below or use "Orchestrator" from a planner card</span>
            </div>
            {!showPaste && (
              <button
                onClick={() => setShowPaste(true)}
                className="text-[10px] px-3 py-1.5 rounded border border-dashed border-border text-theme-muted hover:text-theme-secondary hover:border-theme-muted transition"
              >
                Paste Plan
              </button>
            )}
            {showPaste && (
              <div className="space-y-2">
                <textarea
                  value={pasteText}
                  onChange={(e) => setPasteText(e.target.value)}
                  placeholder="Paste your plan markdown here..."
                  className="w-full h-24 rounded border border-border bg-surface-base px-2 py-1.5 text-[11px] text-theme-primary placeholder:text-theme-faint resize-none focus:outline-none focus:border-accent"
                />
                <div className="flex gap-2 justify-end">
                  <button
                    onClick={() => { setShowPaste(false); setPasteText('') }}
                    className="text-[10px] px-2 py-1 rounded text-theme-muted hover:text-theme-secondary transition"
                  >
                    Cancel
                  </button>
                  <button
                    onClick={handlePaste}
                    disabled={!pasteText.trim()}
                    className="text-[10px] px-3 py-1 rounded bg-accent text-white hover:bg-accent/80 transition disabled:opacity-50"
                  >
                    Load Plan
                  </button>
                </div>
              </div>
            )}
          </div>
        )}
      </div>

      {/* Execution Mode */}
      <div className="px-3 py-2 border-b border-border-subtle">
        <div className="text-[9px] font-medium text-theme-muted uppercase tracking-wide mb-1.5">
          Execution Mode
        </div>
        <div className="space-y-1.5">
          <label className="flex items-center gap-2 text-[10px] text-theme-secondary cursor-pointer">
            <input
              type="radio"
              name={`exec-mode-${orchestratorId}`}
              checked={!config.useAgentTeams}
              readOnly
              className="accent-accent"
            />
            Single Agent per Phase
          </label>
          <label className="flex items-center gap-2 text-[10px] text-theme-faint cursor-not-allowed">
            <input
              type="radio"
              name={`exec-mode-${orchestratorId}`}
              checked={config.useAgentTeams}
              disabled
              className="accent-accent"
            />
            Agent Teams
            <span className="px-1.5 py-0.5 rounded bg-border-subtle text-[8px] text-theme-faint uppercase tracking-wider">
              coming soon
            </span>
          </label>
        </div>
      </div>

      {/* Review & Retries */}
      <div className="px-3 py-2 border-b border-border-subtle">
        <div className="text-[9px] font-medium text-theme-muted uppercase tracking-wide mb-1.5">
          Review
        </div>
        <div className="space-y-1.5">
          <label className="flex items-center gap-2 text-[10px] text-theme-muted cursor-pointer">
            <input
              type="checkbox"
              checked={config.reviewEnabled}
              onChange={(e) => updateConfig(orchestratorId, { reviewEnabled: e.target.checked })}
              className="rounded border-border accent-accent"
            />
            <span className="text-theme-secondary">Review enabled</span>
          </label>
          <label className="flex items-center gap-2 text-[10px] text-theme-muted">
            <span className="text-theme-secondary">Retry attempts:</span>
            <input
              type="number"
              min={0}
              max={5}
              value={config.maxRetries}
              onChange={(e) => updateConfig(orchestratorId, { maxRetries: Math.max(0, Math.min(5, parseInt(e.target.value) || 0)) })}
              className="w-10 px-1 py-0.5 rounded border border-border bg-surface-base text-theme-primary text-[10px] text-center"
            />
          </label>
        </div>
      </div>

      {/* Parallelism */}
      <div className="px-3 py-2 border-b border-border-subtle">
        <div className="text-[9px] font-medium text-theme-muted uppercase tracking-wide mb-1.5">
          Parallelism
        </div>
        <div className="space-y-1.5">
          <label className="flex items-center gap-2 text-[10px] text-theme-muted cursor-pointer">
            <input
              type="checkbox"
              checked={config.monolithMode}
              onChange={(e) => updateConfig(orchestratorId, { monolithMode: e.target.checked })}
              className="rounded border-border accent-accent"
            />
            <span className="text-theme-secondary">Monolith Mode</span>
            <span className="text-[9px] text-theme-faint">(hierarchical sub-plans)</span>
          </label>
          {config.monolithMode && (
            <label className="flex items-center gap-2 text-[10px] text-theme-muted pl-4">
              <span className="text-theme-secondary">Max parallel sub-plans:</span>
              <input
                type="number"
                min={1}
                max={5}
                value={config.maxParallelSubPlans}
                onChange={(e) => updateConfig(orchestratorId, { maxParallelSubPlans: Math.max(1, Math.min(5, parseInt(e.target.value) || 2)) })}
                className="w-10 px-1 py-0.5 rounded border border-border bg-surface-base text-theme-primary text-[10px] text-center"
              />
            </label>
          )}
          <label className="flex items-center gap-2 text-[10px] text-theme-muted cursor-pointer">
            <input
              type="checkbox"
              checked={config.autoApproveStrategy}
              onChange={(e) => updateConfig(orchestratorId, { autoApproveStrategy: e.target.checked })}
              className="rounded border-border accent-accent"
            />
            <span className="text-theme-secondary">Auto-approve strategy</span>
            <span className="text-[9px] text-theme-faint">(skip review step)</span>
          </label>
        </div>
      </div>

      {/* Models */}
      <div className="px-3 py-2 border-b border-border-subtle">
        <div className="text-[9px] font-medium text-theme-muted uppercase tracking-wide mb-1.5">
          Models
        </div>
        <div className="space-y-1.5">
          <ModelSelect label="Brain" value={config.model} onChange={(v) => updateConfig(orchestratorId, { model: v })} />
          <ModelSelect label="Dev" value={config.devModel} onChange={(v) => updateConfig(orchestratorId, { devModel: v })} />
          <ModelSelect label="Reviewer" value={config.reviewModel} onChange={(v) => updateConfig(orchestratorId, { reviewModel: v })} />
        </div>
      </div>

      {/* Engine */}
      <div className="px-3 py-2 border-b border-border-subtle">
        <div className="text-[9px] font-medium text-theme-muted uppercase tracking-wide mb-1.5">
          Engine
        </div>
        <div className="flex items-center gap-1">
          {(['sdk', 'cli'] as const).map((eng) => (
            <button
              key={eng}
              onClick={() => updateConfig(orchestratorId, { engineType: eng })}
              className={`text-[10px] px-3 py-1 rounded border transition ${
                config.engineType === eng
                  ? 'border-accent bg-accent/10 text-accent font-medium'
                  : 'border-border text-theme-muted hover:text-theme-secondary hover:border-border-subtle'
              }`}
            >
              {eng.toUpperCase()}
            </button>
          ))}
        </div>
      </div>

      {/* Cleanup */}
      <div className="px-3 py-2 border-b border-border-subtle">
        <div className="text-[9px] font-medium text-theme-muted uppercase tracking-wide mb-1.5">
          Cleanup
        </div>
        <label className="flex items-center gap-2 text-[10px] text-theme-muted cursor-pointer">
          <input
            type="checkbox"
            checked={config.autoCleanup}
            onChange={(e) => updateConfig(orchestratorId, { autoCleanup: e.target.checked })}
            className="rounded border-border accent-accent"
          />
          <span className="text-theme-secondary">Auto-hide agents on completion</span>
        </label>
      </div>

      {/* Start Analysis Button */}
      <div className="px-3 py-3 space-y-2">
        <button
          onClick={() => confirmConfiguration(orchestratorId)}
          disabled={!hasPlan}
          className="w-full text-[11px] px-4 py-2 rounded bg-accent text-white hover:bg-accent/80 transition font-medium disabled:opacity-40 disabled:cursor-not-allowed"
        >
          {willQueue ? 'Queue for Analysis \u23F3' : 'Start Analysis \u25B6'}
        </button>
        {willQueue && hasPlan && (
          <p className="text-[9px] text-indigo-400/70 text-center mt-1.5">
            Another orchestrator is running. This plan will be queued.
          </p>
        )}
        {!hasPlan && (
          <p className="text-[9px] text-theme-faint text-center mt-1.5">
            Load a plan to begin
          </p>
        )}
        {onCancel && (
          <button
            onClick={onCancel}
            className="w-full text-[10px] px-4 py-1.5 rounded border border-border text-theme-muted hover:text-theme-secondary hover:border-border-subtle transition"
          >
            Back to Plan
          </button>
        )}
      </div>
    </div>
  )
}

function ModelSelect({ label, value, onChange }: { label: string; value: string; onChange: (v: string) => void }) {
  return (
    <div className="flex items-center gap-2">
      <span className="text-[10px] text-theme-secondary w-16 flex-shrink-0">{label}:</span>
      <select
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className="flex-1 rounded border border-border bg-surface-base px-1.5 py-0.5 text-[10px] text-theme-primary outline-none focus:border-accent"
      >
        {CLAUDE_MODELS.map((m) => (
          <option key={m.value} value={m.value} className="bg-neutral-800 text-neutral-100">{m.shortLabel}</option>
        ))}
      </select>
    </div>
  )
}
