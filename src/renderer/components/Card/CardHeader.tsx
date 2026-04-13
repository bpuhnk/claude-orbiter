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

function getStatusLabel(card: CardState): { text: string; className: string } | null {
  if (card.status === 'completed') return { text: 'Done', className: 'bg-border text-theme-tertiary' }
  if (card.status === 'error') return { text: 'Error', className: 'bg-status-error/10 text-status-error' }
  if (card.status === 'stopped') return { text: 'Stopped', className: 'bg-border text-theme-muted' }
  if (card.status === 'spawning') return { text: 'Starting...', className: 'bg-accent/10 text-accent animate-pulse' }
  if (card.status === 'running') {
    if (card.currentToolUse) return { text: card.currentToolUse.name, className: 'bg-accent/10 text-accent' }
    if (card.streamingText) return { text: 'Writing...', className: 'bg-accent/10 text-accent' }
    return { text: 'Thinking...', className: 'bg-accent/10 text-accent animate-pulse' }
  }
  return null
}

interface CardHeaderProps {
  card: CardState
  collapsed?: boolean
  onToggleCollapse?: () => void
  onDismiss?: () => void
  onRename?: (label: string) => void
  onZoomToFit?: () => void
  onReset?: () => void
  alwaysDismissable?: boolean
}

export function CardHeader({ card, collapsed, onToggleCollapse, onDismiss, onRename, onZoomToFit, onReset, alwaysDismissable }: CardHeaderProps) {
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

  const statusLabel = getStatusLabel(card)
  const isDead = card.status === 'completed' || card.status === 'error' || card.status === 'stopped'

  return (
    <div
      data-tour="claude-header"
      className="border-b border-border px-[0.75em] py-[0.5em] cursor-grab active:cursor-grabbing"
    >
    <div className="flex items-center justify-between">
      <div className="flex items-center gap-[0.5em] min-w-0">
        <StatusIndicator status={card.status} />
        {card.icon && <span className="text-[0.75em] flex-shrink-0">{card.icon}</span>}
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
            className="nodrag bg-border border border-accent rounded px-[0.25em] py-0 text-[0.875em] font-medium text-theme-primary outline-none max-w-[12.5em]"
          />
        ) : (
          <span
            className="text-[0.875em] font-medium text-theme-primary truncate max-w-[12.5em]"
            onDoubleClick={onRename ? () => { setEditValue(card.label); setEditing(true) } : undefined}
            title={onRename ? 'Double-click to rename' : undefined}
          >
            {card.label}
          </span>
        )}
        {statusLabel && (
          <span className={`text-[0.5625em] px-[0.375em] py-[0.125em] rounded-full font-medium ${statusLabel.className}`}>
            {statusLabel.text}
          </span>
        )}
      </div>

      <div className="flex items-center gap-[0.5em] nodrag">
        {card.costUsd > 0 && (
          <span className="text-[0.625em] text-theme-muted">${card.costUsd.toFixed(4)}</span>
        )}
        <span className="text-[0.625em] text-theme-muted">{formatModelName(card.model)}</span>
        <FontScaleControl nodeId={card.id} />
        {onReset && card.messages.length > 0 && card.status !== 'running' && card.status !== 'spawning' && (
          <button
            onClick={onReset}
            className="rounded px-[0.375em] py-[0.125em] text-[0.625em] text-accent-muted hover:text-accent hover:bg-accent/10 transition"
            title="Clear conversation and start fresh"
          >
            New
          </button>
        )}
        {card.status === 'running' && (
          <button
            onClick={handleStop}
            className="rounded px-[0.375em] py-[0.125em] text-[0.625em] text-status-error hover:bg-status-error/10 transition"
          >
            Stop
          </button>
        )}
        {onZoomToFit && (
          <button
            onClick={onZoomToFit}
            className="rounded p-[0.25em] text-theme-muted hover:text-theme-tertiary hover:bg-border transition"
            title="Zoom to fit"
            aria-label="Zoom to fit"
          >
            <svg viewBox="0 0 16 16" fill="none" className="w-[0.875em] h-[0.875em]" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
              <circle cx="8" cy="8" r="6" />
              <circle cx="8" cy="8" r="2.5" />
              <path d="M8 2v1.5M8 12.5V14M2 8h1.5M12.5 8H14" />
            </svg>
          </button>
        )}
        {onToggleCollapse && (
          <button
            onClick={onToggleCollapse}
            className="rounded p-[0.25em] text-theme-muted hover:text-theme-tertiary hover:bg-border transition"
            title={collapsed ? 'Expand' : 'Collapse'}
            aria-label={collapsed ? 'Expand' : 'Collapse'}
          >
            <svg viewBox="0 0 16 16" fill="none" className="w-[0.875em] h-[0.875em]" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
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
            className="rounded px-[0.375em] py-[0.125em] text-[0.625em] text-theme-muted hover:text-theme-tertiary hover:bg-border transition"
            aria-label="Close"
          >
            ✕
          </button>
        )}
      </div>
    </div>
    {/* Tool pills for SDK agent cards */}
    {card.engineType === 'sdk' && card.allowedTools.length > 0 && (
      <div className="flex flex-wrap gap-[0.25em] mt-[0.25em]">
        {card.allowedTools.map((tool) => {
          const isWrite = tool === 'Edit' || tool === 'Write' || tool === 'Bash'
          return (
            <span
              key={tool}
              className={`text-[0.5em] px-[0.375em] py-[0.125em] rounded-full ${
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
      <div className="mt-[0.25em]">
        <span className="text-[0.5em] text-theme-faint">No tools</span>
      </div>
    )}
    <PipelineIndicator cardId={card.id} />
    <QueueIndicator cardId={card.id} />
    </div>
  )
}
