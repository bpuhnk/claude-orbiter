import { useState } from 'react'
import { useOrbiterStore } from '../../stores/orbiter-store'

const DISMISSED_KEY = 'orbiter:tutorial-dismissed'
const COMPLETED_KEY = 'orbiter:tutorial-completed'

function isDismissed(): boolean {
  try {
    return localStorage.getItem(DISMISSED_KEY) === 'true' || localStorage.getItem(COMPLETED_KEY) === 'true'
  } catch { return false }
}

export function WelcomeModal() {
  const hasProjects = useOrbiterStore((s) => Object.keys(s.projects).length > 0)
  const [visible, setVisible] = useState(!isDismissed() && !hasProjects)
  const [dontShow, setDontShow] = useState(false)

  if (!visible) return null

  const handleStart = () => {
    setVisible(false)
    useOrbiterStore.getState().startTutorial()
  }

  const handleSkip = () => {
    setVisible(false)
    if (dontShow) {
      try { localStorage.setItem(DISMISSED_KEY, 'true') } catch { /* ignore */ }
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center" style={{ backgroundColor: 'var(--surface-overlay)' }} onClick={handleSkip}>
      <div
        className="w-[440px] rounded-2xl border border-border bg-surface-card p-8 shadow-2xl shadow-black/50"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Logo / Brand */}
        <div className="flex items-center gap-3 mb-6">
          <div className="w-10 h-10 rounded-xl bg-accent-subtle flex items-center justify-center">
            <svg viewBox="0 0 16 16" fill="none" className="w-5 h-5 text-accent" stroke="currentColor" strokeWidth="1.2">
              <circle cx="8" cy="8" r="3" />
              <ellipse cx="8" cy="8" rx="7" ry="3" transform="rotate(-30 8 8)" />
            </svg>
          </div>
          <div>
            <h1 className="text-lg font-bold text-theme-primary">Claude Orbiter</h1>
            <p className="text-xs text-theme-muted">AI-powered development workspace</p>
          </div>
        </div>

        {/* Welcome text */}
        <p className="text-sm text-theme-secondary mb-2">
          Welcome! Orbiter gives you an infinite canvas where AI instances, terminals, editors, and browsers live as cards you can arrange freely.
        </p>
        <p className="text-sm text-theme-muted mb-6">
          Take a quick tour to learn how everything works, or jump right in.
        </p>

        {/* Actions */}
        <div className="flex items-center justify-between">
          <label className="flex items-center gap-2 text-xs text-theme-muted cursor-pointer select-none">
            <input
              type="checkbox"
              checked={dontShow}
              onChange={(e) => setDontShow(e.target.checked)}
              className="rounded border-border bg-border-subtle text-accent focus:ring-accent"
            />
            Don't show again
          </label>

          <div className="flex items-center gap-2">
            <button
              onClick={handleSkip}
              className="px-4 py-2 text-sm text-theme-muted hover:text-theme-secondary transition rounded-lg"
            >
              Skip
            </button>
            <button
              onClick={handleStart}
              className="px-5 py-2 text-sm font-medium text-white bg-accent hover:bg-accent/80 transition rounded-lg shadow-lg shadow-accent/20"
            >
              Take the Tour
            </button>
          </div>
        </div>
      </div>
    </div>
  )
}
