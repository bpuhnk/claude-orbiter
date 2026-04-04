export interface PermissionRule {
  toolName: string
  pattern?: string // Bash: command prefix. Edit/Write: file path glob
  decision: 'allow' | 'deny'
  description: string
}

export class PermissionRuleStore {
  private rules: PermissionRule[] = []

  addRule(rule: PermissionRule): void {
    this.rules.push(rule)
  }

  /** Check if any rule matches this tool call */
  findMatch(toolName: string, input: Record<string, unknown>): PermissionRule | null {
    for (const rule of this.rules) {
      if (rule.toolName !== toolName) continue

      if (!rule.pattern) {
        // Rule matches all calls to this tool
        return rule
      }

      if (toolName === 'Bash') {
        const command = (input.command as string) || ''
        if (matchesBashPattern(command, rule.pattern)) return rule
      }

      if (toolName === 'Edit' || toolName === 'Write') {
        const filePath = (input.file_path as string) || ''
        if (matchesPathPattern(filePath, rule.pattern)) return rule
      }
    }

    return null
  }

  getRules(): PermissionRule[] {
    return [...this.rules]
  }

  clear(): void {
    this.rules = []
  }
}

/** Check if a command starts with the pattern (supports trailing wildcard) */
function matchesBashPattern(command: string, pattern: string): boolean {
  const trimmedCmd = command.trim()
  const trimmedPat = pattern.trim()

  if (trimmedPat.endsWith(' *')) {
    const prefix = trimmedPat.slice(0, -2)
    return trimmedCmd === prefix || trimmedCmd.startsWith(prefix + ' ')
  }

  return trimmedCmd === trimmedPat
}

/** Simple glob matching for file paths (supports ** and *) */
function matchesPathPattern(filePath: string, pattern: string): boolean {
  if (pattern.includes('**')) {
    const prefix = pattern.split('**')[0]
    return filePath.startsWith(prefix)
  }
  if (pattern.includes('*')) {
    const parts = pattern.split('*')
    let pos = 0
    for (const part of parts) {
      const idx = filePath.indexOf(part, pos)
      if (idx === -1) return false
      pos = idx + part.length
    }
    return true
  }
  return filePath === pattern
}
