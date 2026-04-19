import type { CardState } from '../../../shared/types'
import { StatusIndicator } from '../StatusIndicator'

const MODEL_DISPLAY_NAMES: Record<string, string> = {
  'claude-opus-4-6': 'Opus 4.6',
  'claude-sonnet-4-6': 'Sonnet 4.6',
  'claude-haiku-4-5-20251001': 'Haiku 4.5',
}

const MODEL_CONTEXT_WINDOWS: Record<string, number> = {
  'claude-opus-4-6': 200_000,
  'claude-sonnet-4-6': 200_000,
  'claude-haiku-4-5-20251001': 200_000,
}

const DEFAULT_CONTEXT_WINDOW = 200_000

const STATUS_BORDER_COLORS: Record<string, string> = {
  running: 'border-l-status-running',
  idle: 'border-l-status-idle',
  spawning: 'border-l-status-spawning',
  completed: 'border-l-status-completed',
  error: 'border-l-status-error',
  stopped: 'border-l-status-stopped',
}

function formatModelName(model: string): string {
  return MODEL_DISPLAY_NAMES[model] || model.replace('claude-', '').replace(/-/g, ' ')
}

function formatTokenCount(n: number): string {
  if (n < 1000) return String(n)
  return `${Math.round(n / 1000)}k`
}

function truncatePath(filePath: string): string {
  const segments = filePath.split('/')
  if (segments.length <= 2) return filePath
  return `.../${segments.slice(-2).join('/')}`
}

function getDisplayStatus(card: CardState): string {
  switch (card.status) {
    case 'spawning': return 'Starting'
    case 'error': return 'Error'
    case 'completed': return 'Completed'
    case 'stopped': return 'Stopped'
    case 'idle': return 'Idle'
    case 'running':
      if (!card.currentToolUse && card.streamingText.length > 0) return 'Thinking'
      return 'Running'
    default: return 'Unknown'
  }
}

function getCurrentProcess(card: CardState, isBrainMode: boolean, orchStatus?: string): string {
  if (isBrainMode) {
    if (orchStatus === 'strategy-review') return 'Strategy ready \u2014 expand to review'
    return 'Orchestrating...'
  }

  if (card.currentToolUse) {
    const { name, input } = card.currentToolUse
    const filePath = (input.file_path as string) || (input.path as string) || ''
    const truncated = filePath ? truncatePath(filePath) : ''

    switch (name) {
      case 'Edit':
      case 'Write': return truncated ? `Editing ${truncated}` : 'Editing file'
      case 'Read': return truncated ? `Reading ${truncated}` : 'Reading file'
      case 'Bash': {
        const cmd = input.command as string
        return cmd ? `Running: ${cmd.slice(0, 30)}${cmd.length > 30 ? '...' : ''}` : 'Running command'
      }
      case 'Grep': return 'Searching code'
      case 'Glob': return 'Searching files'
      case 'Agent': return 'Delegating to agent'
      default: return `Using ${name}`
    }
  }

  switch (card.status) {
    case 'running': return 'Thinking...'
    case 'idle': return 'Waiting for input'
    case 'spawning': return 'Starting up...'
    case 'completed': return 'Done'
    case 'error': return 'Failed'
    case 'stopped': return 'Stopped'
    default: return ''
  }
}

interface CardTickerProps {
  card: CardState
  isBrainMode?: boolean
  orchStatus?: string
  onToggleCollapse: () => void
  onDismiss: () => void
  onZoomToFit: () => void
}

