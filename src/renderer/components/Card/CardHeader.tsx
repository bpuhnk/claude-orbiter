import { useState, useRef, useEffect } from 'react'
import type { CardState } from '../../../shared/types'
import { FontScaleControl } from './FontScaleControl'
import { StatusIndicator } from '../StatusIndicator'
import { PipelineIndicator } from './PipelineIndicator'
import { QueueIndicator } from './QueueIndicator'

const MODEL_DISPLAY_NAMES: Record<string, string> = {
  'claude-opus-4-6': 'Opus 4.6',
  'claude-sonnet-4-6': 'Sonnet 4.6',
  'claude-haiku-4-5-20251001': 'Haiku 4.5',
}

function formatModelName(model: string): string {
  return MODEL_DISPLAY_NAMES[model] || model.replace('claude-', '').replace(/-/g, ' ')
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
      className="border-b border-border px-3 py-2 cursor-grab active:cursor-grabbing"
    >
    <div className="flex items-center justify-between">
      <div className="flex items-center gap-2 min-w-0">
        <StatusIndicator status={card.status} />
        {card.icon && <span className="text-xs flex-shrink-0">{card.icon}</span>}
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
            className="nodrag bg-border border border-accent rounded px-1 py-0 text-sm font-medium text-theme-primary outline-none max-w-[200px]"
          />
        ) : (
          <span
            className="text-sm font-medium text-theme-primary truncate max-w-[200px]"
            onDoubleClick={onRename ? () => { setEditValue(card.label); setEditing(true) } : undefined}
            title={onRename ? 'Double-click to rename' : undefined}
          >
            {card.label}
          </span>
        )}
        {statusLabel && (
          <span className={`text-[9px] px-1.5 py-0.5 rounded-full font-medium ${
            card.status === 'completed'
              ? 'bg-border text-theme-tertiary'
              : card.status === 'error'
                ? 'bg-status-error/10 text-status-error'
                : 'bg-border text-theme-muted'
          }`}>
            {statusLabel}
          </span>
        )}
      </div>

      <div className="flex items-center gap-2 nodrag">
        {card.costUsd > 0 && (
          <span className="text-[10px] text-theme-muted">${card.costUsd.toFixed(4)}</span>
        )}
        <span className="text-[10px] text-theme-muted">{formatModelName(card.model)}</span>
        <FontScaleControl nodeId={card.id} />
        {card.status === 'running' && (
          <button
            onClick={handleStop}
            className="rounded px-1.5 py-0.5 text-[10px] text-status-error hover:bg-status-error/10 transition"
          >
            Stop
          </button>
        )}
        {onZoomToFit && (
          <button
            onClick={onZoomToFit}
            className="rounded p-1 text-theme-muted hover:text-theme-tertiary hover:bg-border transition"
            title="Zoom to fit"
            aria-label="Zoom to fit"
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
            className="rounded p-1 text-theme-muted hover:text-theme-tertiary hover:bg-border transition"
            title={collapsed ? 'Expand' : 'Collapse'}
            aria-label={collapsed ? 'Expand' : 'Collapse'}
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
            className="rounded px-1.5 py-0.5 text-[10px] text-theme-muted hover:text-theme-tertiary hover:bg-border transition"
            aria-label="Close"
          >
            ✕
          </button>
        )}
      </div>
    </div>
    {/* Tool pills for SDK agent cards */}
    {card.engineType === 'sdk' && card.allowedTools.length > 0 && (
      <div className="flex flex-wrap gap-1 mt-1">
        {card.allowedTools.map((tool) => {
          const isWrite = tool === 'Edit' || tool === 'Write' || tool === 'Bash'
          return (
            <span
              key={tool}
              className={`text-[8px] px-1.5 py-0.5 rounded-full ${
                isWrite
                  ? 'bg-accent-subtle text-accent'
                  : 'bg-border-subtle text-theme-muted'
              }`}
            >
              {tool === 'AskUserQuestion' ? 'Ask' : tool}
            </span>
          )
        })}
      </div>
    )}
    {card.engineType === 'sdk' && card.allowedTools.length === 0 && !card.templateId && (
      <div className="mt-1">
        <span className="text-[8px] text-theme-faint">No tools</span>
      </div>
    )}
    <PipelineIndicator cardId={card.id} />
    <QueueIndicator cardId={card.id} />
    </div>
  )
}
