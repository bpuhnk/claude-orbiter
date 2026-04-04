import { useState } from 'react'

interface PermissionDialogProps {
  title: string
  toolName: string
  risk?: string
  riskReason?: string
  filePath?: string
  details: string
  allowAlwaysAvailable: boolean
  suggestedScope?: string
  engineId: string
  toolUseId: string
  onRespond: (decision: 'allow' | 'deny', scope?: string) => void
}

export function PermissionDialog({
  title,
  toolName,
  risk,
  riskReason,
  filePath,
  details,
  allowAlwaysAvailable,
  suggestedScope,
  engineId,
  toolUseId,
  onRespond,
}: PermissionDialogProps) {
  const [responded, setResponded] = useState(false)
  const [response, setResponse] = useState<string | null>(null)
  const [showScope, setShowScope] = useState(false)
  const [scope, setScope] = useState(suggestedScope || '')

  const handleAllow = () => {
    setResponded(true)
    setResponse('allowed')
    onRespond('allow')
    window.api.sdkPermissionResponse(engineId, toolUseId, 'allow')
  }

  const handleAllowAlways = () => {
    setResponded(true)
    setResponse('always allowed')
    onRespond('allow', scope)
    window.api.sdkPermissionResponse(engineId, toolUseId, 'allow-always', scope)
  }

  const handleDeny = () => {
    setResponded(true)
    setResponse('denied')
    onRespond('deny')
    window.api.sdkPermissionResponse(engineId, toolUseId, 'deny')
  }

  // Collapsed state after response
  if (responded) {
    return (
      <div
        className={`rounded border px-3 py-2 text-xs ${
          response === 'denied'
            ? 'border-status-error/30 bg-status-error/5 text-status-error'
            : 'border-accent-success/30 bg-accent-success/5 text-accent-success'
        }`}
      >
        {toolName}: {response}
        {filePath && <span className="text-theme-muted ml-1">({filePath.split('/').pop()})</span>}
      </div>
    )
  }

  const isDangerous = risk === 'dangerous'

  return (
    <div
      className={`my-2 rounded-lg border p-3 ${
        isDangerous
          ? 'border-status-error/40 bg-status-error/5'
          : 'border-accent/30 bg-accent-subtle/30'
      }`}
    >
      {/* Title */}
      <div className="flex items-center gap-2 mb-2">
        <ToolIcon toolName={toolName} isDangerous={isDangerous} />
        <span className="text-xs font-medium text-theme-primary">{title}</span>
      </div>

      {/* File path */}
      {filePath && (
        <div className="text-[11px] text-theme-secondary mb-2">
          File: <code className="text-accent">{filePath}</code>
        </div>
      )}

      {/* Risk badge */}
      {risk && risk !== 'safe' && (
        <div
          className={`inline-flex items-center gap-1 rounded px-2 py-0.5 text-[10px] mb-2 ${
            isDangerous
              ? 'bg-status-error/10 text-status-error'
              : 'bg-status-warning/10 text-status-warning'
          }`}
        >
          {isDangerous ? '!!!' : '!'} {risk}
          {riskReason && ` — ${riskReason}`}
        </div>
      )}

      {/* Details (diff, command, or file preview) */}
      <pre className="rounded border border-border bg-surface-elevated px-2.5 py-2 text-[10px] text-theme-tertiary font-mono whitespace-pre-wrap break-all leading-tight mb-3 max-h-[150px] overflow-y-auto">
        {toolName === 'Bash' ? `$ ${details}` : details}
      </pre>

      {/* Actions */}
      <div className="flex items-center gap-2 flex-wrap">
        <button
          onClick={handleAllow}
          className="rounded bg-accent px-3 py-1.5 text-xs text-white hover:bg-accent/80 transition"
        >
          {isDangerous ? 'Allow Once' : 'Allow'}
        </button>

        {allowAlwaysAvailable && (
          <>
            <button
              onClick={() => (showScope ? handleAllowAlways() : setShowScope(true))}
              className="rounded border border-accent text-accent px-3 py-1.5 text-xs hover:bg-accent-subtle transition"
            >
              Allow Always
            </button>
          </>
        )}

        <button
          onClick={handleDeny}
          className="rounded border border-border text-theme-muted px-3 py-1.5 text-xs hover:border-status-error hover:text-status-error transition"
        >
          Deny
        </button>
      </div>

      {/* Scope editor for "Allow Always" */}
      {showScope && allowAlwaysAvailable && (
        <div className="mt-2 flex items-center gap-2">
          <label className="text-[10px] text-theme-muted">Scope:</label>
          <input
            type="text"
            value={scope}
            onChange={(e) => setScope(e.target.value)}
            className="flex-1 rounded border border-border bg-surface-elevated px-2 py-1 text-[10px] text-theme-primary font-mono outline-none focus:border-accent"
            onKeyDown={(e) => e.key === 'Enter' && handleAllowAlways()}
          />
          <button
            onClick={handleAllowAlways}
            className="rounded bg-accent px-2 py-1 text-[10px] text-white hover:bg-accent/80 transition"
          >
            Confirm
          </button>
        </div>
      )}

      {/* Dangerous warning */}
      {isDangerous && (
        <p className="mt-2 text-[10px] text-status-error/70">
          "Allow Always" is not available for dangerous commands. Each execution requires approval.
        </p>
      )}
    </div>
  )
}

function ToolIcon({ toolName, isDangerous }: { toolName: string; isDangerous: boolean }) {
  const className = `w-4 h-4 flex-shrink-0 ${isDangerous ? 'text-status-error' : 'text-accent'}`

  if (toolName === 'Bash') {
    return (
      <svg viewBox="0 0 16 16" fill="none" className={className} stroke="currentColor" strokeWidth="1.5" strokeLinecap="round">
        <path d="M4 5l3 3-3 3M8 12h4" />
      </svg>
    )
  }

  if (toolName === 'Edit') {
    return (
      <svg viewBox="0 0 16 16" fill="none" className={className} stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
        <path d="M11 2l3 3L6 13H3v-3z" />
      </svg>
    )
  }

  // Write / default
  return (
    <svg viewBox="0 0 16 16" fill="none" className={className} stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
      <rect x="3" y="1.5" width="10" height="13" rx="1" />
      <path d="M6 5h4M6 8h4M6 11h2" />
    </svg>
  )
}
