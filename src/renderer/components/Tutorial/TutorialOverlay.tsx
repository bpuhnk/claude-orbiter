import { useState, useEffect, useCallback, useRef } from 'react'
import { createPortal } from 'react-dom'
import { useReactFlow } from '@xyflow/react'
import { useOrbiterStore } from '../../stores/orbiter-store'
import { TUTORIAL_STEPS, type TutorialStep } from './tutorialSteps'

// Approximate node dimensions (same as Canvas.tsx)
const NODE_WIDTHS: Record<string, number> = { claudeCard: 380, projectCard: 320, terminalCard: 480, quickCommandsCard: 300, editorCard: 600, browserCard: 640 }
const NODE_HEIGHTS: Record<string, number> = { claudeCard: 400, projectCard: 380, terminalCard: 320, quickCommandsCard: 320, editorCard: 450, browserCard: 480 }

interface SpotlightRect {
  x: number
  y: number
  width: number
  height: number
}

function getNodeType(nodeId: string): string {
  if (nodeId.includes('project')) return 'projectCard'
  if (nodeId.includes('agent')) return 'claudeCard'
  if (nodeId.includes('claude')) return 'claudeCard'
  if (nodeId.includes('terminal')) return 'terminalCard'
  if (nodeId.includes('quickcmds')) return 'quickCommandsCard'
  if (nodeId.includes('editor')) return 'editorCard'
  if (nodeId.includes('browser')) return 'browserCard'
  return 'claudeCard'
}

/** Rendered inside CanvasInner (within ReactFlowProvider) */
export function TutorialCanvasController() {
  const tutorialActive = useOrbiterStore((s) => s.tutorialActive)
  const tutorialStep = useOrbiterStore((s) => s.tutorialStep)
  const reactFlow = useReactFlow()

  useEffect(() => {
    if (!tutorialActive) return
    const step = TUTORIAL_STEPS[tutorialStep]
    if (!step) return

    if (step.canvasAction === 'fitAll') {
      reactFlow.fitView({ duration: 400, padding: 0.3 })
    } else if (step.canvasAction === 'fitNode' && step.targetNodeId) {
      const type = getNodeType(step.targetNodeId)
      const w = NODE_WIDTHS[type] || 380
      const h = NODE_HEIGHTS[type] || 400
      const state = useOrbiterStore.getState()

      // Find position from store
      const pos =
        state.projects[step.targetNodeId]?.position ??
        state.cards[step.targetNodeId]?.position ??
        state.terminals[step.targetNodeId]?.position ??
        state.editors[step.targetNodeId]?.position ??
        state.browsers[step.targetNodeId]?.position ??
        state.quickCommands[step.targetNodeId]?.position

      if (pos) {
        reactFlow.fitBounds(
          { x: pos.x, y: pos.y, width: w, height: h },
          { duration: 400, padding: 0.3 }
        )
      }
    }
  }, [tutorialActive, tutorialStep, reactFlow])

  return null
}

