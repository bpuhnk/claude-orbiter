// ─── Phase Row Component ───

import { useState } from 'react'
import { useOrbiterStore } from '../../stores/orbiter-store'
import type { PhaseDefinition } from '../../../shared/orchestrator-types'
import { extractLastAssistantText } from '../../stores/lib/workflow-engine'

const STATUS_CONFIG: Record<string, { icon: string; color: string; pulse?: boolean }> = {
  'pending':        { icon: '\u23F3', color: 'text-theme-faint' },
  'dev-running':    { icon: '\u{1F528}', color: 'text-blue-400', pulse: true },
  'dev-complete':   { icon: '\u2705', color: 'text-yellow-400' },
  'review-running': { icon: '\u{1F50D}', color: 'text-purple-400', pulse: true },
  'review-pass':    { icon: '\u2705', color: 'text-emerald-400' },
  'review-fail':    { icon: '\u274C', color: 'text-red-400' },
  'retrying':       { icon: '\u{1F504}', color: 'text-orange-400', pulse: true },
  'done':           { icon: '\u2705', color: 'text-emerald-400' },
  'error':          { icon: '\u274C', color: 'text-red-400' },
  'skipped':        { icon: '\u23ED', color: 'text-theme-faint' },
}

export function PhaseRow({ phase, engineType, workflowId, orchestratorId, hiddenChildIds }: {
  phase: PhaseDefinition
  engineType?: 'sdk' | 'cli'
  workflowId?: string
  orchestratorId?: string
  hiddenChildIds?: string[]
}) {
  const [expanded, setExpanded] = useState(false)
  const zoomToNode = useOrbiterStore((s) => s.zoomToNode)
  const toggleCardVisibility = useOrbiterStore((s) => s.toggleCardVisibility)

  const hiddenSet = hiddenChildIds ? new Set(hiddenChildIds) : null

  const cfg = STATUS_CONFIG[phase.status] || STATUS_CONFIG.pending

  return (
    <div className="border-b border-border-subtle last:border-b-0">
      <button
        onClick={() => setExpanded(!expanded)}
        className="flex items-center gap-2 w-full px-3 py-1.5 text-left hover:bg-border-subtle/50 transition text-xs"
      >
        <svg
          viewBox="0 0 16 16"
          fill="none"
          className={`w-2.5 h-2.5 transition-transform flex-shrink-0 ${expanded ? 'rotate-90' : ''}`}
          stroke="currentColor"
          strokeWidth="2.5"
          strokeLinecap="round"
        >
          <path d="M6 4l4 4-4 4" />
        </svg>

        <span className={`flex-shrink-0 text-sm ${cfg.pulse ? 'animate-pulse' : ''}`}>
          {cfg.icon}
        </span>

        <span className="flex-1 truncate text-theme-primary font-medium">
          {phase.title}
        </span>

        {phase.agentModel && (
          <span className={`text-[9px] px-1 py-0.5 rounded flex-shrink-0 ${
            phase.agentModel.includes('haiku')
              ? 'bg-teal-500/10 text-teal-400'
              : phase.agentModel.includes('opus')
                ? 'bg-purple-500/10 text-purple-400'
                : 'bg-blue-500/10 text-blue-400'
          }`}>
            {phase.agentModel.includes('haiku') ? 'Haiku' : phase.agentModel.includes('sonnet') ? 'Sonnet' : phase.agentModel.includes('opus') ? 'Opus' : phase.agentModel}
          </span>
        )}

        {phase.subAgents.length > 0 && (
          <span className="text-[9px] px-1 py-0.5 rounded bg-blue-500/10 text-blue-400 flex-shrink-0">
            {phase.subAgents.length} agents
          </span>
        )}

        {phase.retryCount > 0 && (
          <span className="text-[9px] px-1 py-0.5 rounded bg-orange-500/10 text-orange-400 flex-shrink-0">
            retry {phase.retryCount}/{phase.maxRetries}
          </span>
        )}

        {phase.reviewVerdict && (
          <span className={`text-[9px] px-1 py-0.5 rounded flex-shrink-0 ${
            phase.reviewVerdict === 'fail'
              ? 'bg-red-500/10 text-red-400'
              : 'bg-emerald-500/10 text-emerald-400'
          }`}>
            {phase.reviewVerdict === 'fail' ? 'FAIL' : 'PASS'}
          </span>
        )}
      </button>

      {expanded && (
        <div className="px-3 pb-2 pl-8 space-y-1.5">
          {phase.description && (
            <p className="text-[10px] text-theme-muted leading-relaxed whitespace-pre-wrap line-clamp-6">
              {phase.description.slice(0, 500)}
            </p>
          )}

          {phase.successCriteria && (
            <div>
              <span className="text-[9px] text-theme-faint uppercase tracking-wide">Success Criteria</span>
              <p className="text-[10px] text-theme-muted mt-0.5">{phase.successCriteria}</p>
            </div>
          )}

          {phase.files.length > 0 && (
            <div className="flex flex-wrap gap-1">
              {phase.files.slice(0, 5).map((f) => (
                <span key={f} className="text-[9px] px-1.5 py-0.5 rounded bg-border-subtle text-theme-muted font-mono truncate max-w-[200px]">
                  {f}
                </span>
              ))}
              {phase.files.length > 5 && (
                <span className="text-[9px] text-theme-faint">+{phase.files.length - 5} more</span>
              )}
            </div>
          )}

          {/* Sub-agents (fan-out) */}
          {phase.subAgents.length > 0 && (
            <div className="space-y-1">
              <span className="text-[9px] text-theme-faint uppercase tracking-wide">Sub-Agents</span>
              {phase.subAgents.map((sa) => {
                const saStatus = sa.status === 'running' ? 'text-blue-400' : sa.status === 'complete' ? 'text-emerald-400' : sa.status === 'error' ? 'text-red-400' : 'text-theme-faint'
                return (
                  <div key={sa.id} className="flex items-center gap-1.5 text-[10px]">
                    <span className={saStatus}>
                      {sa.status === 'running' ? '\u{1F528}' : sa.status === 'complete' ? '\u2705' : sa.status === 'error' ? '\u274C' : '\u23F3'}
                    </span>
                    <span className="text-theme-muted truncate flex-1">{sa.description || sa.id}</span>
                    <span className="text-theme-faint font-mono">{sa.files.length}f</span>
                    {sa.devCostUsd > 0 && <span className="text-theme-faint font-mono">${sa.devCostUsd.toFixed(2)}</span>}
                    {sa.devCardId && (
                      <CardVisibilityButton
                        cardId={sa.devCardId}
                        label={sa.devCardId}
                        isHidden={hiddenSet?.has(sa.devCardId) ?? false}
                        orchestratorId={orchestratorId}
                        onZoom={zoomToNode}
                        onToggle={toggleCardVisibility}
                        color="blue"
                      />
                    )}
                  </div>
                )
              })}
            </div>
          )}

          {/* Dev output summary (single-dev mode) */}
          {phase.devCardId && phase.subAgents.length === 0 && (
            <CardOutputSummary cardId={phase.devCardId} label="Dev" cost={phase.devCostUsd} />
          )}

          {/* Reviewer output summary */}
          {phase.reviewerCardId && (
            <CardOutputSummary cardId={phase.reviewerCardId} label="Review" cost={phase.reviewCostUsd} />
          )}

          <div className="flex items-center gap-2 flex-wrap">
            {phase.devCardId && (
              <CardVisibilityButton
                cardId={phase.devCardId}
                label={`Dev: ${phase.devCardId}`}
                isHidden={hiddenSet?.has(phase.devCardId) ?? false}
                orchestratorId={orchestratorId}
                onZoom={zoomToNode}
                onToggle={toggleCardVisibility}
                color="blue"
              />
            )}
            {phase.reviewerCardId && (
              <CardVisibilityButton
                cardId={phase.reviewerCardId}
                label={`Reviewer: ${phase.reviewerCardId}`}
                isHidden={hiddenSet?.has(phase.reviewerCardId) ?? false}
                orchestratorId={orchestratorId}
                onZoom={zoomToNode}
                onToggle={toggleCardVisibility}
                color="purple"
              />
            )}
            {engineType === 'cli' && workflowId && (
              <span className="text-[9px] px-1.5 py-0.5 rounded bg-border-subtle text-theme-faint font-mono">
                .orbiter/workflows/{workflowId}/phase-{phase.index}.md
              </span>
            )}
          </div>
        </div>
      )}
    </div>
  )
}

