const TOOL_GROUPS = [
  {
    name: 'File System',
    tools: [
      { name: 'Read', label: 'Read', description: 'Read file contents' },
      { name: 'Glob', label: 'Glob', description: 'Find files by pattern' },
      { name: 'Grep', label: 'Grep', description: 'Search file contents' },
      { name: 'Edit', label: 'Edit', description: 'Edit existing files' },
      { name: 'Write', label: 'Write', description: 'Create/overwrite files' },
    ],
  },
  {
    name: 'Execution',
    tools: [{ name: 'Bash', label: 'Bash', description: 'Run shell commands' }],
  },
  {
    name: 'Network',
    tools: [
      { name: 'WebFetch', label: 'WebFetch', description: 'Fetch web pages' },
      { name: 'WebSearch', label: 'WebSearch', description: 'Search the web' },
    ],
  },
  {
    name: 'Interaction',
    tools: [{ name: 'AskUserQuestion', label: 'Ask User', description: 'Ask clarifying questions' }],
  },
]

const QUICK_PRESETS: Record<string, string[]> = {
  'Read-only': ['Read', 'Glob', 'Grep'],
  'Full write': ['Read', 'Edit', 'Write', 'Bash', 'Glob', 'Grep'],
  'All tools': ['Read', 'Edit', 'Write', 'Bash', 'Glob', 'Grep', 'WebFetch', 'WebSearch', 'AskUserQuestion'],
}

interface ToolSelectorProps {
  selected: string[]
  onChange: (tools: string[]) => void
}

export function ToolSelector({ selected, onChange }: ToolSelectorProps) {
  const toggle = (name: string) => {
    onChange(
      selected.includes(name) ? selected.filter((t) => t !== name) : [...selected, name]
    )
  }

  return (
    <div className="space-y-3">
      {TOOL_GROUPS.map((group) => (
        <div key={group.name}>
          <div className="text-[10px] text-theme-muted font-medium uppercase tracking-wider mb-1">
            {group.name}
          </div>
          <div className="flex flex-wrap gap-1.5">
            {group.tools.map((tool) => {
              const isSelected = selected.includes(tool.name)
              return (
                <label
                  key={tool.name}
                  className={`flex items-center gap-1.5 rounded px-2 py-1 cursor-pointer transition text-xs ${
                    isSelected
                      ? 'bg-accent-subtle text-theme-primary border border-accent/30'
                      : 'bg-surface-elevated text-theme-secondary border border-border hover:border-accent/20'
                  }`}
                  title={tool.description}
                >
                  <input
                    type="checkbox"
                    checked={isSelected}
                    onChange={() => toggle(tool.name)}
                    className="accent-accent w-3 h-3"
                  />
                  {tool.label}
                </label>
              )
            })}
          </div>
        </div>
      ))}

      <div className="flex gap-2 pt-1">
        <span className="text-[10px] text-theme-muted">Presets:</span>
        {Object.entries(QUICK_PRESETS).map(([label, tools]) => (
          <button
            key={label}
            onClick={() => onChange(tools)}
            className="text-[10px] text-accent hover:text-accent/80 transition"
          >
            {label}
          </button>
        ))}
        <button
          onClick={() => onChange([])}
          className="text-[10px] text-theme-muted hover:text-theme-secondary transition"
        >
          None
        </button>
      </div>
    </div>
  )
}
