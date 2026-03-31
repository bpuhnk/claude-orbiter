import { useState, useRef, useEffect } from 'react'
import type { CardState } from '../../../shared/types'

function getStatusColor(status: string): string {
  if (status === 'running') return 'bg-green-400'
  if (status === 'idle') return 'bg-blue-400'
  if (status === 'completed') return 'bg-gray-400'
  if (status === 'error') return 'bg-red-400'
  if (status === 'spawning') return 'bg-yellow-400'
  if (status === 'stopped') return 'bg-gray-500'
  return 'bg-gray-400'
}

function getStatusLabel(status: string): string | null {
  if (status === 'completed') return 'Done'
  if (status === 'error') return 'Error'
  if (status === 'stopped') return 'Stopped'
  return null
}

interface CardHeaderProps {
  card: CardState
  collapsed?: boolean
  onToggleCollapse?: () => void
  onDismiss?: () => void
  onRename?: (label: string) => void
  onZoomToFit?: () => void
  alwaysDismissable?: boolean
}

export function CardHeader({ card, collapsed, onToggleCollapse, onDismiss, onRename, onZoomToFit, alwaysDismissable }: CardHeaderProps) {
  const [editing, setEditing] = useState(false)
  const [editValue, setEditValue] = useState(card.label)
  const inputRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    if (editing) {
      inputRef.current?.focus()
      inputRef.current?.select()
    }
  }, [editing])

  const commitRename = () => {
    const trimmed = editValue.trim()
    setEditing(false)
    if (trimmed && trimmed !== card.label && onRename) {
      onRename(trimmed)
    }
  }

  const handleStop = () => {
    window.api.stopClaude(card.processId)
  }

  const statusLabel = getStatusLabel(card.status)
  const isDead = card.status === 'completed' || card.status === 'error' || card.status === 'stopped'

  return (
    <div
      data-tour="claude-header"
      className="flex items-center justify-between border-b border-white/10 px-3 py-2 cursor-grab active:cursor-grabbing"
    >
      <div className="flex items-center gap-2">
        <span className={`h-2.5 w-2.5 rounded-full ${getStatusColor(card.status)}`} />
        {editing ? (
          <input
            ref={inputRef}
            type="text"
            value={editValue}
            onChange={(e) => setEditValue(e.target.value)}
            onBlur={commitRename}
            onKeyDown={(e) => {
              if (e.key === 'Enter') { e.preventDefault(); commitRename() }
              if (e.key === 'Escape') { e.preventDefault(); setEditing(false) }
            }}
            className="nodrag bg-white/10 border border-accent/40 rounded px-1 py-0 text-sm font-medium text-white/90 outline-none max-w-[200px]"
          />
        ) : (
          <span
            className="text-sm font-medium text-white/90 truncate max-w-[200px]"
            onDoubleClick={onRename ? () => { setEditValue(card.label); setEditing(true) } : undefined}
            title={onRename ? 'Double-click to rename' : undefined}
          >
            {card.label}
          </span>
        )}
        {statusLabel && (
          <span className={`text-[9px] px-1.5 py-0.5 rounded-full font-medium ${
            card.status === 'completed'
              ? 'bg-white/10 text-white/50'
              : card.status === 'error'
                ? 'bg-red-400/10 text-red-400'
                : 'bg-white/10 text-white/40'
          }`}>
            {statusLabel}
          </span>
        )}
      </div>

      <div className="flex items-center gap-2 nodrag">
        {card.costUsd > 0 && (
          <span className="text-[10px] text-white/40">${card.costUsd.toFixed(4)}</span>
        )}
        <span className="text-[10px] text-white/30">{card.model}</span>
        {card.status === 'running' && (
          <button
            onClick={handleStop}
            className="rounded px-1.5 py-0.5 text-[10px] text-red-400 hover:bg-red-400/10 transition"
          >
            Stop
          </button>
        )}
        {onZoomToFit && (
          <button
            onClick={onZoomToFit}
            className="rounded p-0.5 text-white/30 hover:text-white/60 hover:bg-white/10 transition"
            title="Zoom to fit"
          >
            <svg viewBox="0 0 16 16" fill="none" className="w-3.5 h-3.5" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
              <circle cx="8" cy="8" r="6" />
              <circle cx="8" cy="8" r="2.5" />
              <path d="M8 2v1.5M8 12.5V14M2 8h1.5M12.5 8H14" />
            </svg>
          </button>
        )}
        {onToggleCollapse && (
          <button
            onClick={onToggleCollapse}
            className="rounded p-0.5 text-white/30 hover:text-white/60 hover:bg-white/10 transition"
            title={collapsed ? 'Expand' : 'Collapse'}
          >
            <svg viewBox="0 0 16 16" fill="none" className="w-3.5 h-3.5" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              {collapsed
                ? <path d="M6 4l4 4-4 4" />
                : <path d="M4 6l4 4 4-4" />
              }
            </svg>
          </button>
        )}
        {(isDead || alwaysDismissable) && onDismiss && (
          <button
            onClick={(e) => { e.stopPropagation(); onDismiss() }}
            className="rounded px-1.5 py-0.5 text-[10px] text-white/30 hover:text-white/60 hover:bg-white/10 transition"
          >
            ✕
          </button>
        )}
      </div>
    </div>
  )
}
