// ─── DockedToolPanel ───
// Renders tool sub-agent cards as side-tabs docked to the right edge of a parent card.
// Mirrors the DockedEditorPanel pattern: collapsed vertical strip + expandable content panel.

import { useCallback, useRef } from 'react'
import { useOrbiterStore } from '../../stores/orbiter-store'
import { CardBody } from './CardBody'
import type { CardState } from '../../../shared/types'

const terminalStatuses = new Set(['completed', 'error', 'stopped'])

// ─── Vertical drag separator (adapted from DockedEditorPanel) ───

function VerticalSeparator({ parentCardId }: { parentCardId: string }) {
  const dragging = useRef(false)
  const startX = useRef(0)
  const startWidth = useRef(0)

  const handleMouseDown = useCallback((e: React.MouseEvent) => {
    e.preventDefault()
    e.stopPropagation()
    dragging.current = true
    startX.current = e.clientX
    const card = useOrbiterStore.getState().cards[parentCardId]
    startWidth.current = card?.dockedPanelWidth || 400

    document.querySelectorAll('iframe, webview').forEach((el) => {
      ;(el as HTMLElement).style.pointerEvents = 'none'
    })

    const handleMouseMove = (ev: MouseEvent) => {
      if (!dragging.current) return
      const dx = ev.clientX - startX.current
      const newWidth = startWidth.current + dx
      useOrbiterStore.getState().setDockedToolPanelWidth(parentCardId, newWidth)
    }

    const handleMouseUp = () => {
      dragging.current = false
      document.querySelectorAll('iframe, webview').forEach((el) => {
        ;(el as HTMLElement).style.pointerEvents = ''
      })
      document.removeEventListener('mousemove', handleMouseMove)
      document.removeEventListener('mouseup', handleMouseUp)
    }

    document.addEventListener('mousemove', handleMouseMove)
    document.addEventListener('mouseup', handleMouseUp)
  }, [parentCardId])

  return (
    <div
      className="nodrag w-1 flex-shrink-0 bg-border-subtle hover:bg-accent/50 transition cursor-col-resize"
      onMouseDown={handleMouseDown}
    />
  )
}

// ─── Status dot color mapping ───

function statusDotClass(status: string): string {
  switch (status) {
    case 'running': return 'bg-blue-400 animate-pulse'
    case 'completed': return 'bg-emerald-400'
    case 'error': return 'bg-red-400'
    default: return 'bg-gray-400'
  }
}

// ─── Single Tab Button ───

function ToolTab({ childId, parentCardId, isActive }: {
  childId: string
  parentCardId: string
  isActive: boolean
}) {
  const status = useOrbiterStore((s) => s.cards[childId]?.status || 'pending')
  const label = useOrbiterStore((s) => s.cards[childId]?.label || 'Tool')
  const selectDockedTool = useOrbiterStore((s) => s.selectDockedTool)
  const collapseDockedToolPanel = useOrbiterStore((s) => s.collapseDockedToolPanel)
  const isDead = terminalStatuses.has(status)

  return (
    <button
      onClick={() => {
        if (isActive) {
          collapseDockedToolPanel(parentCardId)
        } else {
          selectDockedTool(parentCardId, childId)
        }
      }}
      className={`flex flex-col items-center gap-1 py-2 px-1 w-full transition cursor-pointer ${
        isActive
          ? 'bg-accent/10 border-l-2 border-l-accent'
          : 'hover:bg-border-subtle/50'
      } ${isDead && !isActive ? 'opacity-40' : ''}`}
      title={label}
    >
      <span className={`w-2 h-2 rounded-full flex-shrink-0 ${statusDotClass(status)}`} />
      <span
        className="text-[9px] text-theme-muted truncate"
        style={{
          writingMode: 'vertical-rl',
          textOrientation: 'mixed',
          maxHeight: 80,
        }}
      >
        {label}
      </span>
    </button>
  )
}

// ─── Tool Tab Strip ───