/** Portal overlay — rendered in App.tsx */
export function TutorialOverlay() {
  const tutorialActive = useOrbiterStore((s) => s.tutorialActive)
  const tutorialStep = useOrbiterStore((s) => s.tutorialStep)
  const [spotlight, setSpotlight] = useState<SpotlightRect | null>(null)
  const [visible, setVisible] = useState(false)
  const prevStepRef = useRef(-1)
  const retryTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)

  const step = TUTORIAL_STEPS[tutorialStep] as TutorialStep | undefined
  const totalSteps = TUTORIAL_STEPS.length
  const isFirst = tutorialStep === 0
  const isLast = tutorialStep === totalSteps - 1

  // Run onEnter/onExit when step changes
  useEffect(() => {
    if (!tutorialActive) return
    const prev = prevStepRef.current
    if (prev >= 0 && prev < TUTORIAL_STEPS.length) {
      TUTORIAL_STEPS[prev].onExit?.(useOrbiterStore.getState())
    }
    if (tutorialStep < TUTORIAL_STEPS.length) {
      TUTORIAL_STEPS[tutorialStep].onEnter?.(useOrbiterStore.getState())
    }
    prevStepRef.current = tutorialStep
  }, [tutorialActive, tutorialStep])

  // Compute spotlight position after canvas animation
  useEffect(() => {
    if (!tutorialActive || !step) {
      setSpotlight(null)
      setVisible(false)
      return
    }

    setVisible(false)

    const computeRect = () => {
      let rect: SpotlightRect | null = null

      if (step.targetSelector) {
        // Support comma-separated selectors — compute bounding union of all matches
        const els = document.querySelectorAll(step.targetSelector)
        if (els.length > 0) {
          let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity
          let valid = false
          els.forEach((el) => {
            const r = el.getBoundingClientRect()
            if (r.width > 1 && r.height > 1) {
              minX = Math.min(minX, r.left)
              minY = Math.min(minY, r.top)
              maxX = Math.max(maxX, r.right)
              maxY = Math.max(maxY, r.bottom)
              valid = true
            }
          })
          if (valid) {
            const pad = step.spotlightPadding ?? 12
            rect = { x: minX - pad, y: minY - pad, width: maxX - minX + pad * 2, height: maxY - minY + pad * 2 }
          }
        }
        // If targetSelector failed but we have a targetNodeId, fall back to the node
        if (!rect && step.targetNodeId) {
          const nodeEl = document.querySelector(`[data-id="${step.targetNodeId}"]`)
          if (nodeEl) {
            const r = nodeEl.getBoundingClientRect()
            const pad = step.spotlightPadding ?? 12
            rect = { x: r.left - pad, y: r.top - pad, width: r.width + pad * 2, height: r.height + pad * 2 }
          }
        }
      } else if (step.targetNodeId) {
        const nodeEl = document.querySelector(`[data-id="${step.targetNodeId}"]`)
        if (nodeEl) {
          const r = nodeEl.getBoundingClientRect()
          const pad = step.spotlightPadding ?? 12
          rect = { x: r.left - pad, y: r.top - pad, width: r.width + pad * 2, height: r.height + pad * 2 }
        }
      }

      return rect
    }

    const timer = setTimeout(() => {
      let rect = computeRect()

      // If we couldn't find the element, retry once more after another 500ms
      if (!rect && (step.targetSelector || step.targetNodeId)) {
        const retryTimer = setTimeout(() => {
          rect = computeRect()
          setSpotlight(rect)
          setVisible(true)
        }, 500)
        // Store for cleanup
        retryTimerRef.current = retryTimer
        return
      }

      setSpotlight(rect)
      setVisible(true)
    }, 500) // wait for canvas pan animation

    return () => {
      clearTimeout(timer)
      if (retryTimerRef.current) clearTimeout(retryTimerRef.current)
    }
  }, [tutorialActive, tutorialStep, step])

  // Keyboard navigation
  useEffect(() => {
    if (!tutorialActive) return
    const handler = (e: KeyboardEvent) => {
      if (e.key === 'ArrowRight' || e.key === 'Enter') {
        e.preventDefault()
        e.stopPropagation()
        if (isLast) {
          useOrbiterStore.getState().endTutorial()
        } else {
          useOrbiterStore.getState().nextTutorialStep()
        }
      } else if (e.key === 'ArrowLeft') {
        e.preventDefault()
        e.stopPropagation()
        if (!isFirst) useOrbiterStore.getState().prevTutorialStep()
      } else if (e.key === 'Escape') {
        e.preventDefault()
        e.stopPropagation()
        useOrbiterStore.getState().endTutorial()
      }
    }
    document.addEventListener('keydown', handler, true)
    return () => document.removeEventListener('keydown', handler, true)
  }, [tutorialActive, isFirst, isLast])

  const handleNext = useCallback(() => {
    if (isLast) {
      useOrbiterStore.getState().endTutorial()
    } else {
      useOrbiterStore.getState().nextTutorialStep()
    }
  }, [isLast])

  const handlePrev = useCallback(() => {
    if (!isFirst) useOrbiterStore.getState().prevTutorialStep()
  }, [isFirst])

  const handleSkip = useCallback(() => {
    useOrbiterStore.getState().endTutorial()
  }, [])

  if (!tutorialActive || !step) return null

  // Compute tooltip position
  const tooltipStyle = computeTooltipPosition(spotlight, step.placement)

  return createPortal(
    <div className="fixed inset-0 z-[45]" style={{ pointerEvents: 'auto' }}>
      {/* SVG spotlight mask */}
      <svg className="absolute inset-0 w-full h-full" style={{ pointerEvents: 'none' }}>
        <defs>
          <mask id="tutorial-spotlight-mask">
            <rect width="100%" height="100%" fill="white" />
            {spotlight && (
              <rect
                x={spotlight.x}
                y={spotlight.y}
                width={spotlight.width}
                height={spotlight.height}
                rx={12}
                fill="black"
              />
            )}
          </mask>
        </defs>
        <rect
          width="100%"
          height="100%"
          fill="var(--surface-spotlight)"
          mask="url(#tutorial-spotlight-mask)"
          style={{ pointerEvents: 'auto' }}
        />
      </svg>

      {/* Spotlight border glow */}
      {spotlight && (
        <div
          className="absolute rounded-xl border border-accent shadow-lg shadow-accent/10 transition-all duration-300"
          style={{
            left: spotlight.x,
            top: spotlight.y,
            width: spotlight.width,
            height: spotlight.height,
            pointerEvents: 'none',
          }}
        />
      )}

      {/* Tooltip */}
      <div
        className={`absolute z-10 w-[340px] rounded-xl border border-border bg-surface-elevated p-5 shadow-2xl shadow-black/50 transition-opacity duration-200 ${
          visible ? 'opacity-100' : 'opacity-0'
        }`}
        style={{ ...tooltipStyle, pointerEvents: 'auto' }}
      >
        {/* Step counter */}
        <div className="flex items-center justify-between mb-3">
          <span className="text-[10px] text-theme-muted font-mono">
            {tutorialStep + 1} of {totalSteps}
          </span>
          <button
            onClick={handleSkip}
            className="text-[10px] text-theme-muted hover:text-theme-muted transition"
          >
            Skip tour
          </button>
        </div>

        {/* Title */}
        <h3 className="text-sm font-semibold text-theme-primary mb-2">{step.title}</h3>

        {/* Description */}
        <p className="text-xs text-theme-tertiary leading-relaxed mb-4">{step.description}</p>

        {/* Progress bar */}
        <div className="h-0.5 bg-border-subtle rounded-full mb-4 overflow-hidden">
          <div
            className="h-full bg-accent/60 rounded-full transition-all duration-300"
            style={{ width: `${((tutorialStep + 1) / totalSteps) * 100}%` }}
          />
        </div>

        {/* Navigation */}
        <div className="flex items-center justify-between">
          <button
            onClick={handlePrev}
            disabled={isFirst}
            className={`px-3 py-1.5 text-xs rounded-lg transition ${
              isFirst
                ? 'text-theme-faint cursor-not-allowed'
                : 'text-theme-muted hover:text-theme-secondary hover:bg-border-subtle'
            }`}
          >
            Back
          </button>
          <button
            onClick={handleNext}
            className="px-4 py-1.5 text-xs font-medium text-white bg-accent hover:bg-accent/80 transition rounded-lg"
          >
            {isLast ? 'Finish' : 'Next'}
          </button>
        </div>
      </div>
    </div>,
    document.body
  )
}

