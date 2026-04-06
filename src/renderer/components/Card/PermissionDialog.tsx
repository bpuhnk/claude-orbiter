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
        className={`rounded border px-[0.75em] py-[0.5em] text-[0.75em] ${
          response === 'denied'
            ? 'border-status-error/30 bg-status-error/5 text-status-error'
            : 'border-accent-success/30 bg-accent-success/5 text-accent-success'
        }`}
      >
        {toolName}: {response}
        {filePath && <span className="text-theme-muted ml-[0.25em]">({filePath.split('/').pop()})</span>}
      </div>
    )
  }

  const isDangerous = risk === 'dangerous'

  return (
    <div
      className={`my-[0.5em] rounded-lg border p-[0.75em] ${
        isDangerous
          ? 'border-status-error/40 bg-status-error/5'
          : 'border-accent/30 bg-accent-subtle/30'
      }`}
    >
      {/* Title */}
      <div className="flex items-center gap-[0.5em] mb-[0.5em]">
        <ToolIcon toolName={toolName} isDangerous={isDangerous} />
        <span className="text-[0.75em] font-medium text-theme-primary">{title}</span>
      </div>

      {/* File path */}
      {filePath && (
        <div className="text-[0.6875em] text-theme-secondary mb-[0.5em]">
          File: <code className="text-accent">{filePath}</code>
        </div>
      )}

      {/* Risk badge */}
      {risk && risk !== 'safe' && (
        <div
          className={`inline-flex items-center gap-[0.25em] rounded px-[0.5em] py-[0.125em] text-[0.625em] mb-[0.5em] ${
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
      <pre className="rounded border border-border bg-surface-elevated px-[0.625em] py-[0.5em] text-[0.625em] text-theme-tertiary font-mono whitespace-pre-wrap break-all leading-tight mb-[0.75em] max-h-[9.375em] overflow-y-auto">
        {toolName === 'Bash' ? `$ ${details}` : details}
      </pre>

      {/* Actions */}
      <div className="flex items-center gap-[0.5em] flex-wrap">
        <button
          onClick={handleAllow}
          className="rounded bg-accent px-[0.75em] py-[0.375em] text-[0.75em] text-white hover:bg-accent/80 transition"
        >
          {isDangerous ? 'Allow Once' : 'Allow'}
        </button>

        {allowAlwaysAvailable && (
          <>
            <button
              onClick={() => (showScope ? handleAllowAlways() : setShowScope(true))}
              className="rounded border border-accent text-accent px-[0.75em] py-[0.375em] text-[0.75em] hover:bg-accent-subtle transition"
            >
              Allow Always
            </button>
          </>
        )}

        <button
          onClick={handleDeny}
          className="rounded border border-border text-theme-muted px-[0.75em] py-[0.375em] text-[0.75em] hover:border-status-error hover:text-status-error transition"
        >
          Deny
        </button>
      </div>

      {/* Scope editor for "Allow Always" */}
      {showScope && allowAlwaysAvailable && (
        <div className="mt-[0.5em] flex items-center gap-[0.5em]">
          <label className="text-[0.625em] text-theme-muted">Scope:</label>
          <input
            type="text"
            value={scope}
            onChange={(e) => setScope(e.target.value)}
            className="flex-1 rounded border border-border bg-surface-elevated px-[0.5em] py-[0.25em] text-[0.625em] text-theme-primary font-mono outline-none focus:border-accent"
            onKeyDown={(e) => e.key === 'Enter' && handleAllowAlways()}
          />
          <button
            onClick={handleAllowAlways}
            className="rounded bg-accent px-[0.5em] py-[0.25em] text-[0.625em] text-white hover:bg-accent/80 transition"
          >
            Confirm
          </button>
        </div>
      )}

      {/* Dangerous warning */}
      {isDangerous && (
        <p className="mt-[0.5em] text-[0.625em] text-status-error/70">
          "Allow Always" is not available for dangerous commands. Each execution requires approval.
        </p>
      )}
    </div>
  )
}

function ToolIcon({ toolName, isDangerous }: { toolName: string; isDangerous: boolean }) {
  const className = `w-[1em] h-[1em] flex-shrink-0 ${isDangerous ? 'text-status-error' : 'text-accent'}`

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
