import type { AgentTemplate } from '../../../shared/agent-template-types'
import { getEngineType } from '../../../shared/agent-template-types'

interface TemplateCardProps {
  template: AgentTemplate
  onClick: () => void
}

export function TemplateCard({ template, onClick }: TemplateCardProps) {
  const engineType = getEngineType(template)
  const toolSummary = engineType === 'cli'
    ? 'CLI built-in tools'
    : template.tools.length > 0
      ? template.tools.map((t) => (t === 'AskUserQuestion' ? 'Ask' : t)).join(' \u00b7 ')
      : 'No tools'

  return (
    <button
      onClick={onClick}
      className="w-full rounded-lg border border-border bg-surface-card p-3 text-left hover:border-accent hover:bg-surface-elevated transition group"
    >
      <div className="flex items-start gap-2">
        <span className="text-base flex-shrink-0">{template.icon}</span>
        <div className="min-w-0 flex-1">
          <div className="text-xs font-medium text-theme-primary group-hover:text-accent transition truncate">
            {template.name}
          </div>
          <div className="text-[10px] text-theme-muted mt-0.5 line-clamp-2">
            {template.description}
          </div>
          <div className="text-[9px] text-theme-faint mt-1 truncate">{toolSummary}</div>
          <div className="text-[9px] text-theme-faint mt-0.5">{engineType === 'cli' ? 'CLI' : 'SDK'}</div>
          {template.lastUsedAt && (
            <div className="text-[9px] text-theme-faint mt-0.5">
              Used {formatTimeAgo(template.lastUsedAt)}
            </div>
          )}
        </div>
      </div>
    </button>
  )
}

function formatTimeAgo(timestamp: number): string {
  const diff = Date.now() - timestamp
  const mins = Math.floor(diff / 60_000)
  if (mins < 1) return 'just now'
  if (mins < 60) return `${mins}m ago`
  const hours = Math.floor(mins / 60)
  if (hours < 24) return `${hours}h ago`
  const days = Math.floor(hours / 24)
  return `${days}d ago`
}
