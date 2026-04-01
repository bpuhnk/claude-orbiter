import { useState } from 'react'
import { useClaudeSettingsStore } from '../../stores/claude-settings-store'
import type { McpServerTemplate, SettingsScope } from '../../../shared/claude-settings-types'
import catalogData from '../../../../resources/mcp-catalog.json'

const CATALOG: McpServerTemplate[] = catalogData as McpServerTemplate[]

export function McpCatalog({ onClose, onInstalled }: {
  onClose: () => void
  onInstalled: () => void
}) {
  const [installing, setInstalling] = useState<string | null>(null)
  const [envInputs, setEnvInputs] = useState<Record<string, string>>({})
  const [scope, setScope] = useState<SettingsScope>('user')

  const merged = useClaudeSettingsStore((s) => s.merged)
  const addMcpServer = useClaudeSettingsStore((s) => s.addMcpServer)

  const alreadyInstalled = new Set(Object.keys(merged.mcpServers || {}))

  const handleInstall = async (template: McpServerTemplate) => {
    const env: Record<string, string> = {}
    for (const rv of template.requiredEnvVars) {
      const val = envInputs[`${template.name}.${rv.name}`]
      if (!val?.trim()) return // don't install without required vars
      env[rv.name] = val.trim()
    }

    // Store env vars in local scope for security, server config in chosen scope
    const envScope: SettingsScope = Object.keys(env).length > 0 ? 'local' : scope

    await addMcpServer(envScope, template.name, {
      command: template.command,
      args: template.args,
      ...(Object.keys(env).length > 0 ? { env } : {}),
    })

    setInstalling(null)
    onInstalled()
  }

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <h3 className="text-sm font-semibold text-theme-primary">MCP Server Catalog</h3>
        <button onClick={onClose} className="text-[10px] text-theme-muted hover:text-theme-tertiary transition">
          Back
        </button>
      </div>

      <div className="space-y-2">
        {CATALOG.map((template) => {
          const installed = alreadyInstalled.has(template.name)
          const isExpanded = installing === template.name

          return (
            <div key={template.name} className="rounded-md border border-border-subtle p-3">
              <div className="flex items-center gap-2">
                <span className="text-xs">&#128230;</span>
                <span className="text-xs font-semibold text-theme-primary">{template.name}</span>
                <span className="text-[10px] text-theme-muted flex-1">{template.description}</span>
                {installed ? (
                  <span className="text-[9px] text-green-400 border border-green-500/30 rounded px-1.5 py-0.5">Installed</span>
                ) : (
                  <button
                    onClick={() => setInstalling(isExpanded ? null : template.name)}
                    className="text-[10px] text-accent hover:text-accent/80 transition"
                  >
                    {isExpanded ? 'Cancel' : '+ Install'}
                  </button>
                )}
              </div>

              {isExpanded && (
                <div className="mt-3 pt-3 border-t border-border-subtle space-y-2">
                  <p className="text-[10px] text-theme-muted font-mono">
                    {template.command} {template.args.join(' ')}
                  </p>

                  {template.requiredEnvVars.length > 0 && (
                    <>
                      <p className="text-[10px] text-theme-muted font-semibold">Required environment variables:</p>
                      {template.requiredEnvVars.map((rv) => (
                        <div key={rv.name} className="flex items-center gap-2">
                          <span className="text-[10px] text-theme-secondary font-mono w-[140px]">{rv.name}</span>
                          <input
                            type="password"
                            value={envInputs[`${template.name}.${rv.name}`] || ''}
                            onChange={(e) => setEnvInputs({ ...envInputs, [`${template.name}.${rv.name}`]: e.target.value })}
                            placeholder={rv.placeholder}
                            className="flex-1 rounded border border-border bg-surface-elevated px-2 py-1 text-[10px] text-theme-primary font-mono outline-none focus:border-accent"
                          />
                        </div>
                      ))}
                    </>
                  )}

                  <div className="flex justify-between items-center pt-2">
                    <span className="text-[9px] text-theme-faint">v{template.version}</span>
                    <button
                      onClick={() => handleInstall(template)}
                      disabled={template.requiredEnvVars.some((rv) => !envInputs[`${template.name}.${rv.name}`]?.trim())}
                      className="px-3 py-1 rounded bg-accent text-white text-[10px] font-medium hover:bg-accent/80 transition disabled:opacity-30"
                    >
                      Install
                    </button>
                  </div>
                </div>
              )}
            </div>
          )
        })}
      </div>
    </div>
  )
}