function ToolTabStrip({ parentCardId, dockedChildIds, activeDockedChildId }: {
  parentCardId: string
  dockedChildIds: string[]
  activeDockedChildId: string | null
}) {
  const collapseDockedToolPanel = useOrbiterStore((s) => s.collapseDockedToolPanel)

  return (
    <div
      className="flex flex-col items-center py-1 bg-surface-elevated overflow-y-auto scrollbar-none select-none"
      style={{
        width: 32,
        borderLeft: '1px solid var(--border-subtle)',
      }}
    >
      {/* Collapse/expand arrow */}
      {activeDockedChildId && (
        <button
          onClick={() => collapseDockedToolPanel(parentCardId)}
          className="p-1 text-theme-muted hover:text-theme-secondary transition mb-1 flex-shrink-0"
          title="Collapse tool panel"
        >
          <svg viewBox="0 0 16 16" fill="none" className="w-3 h-3" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <path d="M6 4l4 4-4 4" />
          </svg>
        </button>
      )}

      {dockedChildIds.map((childId) => (
        <ToolTab
          key={childId}
          childId={childId}
          parentCardId={parentCardId}
          isActive={childId === activeDockedChildId}
        />
      ))}
    </div>
  )
}

// ─── Expanded Tool Content ───

function ExpandedToolContent({ child, parentCardId }: {
  child: CardState
  parentCardId: string
}) {
  const collapseDockedToolPanel = useOrbiterStore((s) => s.collapseDockedToolPanel)
  const undockTool = useOrbiterStore((s) => s.undockTool)
  const isDead = terminalStatuses.has(child.status)

  return (
    <div className="flex flex-col overflow-hidden flex-1 min-w-0">
      {/* Mini header */}
      <div className="flex items-center gap-2 px-2 py-1.5 border-b border-border-subtle flex-shrink-0">
        <span className={`w-2 h-2 rounded-full flex-shrink-0 ${statusDotClass(child.status)}`} />
        <span className="text-[11px] font-medium text-theme-primary truncate flex-1">
          {child.icon && <span className="mr-1">{child.icon}</span>}
          {child.label}
        </span>

        {child.costUsd > 0 && (
          <span className="text-[9px] text-theme-faint font-mono flex-shrink-0">
            ${child.costUsd.toFixed(3)}
          </span>
        )}

        <span className={`text-[9px] px-1 py-0.5 rounded flex-shrink-0 ${
          isDead
            ? child.status === 'error' ? 'bg-red-500/10 text-red-400' : 'bg-emerald-500/10 text-emerald-400'
            : 'bg-blue-500/10 text-blue-400'
        }`}>
          {child.status}
        </span>

        {/* Undock button */}
        <button
          onClick={() => undockTool(parentCardId, child.id)}
          className="rounded p-0.5 text-theme-muted hover:text-theme-secondary hover:bg-border-subtle transition flex-shrink-0"
          title="Detach as standalone card"
        >
          <svg viewBox="0 0 16 16" fill="none" className="w-3 h-3" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
            <path d="M8 2l2 2-2 2M4 10l-2-2 2-2" />
          </svg>
        </button>

        {/* Collapse button */}
        <button
          onClick={() => collapseDockedToolPanel(parentCardId)}
          className="rounded p-0.5 text-theme-muted hover:text-theme-secondary hover:bg-border-subtle transition flex-shrink-0"
          title="Collapse tool panel"
        >
          <svg viewBox="0 0 16 16" fill="none" className="w-3 h-3" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <path d="M6 4l4 4-4 4" />
          </svg>
        </button>
      </div>

      {/* Card body (message list) */}
      <div className="flex-1 min-h-0 overflow-hidden">
        <CardBody card={child} />
      </div>
    </div>
  )
}

// ─── Main DockedToolPanel ───

export function DockedToolPanel({ parentCardId }: { parentCardId: string }) {
  const dockedChildIds = useOrbiterStore((s) => s.cards[parentCardId]?.dockedChildIds || [])
  const activeDockedChildId = useOrbiterStore((s) => s.cards[parentCardId]?.activeDockedChildId || null)
  const panelWidth = useOrbiterStore((s) => s.cards[parentCardId]?.dockedPanelWidth || 400)
  const activeChild = useOrbiterStore((s) => activeDockedChildId ? s.cards[activeDockedChildId] : null)

  if (dockedChildIds.length === 0) return null

  return (
    <div className="flex flex-shrink-0" style={{ height: '100%' }}>
      {/* Separator + expanded content (only when a tab is active) */}
      {activeChild && (
        <>
          <VerticalSeparator parentCardId={parentCardId} />
          <div style={{ width: panelWidth }} className="flex flex-col min-h-0 overflow-hidden">
            <ExpandedToolContent child={activeChild} parentCardId={parentCardId} />
          </div>
        </>
      )}

      {/* Tab strip (always visible) */}
      <ToolTabStrip
        parentCardId={parentCardId}
        dockedChildIds={dockedChildIds}
        activeDockedChildId={activeDockedChildId}
      />
    </div>
  )
}
