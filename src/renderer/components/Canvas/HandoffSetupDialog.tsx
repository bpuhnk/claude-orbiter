import { useState } from 'react'
import type { HandoffMode } from '../../../shared/handoff-types'
import { TEMPLATE_TRANSFORMS } from '../../../shared/handoff-types'
import type { CardState } from '../../../shared/types'

interface HandoffSetupDialogProps {
  sourceCard: CardState
  targetCard: CardState
  onConfirm: (config: {
    mode: HandoffMode
    transformPrompt?: string
    maxIterations?: number
  }) => void
  onClose: () => void
}

export function HandoffSetupDialog({ sourceCard, targetCard, onConfirm, onClose }: HandoffSetupDialogProps) {
  const defaultTransform = TEMPLATE_TRANSFORMS[sourceCard.templateId || ''] || ''

  const [mode, setMode] = useState<HandoffMode>('auto-on-completion')
  const [transformPrompt, setTransformPrompt] = useState(defaultTransform)
  const [enableLoop, setEnableLoop] = useState(false)
  const [maxIterations, setMaxIterations] = useState('2')

  const handleConfirm = () => {
    onConfirm({
      mode,
      transformPrompt: transformPrompt || undefined,
      maxIterations: enableLoop ? parseInt(maxIterations) || 2 : undefined,
    })
  }

  return (
    <div className="fixed inset-0 z-[80] flex items-center justify-center bg-black/50" onClick={onClose}>
      <div
        className="w-full max-w-md rounded-xl border border-border bg-surface shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="border-b border-border px-4 py-3">
          <h2 className="text-sm font-medium text-theme-primary">Set Up Handoff</h2>
        </div>

        <div className="px-4 py-3 space-y-4">
          {/* Source → Target */}
          <div className="flex items-center gap-2 text-xs text-theme-secondary">
            <span>{sourceCard.icon || '\u25cf'} {sourceCard.label}</span>
            <span className="text-theme-faint">\u2192</span>
            <span>{targetCard.icon || '\u25cf'} {targetCard.label}</span>
          </div>

          {/* Mode */}
          <div className="space-y-1.5">
            <div className="text-[10px] text-theme-muted font-medium uppercase tracking-wider">When to hand off</div>
            {([
              ['manual', 'Manual only (right-click to send)'],
              ['auto-on-completion', `Auto when ${sourceCard.label} completes`],
              ['auto-on-artifact', `Auto when ${sourceCard.label} produces a matching artifact`],
            ] as [HandoffMode, string][]).map(([value, label]) => (
              <label key={value} className="flex items-center gap-2 text-xs text-theme-secondary cursor-pointer">
                <input
                  type="radio"
                  name="handoff-mode"
                  value={value}
                  checked={mode === value}
                  onChange={() => setMode(value)}
                  className="accent-accent"
                />
                {label}
              </label>
            ))}
          </div>

          {/* Transform prompt */}
          <div className="space-y-1">
            <div className="text-[10px] text-theme-muted font-medium uppercase tracking-wider">Transform prompt</div>
            <textarea
              value={transformPrompt}
              onChange={(e) => setTransformPrompt(e.target.value)}
              placeholder="Optional. Use {content} for the source output."
              rows={3}
              className="w-full rounded border border-border bg-surface-elevated px-3 py-2 text-xs text-theme-primary placeholder-theme-muted outline-none focus:border-accent resize-y font-mono"
            />
            {defaultTransform && (
              <div className="text-[9px] text-theme-faint">
                Auto-filled from {sourceCard.label} template
              </div>
            )}
          </div>

          {/* Feedback loop */}
          <div className="space-y-1.5">
            <label className="flex items-center gap-2 text-xs text-theme-secondary cursor-pointer">
              <input
                type="checkbox"
                checked={enableLoop}
                onChange={(e) => setEnableLoop(e.target.checked)}
                className="accent-accent"
              />
              Enable feedback loop back to source
            </label>
            {enableLoop && (
              <div className="flex items-center gap-2 pl-5">
                <span className="text-xs text-theme-muted">Max iterations:</span>
                <input
                  type="number"
                  value={maxIterations}
                  onChange={(e) => setMaxIterations(e.target.value)}
                  min="1"
                  max="10"
                  className="w-16 rounded border border-border bg-surface-elevated px-2 py-1 text-xs text-theme-primary outline-none focus:border-accent"
                />
              </div>
            )}
          </div>
        </div>

        <div className="flex items-center justify-end gap-2 border-t border-border px-4 py-3">
          <button onClick={onClose} className="rounded border border-border px-3 py-1.5 text-xs text-theme-secondary hover:bg-border transition">
            Cancel
          </button>
          <button onClick={handleConfirm} className="rounded bg-accent px-4 py-1.5 text-xs text-white hover:bg-accent/80 transition">
            Connect
          </button>
        </div>
      </div>
    </div>
  )
}