function CardOutputSummary({ cardId, label, cost }: { cardId: string; label: string; cost?: number }) {
  const messages = useOrbiterStore((s) => s.cards[cardId]?.messages)
  if (!messages || messages.length === 0) return null
  const text = extractLastAssistantText(messages)
  return <OutputSummary label={label} text={text} cost={cost} />
}

function CardVisibilityButton({ cardId, label, isHidden, orchestratorId, onZoom, onToggle, color }: {
  cardId: string
  label: string
  isHidden: boolean
  orchestratorId?: string
  onZoom: (id: string) => void
  onToggle: (orchId: string, cardId: string) => void
  color: 'blue' | 'purple'
}) {
  const bg = color === 'blue' ? 'bg-blue-500/10' : 'bg-purple-500/10'
  const text_ = color === 'blue' ? 'text-blue-400' : 'text-purple-400'
  const hoverBg = color === 'blue' ? 'hover:bg-blue-500/20' : 'hover:bg-purple-500/20'

  if (isHidden && orchestratorId) {
    return (
      <button
        onClick={(e) => { e.stopPropagation(); onToggle(orchestratorId, cardId); onZoom(cardId) }}
        className={`text-[9px] px-1.5 py-0.5 rounded ${bg} ${text_} ${hoverBg} transition flex items-center gap-1`}
        title="Show card on canvas"
      >
        <svg viewBox="0 0 16 16" fill="none" className="w-2.5 h-2.5" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
          <path d="M1 8s2.5-5 7-5 7 5 7 5-2.5 5-7 5-7-5-7-5z" />
          <circle cx="8" cy="8" r="2" />
        </svg>
        {label}
      </button>
    )
  }

  return (
    <span className="inline-flex items-center gap-0.5">
      <button
        onClick={(e) => { e.stopPropagation(); onZoom(cardId) }}
        className={`text-[9px] px-1.5 py-0.5 rounded-l ${bg} ${text_} ${hoverBg} transition`}
      >
        {label}
      </button>
      {orchestratorId && (
        <button
          onClick={(e) => { e.stopPropagation(); onToggle(orchestratorId, cardId) }}
          className={`text-[9px] px-1 py-0.5 rounded-r ${bg} ${text_} ${hoverBg} transition`}
          title="Hide card from canvas"
        >
          <svg viewBox="0 0 16 16" fill="none" className="w-2.5 h-2.5" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
            <path d="M2 2l12 12" />
            <path d="M6.5 6.5a2 2 0 002.8 2.8" />
            <path d="M1 8s2.5-5 7-5c1 0 1.8.2 2.5.5" />
            <path d="M15 8s-2.5 5-7 5c-1 0-1.8-.2-2.5-.5" />
          </svg>
        </button>
      )}
    </span>
  )
}

function OutputSummary({ label, text, cost }: { label: string; text: string | null; cost?: number }) {
  const [showFull, setShowFull] = useState(false)
  if (!text) return null

  const truncated = text.length > 300 && !showFull
  const display = truncated ? text.slice(0, 300) + '...' : text

  return (
    <div className="border-l-2 border-border-subtle pl-2">
      <div className="flex items-center gap-2">
        <span className="text-[9px] text-theme-faint uppercase tracking-wide">{label} Output</span>
        {cost != null && cost > 0 && (
          <span className="text-[9px] font-mono text-theme-faint">${cost.toFixed(2)}</span>
        )}
      </div>
      <p className="text-[10px] text-theme-muted mt-0.5 whitespace-pre-wrap leading-relaxed">
        {display}
      </p>
      {text.length > 300 && (
        <button
          onClick={(e) => { e.stopPropagation(); setShowFull(!showFull) }}
          className="text-[9px] text-accent hover:text-accent/80 transition mt-0.5"
        >
          {showFull ? 'Show less' : 'Show more'}
        </button>
      )}
    </div>
  )
}