function computeTooltipPosition(
  spotlight: SpotlightRect | null,
  placement: TutorialStep['placement']
): React.CSSProperties {
  const TOOLTIP_WIDTH = 340
  const GAP = 20
  const MARGIN = 20

  if (!spotlight) {
    // Center on screen
    return {
      left: `calc(50% - ${TOOLTIP_WIDTH / 2}px)`,
      top: '40%',
    }
  }

  const vw = window.innerWidth
  const vh = window.innerHeight

  let left = 0
  let top = 0

  switch (placement) {
    case 'right':
      left = spotlight.x + spotlight.width + GAP
      top = spotlight.y + spotlight.height / 2 - 100
      break
    case 'left':
      left = spotlight.x - TOOLTIP_WIDTH - GAP
      top = spotlight.y + spotlight.height / 2 - 100
      break
    case 'bottom':
      left = spotlight.x + spotlight.width / 2 - TOOLTIP_WIDTH / 2
      top = spotlight.y + spotlight.height + GAP
      break
    case 'top':
      left = spotlight.x + spotlight.width / 2 - TOOLTIP_WIDTH / 2
      top = spotlight.y - GAP - 200
      break
  }

  // Clamp to viewport
  left = Math.max(MARGIN, Math.min(left, vw - TOOLTIP_WIDTH - MARGIN))
  top = Math.max(MARGIN, Math.min(top, vh - 250))

  return { left, top }
}