export function CardTicker({ card, isBrainMode, orchStatus, onToggleCollapse, onDismiss, onZoomToFit }: CardTickerProps) {
  const totalTokens = card.tokenUsage.input + card.tokenUsage.output + card.tokenUsage.cacheRead
  const lastInput = card.tokenUsage.lastInput
  const maxTokens = MODEL_CONTEXT_WINDOWS[card.model] || DEFAULT_CONTEXT_WINDOW
  const borderColor = STATUS_BORDER_COLORS[card.status] || 'border-l-border'

  const handleStop = () => {
    window.api.stopClaude(card.processId)
  }

  return (
    <div className={`grid border-l-[3px] ${borderColor} cursor-grab active:cursor-grabbing`}
      style={{
        gridTemplateColumns: 'auto 1fr auto',
        gridTemplateRows: 'auto auto auto',
      }}
    >
      {/* Icon — spans rows 1-2 */}
      <div className="row-span-2 flex items-center justify-center px-[0.625em] py-[0.375em] text-[1.5em]">
        {card.icon || '\u2728'}
      </div>

      {/* Status — row 1, col 2 */}
      <div className="flex items-center gap-[0.375em] px-[0.375em] pt-[0.375em] pb-[0.125em] min-w-0">
        <StatusIndicator status={card.status} size="sm" />
        <span className="text-[0.6875em] font-medium text-theme-secondary truncate">
          {getDisplayStatus(card)}
        </span>
      </div>

      {/* Controls — rows 1-3, col 3 */}
      <div className="row-span-3 flex flex-col items-center gap-[0.125em] px-[0.375em] py-[0.375em] nodrag border-l border-border-subtle self-stretch">
        {/* Close */}
        <button
          onClick={(e) => { e.stopPropagation(); onDismiss() }}
          className="rounded p-[0.125em] text-theme-muted hover:text-theme-tertiary hover:bg-border transition"
          title="Close"
          aria-label="Close"
        >
          <svg viewBox="0 0 16 16" fill="none" className="w-[0.75em] h-[0.75em]" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
            <path d="M4 4l8 8M12 4l-8 8" />
          </svg>
        </button>
        {/* Stop */}
        {card.status === 'running' && (
          <button
            onClick={handleStop}
            className="rounded p-[0.125em] text-status-error hover:bg-status-error/10 transition"
            title="Stop"
            aria-label="Stop"
          >
            <svg viewBox="0 0 16 16" fill="currentColor" className="w-[0.75em] h-[0.75em]">
              <rect x="3" y="3" width="10" height="10" rx="1" />
            </svg>
          </button>
        )}
        {/* Zoom to fit */}
        <button
          onClick={onZoomToFit}
          className="rounded p-[0.125em] text-theme-muted hover:text-theme-tertiary hover:bg-border transition"
          title="Zoom to fit"
          aria-label="Zoom to fit"
        >
          <svg viewBox="0 0 16 16" fill="none" className="w-[0.75em] h-[0.75em]" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
            <circle cx="8" cy="8" r="6" />
            <circle cx="8" cy="8" r="2.5" />
            <path d="M8 2v1.5M8 12.5V14M2 8h1.5M12.5 8H14" />
          </svg>
        </button>
        {/* Spacer */}
        <div className="flex-1" />
        {/* Expand */}
        <button
          onClick={onToggleCollapse}
          className="rounded p-[0.125em] text-theme-muted hover:text-theme-tertiary hover:bg-border transition"
          title="Expand"
          aria-label="Expand"
        >
          <svg viewBox="0 0 16 16" fill="none" className="w-[0.75em] h-[0.75em]" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <path d="M4 6l4 4 4-4" />
          </svg>
        </button>
      </div>

      {/* Current process — row 2, col 2 */}
      <div className="flex items-center px-[0.375em] py-[0.125em] min-w-0">
        <span className="text-[0.625em] text-theme-muted truncate">
          {getCurrentProcess(card, !!isBrainMode, orchStatus)}
        </span>
      </div>

      {/* Model — row 3, col 1 */}
      <div className="flex items-center justify-center px-[0.625em] pb-[0.375em]">
        <span className="text-[0.5625em] text-theme-faint font-medium">
          {formatModelName(card.model)}
        </span>
      </div>

      {/* Stats — row 3, col 2 */}
      <div className="flex items-center gap-[0.375em] px-[0.375em] pb-[0.375em] min-w-0">
        <span className="text-[0.5625em] text-theme-faint">
          ${card.costUsd.toFixed(2)} {'\u00b7'} {formatTokenCount(totalTokens)} tok {'\u00b7'} {formatTokenCount(lastInput)}/{formatTokenCount(maxTokens)}
        </span>
      </div>
    </div>
  )
}
