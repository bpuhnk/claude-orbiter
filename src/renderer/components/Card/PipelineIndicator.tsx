import { useState, useMemo } from 'react'
import { usePipelineStore } from '../../stores/pipeline-store'

export function PipelineIndicator({ cardId }: { cardId: string }) {
  const pipelines = usePipelineStore((s) => s.pipelines)
  const pipeline = useMemo(
    () => pipelines.find((p) => p.steps.some((s) => s.cardId === cardId)) || null,
    [pipelines, cardId]
  )
  const [expanded, setExpanded] = useState(false)

  if (!pipeline || pipeline.steps.length < 2) return null

  const currentStep = pipeline.steps[pipeline.currentStepIndex]
  const stepCount = pipeline.steps.length

  if (!expanded) {
    return (
      <button
        onClick={() => setExpanded(true)}
        className="w-full text-left px-[0.75em] py-[0.25em] text-[0.625em] text-theme-muted bg-surface-elevated/50 border-b border-border-subtle hover:bg-surface-elevated transition flex items-center gap-[0.25em]"
      >
        <span>Pipeline: step {pipeline.currentStepIndex + 1}/{stepCount}</span>
        {currentStep && (
          <>
            <span className="text-theme-faint">&mdash;</span>
            <span>{currentStep.cardIcon} {currentStep.cardName}</span>
            <StepStatusBadge status={currentStep.status} />
          </>
        )}
        <span className="ml-auto text-theme-faint">{'\u25BE'}</span>
      </button>
    )
  }

  return (
    <div className="border-b border-border-subtle bg-surface-elevated/30">
      <button
        onClick={() => setExpanded(false)}
        className="w-full text-left px-[0.75em] py-[0.25em] text-[0.625em] text-theme-muted hover:text-theme-secondary transition flex items-center justify-between"
      >
        <span>Pipeline: {pipeline.name}</span>
        <span>{'\u25B4'}</span>
      </button>
      <div className="px-[0.75em] pb-[0.5em] flex items-center gap-[0.25em] overflow-x-auto">
        {pipeline.steps.map((step, i) => (
          <div key={step.cardId} className="flex items-center gap-[0.25em] flex-shrink-0">
            {i > 0 && <span className="text-theme-faint text-[0.5625em]">{'\u2192'}</span>}
            <div
              className={`rounded-md border px-[0.5em] py-[0.25em] text-[0.5625em] ${
                step.status === 'running'
                  ? 'border-accent bg-accent-subtle text-accent'
                  : step.status === 'completed'
                    ? 'border-border bg-border-subtle text-theme-muted'
                    : step.status === 'error'
                      ? 'border-status-error/30 bg-status-error/5 text-status-error'
                      : 'border-border-subtle text-theme-faint'
              }`}
            >
              <div className="flex items-center gap-[0.25em]">
                <StepStatusIcon status={step.status} />
                <span>{step.cardIcon}</span>
                <span className="max-w-[3.75em] truncate">{step.cardName}</span>
              </div>
              {step.iterationInfo && (
                <div className="text-[0.5em] text-theme-faint mt-[0.125em]">
                  {step.iterationInfo.current}/{step.iterationInfo.max}
                </div>
              )}
            </div>
          </div>
        ))}
      </div>
    </div>
  )
}

function StepStatusIcon({ status }: { status: string }) {
  switch (status) {
    case 'completed': return <span className="text-[0.5em]">{'\u2705'}</span>
    case 'running': return <span className="text-[0.5em] animate-pulse">{'\u23F3'}</span>
    case 'error': return <span className="text-[0.5em]">{'\u274C'}</span>
    case 'queuing': return <span className="text-[0.5em]">{'\u23F8'}</span>
    default: return <span className="text-[0.5em] text-theme-faint">{'\u25CB'}</span>
  }
}

function StepStatusBadge({ status }: { status: string }) {
  const color = status === 'running' ? 'text-accent' : status === 'error' ? 'text-status-error' : 'text-theme-faint'
  return <span className={`text-[0.5625em] ${color}`}>{status}</span>
}
