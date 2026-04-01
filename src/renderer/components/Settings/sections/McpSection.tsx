import { useEffect, useState } from 'react'
import { useClaudeSettingsStore } from '../../../stores/claude-settings-store'
import { useOrbiterStore } from '../../../stores/orbiter-store'
import { SettingItem } from '../SettingControls'
import { McpManager } from '../../McpManager/McpManager'

function matches(text: string, search: string): boolean {
  return !search || text.toLowerCase().includes(search.toLowerCase())
}

export function McpSection({ search }: { search: string }) {
  const projects = useOrbiterStore((s) => s.projects)
  const load = useClaudeSettingsStore((s) => s.load)
  const projectPath = useClaudeSettingsStore((s) => s.projectPath)
  const merged = useClaudeSettingsStore((s) => s.merged)

  useEffect(() => {
    const firstProject = Object.values(projects)[0]
    if (firstProject && !projectPath) {
      load(firstProject.path)
    }
  }, [projects, projectPath, load])

  return (
    <div>
      {matches('mcp server model context protocol', search) && (
        <SettingItem
          category="MCP"
          label="Server Manager"
          description="MCP servers extend Claude with additional tools for GitHub, databases, APIs, and more. Servers are configured in Claude Code's settings files."
        >
          <McpManager onClose={() => {}} />
        </SettingItem>
      )}

      {matches('raw json mcp settings', search) && (
        <SettingItem
          category="MCP"
          label="Show Raw JSON"
          description="View the raw mcpServers section from Claude's settings files."
        >
          <RawJsonToggle data={merged.mcpServers || {}} />
        </SettingItem>
      )}
    </div>
  )
}

function RawJsonToggle({ data }: { data: unknown }) {
  const [show, setShow] = useState(false)

  return (
    <>
      <button
        onClick={() => setShow(!show)}
        className="text-[10px] text-accent hover:text-accent/80 transition"
      >
        {show ? 'Hide' : 'Show'} Raw JSON
      </button>
      {show && (
        <pre className="mt-2 rounded border border-border-subtle bg-surface-elevated p-3 text-[10px] text-theme-secondary font-mono overflow-x-auto max-h-[200px] overflow-y-auto">
          {JSON.stringify(data, null, 2)}
        </pre>
      )}
    </>
  )
}
