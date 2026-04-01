import { useState } from 'react'
import { useClaudeSettingsStore } from '../../stores/claude-settings-store'
import type { McpServerConfig, SettingsScope } from '../../../shared/claude-settings-types'

export function McpServerEditor({ serverName, existingConfig, onClose, onSaved }: {
  serverName?: string
  existingConfig?: McpServerConfig
  onClose: () => void
  onSaved: () => void
}) {
  const [name, setName] = useState(serverName || '')
  const [serverType, setServerType] = useState<'stdio' | 'http'>(existingConfig?.url ? 'http' : 'stdio')
  const [command, setCommand] = useState(existingConfig?.command || 'npx')
  const [argsText, setArgsText] = useState((existingConfig?.args || []).join(', '))
  const [envVars, setEnvVars] = useState<{ key: string; value: string; masked: boolean }[]>(
    Object.entries(existingConfig?.env || {}).map(([key, value]) => ({ key, value, masked: true }))
  )
  const [url, setUrl] = useState(existingConfig?.url || '')
  const [transport, setTransport] = useState<'http' | 'sse'>(existingConfig?.transport || 'sse')
  const [scope, setScope] = useState<SettingsScope>('user')
  const [error, setError] = useState('')

  const addMcpServer = useClaudeSettingsStore((s) => s.addMcpServer)
  const updateMcpServer = useClaudeSettingsStore((s) => s.updateMcpServer)

  const addEnvVar = () => setEnvVars([...envVars, { key: '', value: '', masked: true }])

  const removeEnvVar = (index: number) => setEnvVars(envVars.filter((_, i) => i !== index))

  const updateEnvVar = (index: number, field: 'key' | 'value', val: string) => {
    const next = [...envVars]
    next[index] = { ...next[index], [field]: val }
    setEnvVars(next)
  }

  const handleSave = async () => {
    if (!name.trim()) {
      setError('Server name is required')
      return
    }

    const config: McpServerConfig = {}

    if (serverType === 'stdio') {
      config.command = command
      config.args = argsText.split(',').map((a) => a.trim()).filter(Boolean)
    } else {
      config.url = url
      if (transport === 'sse') config.transport = 'sse'
    }

    // Environment variables — always save to local scope for security
    const envObj: Record<string, string> = {}
    for (const ev of envVars) {
      if (ev.key.trim() && ev.value.trim()) {
        envObj[ev.key.trim()] = ev.value.trim()
      }
    }
    if (Object.keys(envObj).length > 0) {
      config.env = envObj
    }

    if (serverName) {
      await updateMcpServer(scope, name, config)
    } else {
      await addMcpServer(scope, name, config)
    }
    onSaved()
  }

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <h3 className="text-sm font-semibold text-theme-primary">
          {serverName ? `Configure "${serverName}"` : 'Add MCP Server'}
        </h3>
        <button onClick={onClose} className="text-[10px] text-theme-muted hover:text-theme-tertiary transition">
          Back
        </button>
      </div>

      {error && (
        <div className="rounded border border-red-500/30 bg-red-500/10 px-3 py-2 text-xs text-red-400">{error}</div>
      )}

      {/* Name */}
      <div>
        <label className="text-[10px] text-theme-muted uppercase tracking-wider font-semibold block mb-1">Name</label>
        <input
          type="text"
          value={name}
          onChange={(e) => { setName(e.target.value); setError('') }}
          disabled={!!serverName}
          placeholder="e.g. github"
          className="w-full rounded border border-border bg-surface-elevated px-2.5 py-1.5 text-xs text-theme-primary font-mono outline-none focus:border-accent disabled:opacity-50"
        />
      </div>

      {/* Type */}
      <div>
        <label className="text-[10px] text-theme-muted uppercase tracking-wider font-semibold block mb-1">Type</label>
        <div className="flex gap-2">
          <button
            onClick={() => setServerType('stdio')}
            className={`px-3 py-1.5 rounded text-xs transition ${serverType === 'stdio' ? 'bg-accent-subtle text-accent border border-accent' : 'text-theme-muted border border-transparent hover:bg-border-subtle'}`}
          >
            Stdio (local)
          </button>
          <button
            onClick={() => setServerType('http')}
            className={`px-3 py-1.5 rounded text-xs transition ${serverType === 'http' ? 'bg-accent-subtle text-accent border border-accent' : 'text-theme-muted border border-transparent hover:bg-border-subtle'}`}
          >
            HTTP (remote)
          </button>
        </div>
      </div>

      {/* Stdio config */}
      {serverType === 'stdio' && (
        <>
          <div>
            <label className="text-[10px] text-theme-muted uppercase tracking-wider font-semibold block mb-1">Command</label>
            <input
              type="text"
              value={command}
              onChange={(e) => setCommand(e.target.value)}
              placeholder="npx"
              className="w-full rounded border border-border bg-surface-elevated px-2.5 py-1.5 text-xs text-theme-primary font-mono outline-none focus:border-accent"
            />
          </div>
          <div>
            <label className="text-[10px] text-theme-muted uppercase tracking-wider font-semibold block mb-1">
              Args <span className="text-theme-faint font-normal">(comma-separated)</span>
            </label>
            <input
              type="text"
              value={argsText}
              onChange={(e) => setArgsText(e.target.value)}
              placeholder="-y, @modelcontextprotocol/server-github"
              className="w-full rounded border border-border bg-surface-elevated px-2.5 py-1.5 text-xs text-theme-primary font-mono outline-none focus:border-accent"
            />
          </div>
        </>
      )}

      {/* HTTP config */}
      {serverType === 'http' && (
        <>
          <div>
            <label className="text-[10px] text-theme-muted uppercase tracking-wider font-semibold block mb-1">URL</label>
            <input
              type="text"
              value={url}
              onChange={(e) => setUrl(e.target.value)}
              placeholder="http://localhost:3000"
              className="w-full rounded border border-border bg-surface-elevated px-2.5 py-1.5 text-xs text-theme-primary font-mono outline-none focus:border-accent"
            />
          </div>
          <div>
            <label className="text-[10px] text-theme-muted uppercase tracking-wider font-semibold block mb-1">Transport</label>
            <div className="flex gap-2">
              {(['http', 'sse'] as const).map((t) => (
                <button
                  key={t}
                  onClick={() => setTransport(t)}
                  className={`px-3 py-1.5 rounded text-xs transition uppercase ${transport === t ? 'bg-accent-subtle text-accent border border-accent' : 'text-theme-muted border border-transparent hover:bg-border-subtle'}`}
                >
                  {t}
                </button>
              ))}
            </div>
          </div>
        </>
      )}

      {/* Environment Variables */}
      <div>
        <label className="text-[10px] text-theme-muted uppercase tracking-wider font-semibold block mb-1">
          Environment Variables
        </label>
        {envVars.map((ev, i) => (
          <div key={i} className="flex items-center gap-1.5 mb-1">
            <input
              type="text"
              value={ev.key}
              onChange={(e) => updateEnvVar(i, 'key', e.target.value)}
              placeholder="KEY"
              className="w-[130px] rounded border border-border bg-surface-elevated px-2 py-1 text-[10px] text-theme-primary font-mono outline-none focus:border-accent"
            />
            <input
              type={ev.masked ? 'password' : 'text'}
              value={ev.value}
              onChange={(e) => updateEnvVar(i, 'value', e.target.value)}
              placeholder="value"
              className="flex-1 rounded border border-border bg-surface-elevated px-2 py-1 text-[10px] text-theme-primary font-mono outline-none focus:border-accent"
            />
            <button
              onClick={() => {
                const next = [...envVars]
                next[i] = { ...next[i], masked: !next[i].masked }
                setEnvVars(next)
              }}
              className="text-theme-muted hover:text-theme-tertiary transition text-xs p-1"
              title={ev.masked ? 'Show' : 'Hide'}
            >
              {ev.masked ? '\uD83D\uDC41' : '\uD83D\uDC41\u200D\uD83D\uDDE8'}
            </button>
            <button
              onClick={() => removeEnvVar(i)}
              className="text-theme-faint hover:text-status-error transition text-xs p-1"
            >
              &#10005;
            </button>
          </div>
        ))}
        <button onClick={addEnvVar} className="text-[10px] text-accent hover:text-accent/80 transition mt-1">
          + Add Variable
        </button>

        {scope === 'project' && envVars.some((ev) => ev.value.trim()) && (
          <p className="text-[9px] text-amber-400 mt-1">
            Warning: Project scope may be committed to git. Consider Local scope for secrets.
          </p>
        )}
      </div>

      {/* Scope */}
      <div>
        <label className="text-[10px] text-theme-muted uppercase tracking-wider font-semibold block mb-1">Scope</label>
        <div className="flex gap-2">
          {(['user', 'project', 'local'] as SettingsScope[]).map((s) => (
            <button
              key={s}
              onClick={() => setScope(s)}
              className={`px-3 py-1.5 rounded text-xs transition capitalize ${scope === s ? 'bg-accent-subtle text-accent border border-accent' : 'text-theme-muted border border-transparent hover:bg-border-subtle'}`}
            >
              {s}
            </button>
          ))}
        </div>
      </div>

      {/* Actions */}
      <div className="flex justify-end gap-2 pt-2">
        <button onClick={onClose} className="px-3 py-1.5 rounded text-xs text-theme-muted hover:text-theme-tertiary transition">
          Cancel
        </button>
        <button onClick={handleSave} className="px-3 py-1.5 rounded bg-accent text-white text-xs font-medium hover:bg-accent/80 transition">
          {serverName ? 'Save' : 'Add Server'}
        </button>
      </div>
    </div>
  )
}
