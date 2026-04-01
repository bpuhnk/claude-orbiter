import { useState } from 'react'
import { useClaudeSettingsStore } from '../../stores/claude-settings-store'
import type { McpServerConfig, SettingsScope } from '../../../shared/claude-settings-types'
import { McpServerEditor } from './McpServerEditor'
import { McpCatalog } from './McpCatalog'

function ScopeBadge({ scope }: { scope: string }) {
  const colors: Record<string, string> = {
    user: 'bg-blue-500/20 text-blue-400 border-blue-500/30',
    project: 'bg-green-500/20 text-green-400 border-green-500/30',
    local: 'bg-amber-500/20 text-amber-400 border-amber-500/30',
  }
  return <span className={`text-[9px] px-1.5 py-0.5 rounded border ${colors[scope] || ''}`}>{scope}</span>
}

function StatusDot({ status }: { status: 'running' | 'error' | 'unknown' }) {
  const colors = {
    running: 'bg-green-400',
    error: 'bg-red-400',
    unknown: 'bg-gray-400',
  }
  return <span className={`w-2 h-2 rounded-full ${colors[status]} flex-shrink-0`} title={status} />
}

// ─── Find which scope a server is defined in ───

function findServerScope(
  user: Record<string, McpServerConfig> | undefined,
  project: Record<string, McpServerConfig> | undefined,
  local: Record<string, McpServerConfig> | undefined,
  name: string
): SettingsScope {
  if (local?.[name]) return 'local'
  if (project?.[name]) return 'project'
  return 'user'
}

export function McpManager({ onClose }: { onClose: () => void }) {
  const [editingServer, setEditingServer] = useState<string | null>(null)
  const [showAdd, setShowAdd] = useState(false)
  const [showCatalog, setShowCatalog] = useState(false)

  const merged = useClaudeSettingsStore((s) => s.merged)
  const user = useClaudeSettingsStore((s) => s.user)
  const project = useClaudeSettingsStore((s) => s.project)
  const local = useClaudeSettingsStore((s) => s.local)
  const mcpServerStatus = useClaudeSettingsStore((s) => s.mcpServerStatus)
  const removeMcpServer = useClaudeSettingsStore((s) => s.removeMcpServer)

  const servers = merged.mcpServers || {}
  const serverNames = Object.keys(servers)

  const handleRemove = async (name: string) => {
    const scope = findServerScope(user.mcpServers, project.mcpServers, local.mcpServers, name)
    await removeMcpServer(scope, name)
  }

  if (showAdd || editingServer) {
    return (
      <McpServerEditor
        serverName={editingServer || undefined}
        existingConfig={editingServer ? servers[editingServer] : undefined}
        onClose={() => { setShowAdd(false); setEditingServer(null) }}
        onSaved={() => { setShowAdd(false); setEditingServer(null) }}
      />
    )
  }

  if (showCatalog) {
    return <McpCatalog onClose={() => setShowCatalog(false)} onInstalled={() => setShowCatalog(false)} />
  }

  return (
    <div className="space-y-4">
      {/* Header actions */}
      <div className="flex items-center justify-between">
        <button
          onClick={() => setShowAdd(true)}
          className="text-[10px] text-accent hover:text-accent/80 transition"
        >
          + Add Server
        </button>
        <button
          onClick={() => setShowCatalog(true)}
          className="text-[10px] text-theme-muted hover:text-theme-tertiary transition"
        >
          Browse Catalog
        </button>
      </div>

      {/* Server list */}
      {serverNames.length > 0 ? (
        <div className="space-y-1">
          {serverNames.map((name) => {
            const config = servers[name]
            const scope = findServerScope(user.mcpServers, project.mcpServers, local.mcpServers, name)
            const status = mcpServerStatus[name] || 'unknown'
            const cmdLine = config.command
              ? `${config.command} ${(config.args || []).join(' ')}`
              : config.url || ''

            return (
              <div key={name} className="rounded-md border border-border-subtle p-3 hover:border-border transition group">
                <div className="flex items-center gap-2 mb-1">
                  <StatusDot status={status} />
                  <span className="text-xs font-semibold text-theme-primary">{name}</span>
                  {status === 'error' && (
                    <span className="text-[9px] text-red-400">(error)</span>
                  )}
                  <div className="flex-1" />
                  <ScopeBadge scope={scope} />
                </div>
                <div className="pl-4">
                  <p className="text-[10px] text-theme-muted font-mono truncate">{cmdLine}</p>
                </div>
                <div className="flex justify-end gap-2 mt-2 opacity-0 group-hover:opacity-100 transition">
                  <button
                    onClick={() => setEditingServer(name)}
                    className="text-[10px] text-accent hover:text-accent/80 transition"
                  >
                    Configure
                  </button>
                  <button
                    onClick={() => handleRemove(name)}
                    className="text-[10px] text-status-error hover:text-status-error/80 transition"
                  >
                    Remove
                  </button>
                </div>
              </div>
            )
          })}
        </div>
      ) : (
        <div className="py-8 text-center text-xs text-theme-muted">
          No MCP servers configured.
          <button onClick={() => setShowCatalog(true)} className="text-accent ml-1 hover:underline">
            Browse the catalog
          </button>
        </div>
      )}
    </div>
  )
}
