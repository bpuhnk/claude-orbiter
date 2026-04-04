export type RiskLevel = 'safe' | 'normal' | 'dangerous' | 'blocked'

export interface SecurityCheck {
  risk: RiskLevel
  reason?: string
}

const DANGEROUS_PATTERNS: Array<{ pattern: RegExp; reason: string }> = [
  { pattern: /\brm\s+(-[rf]+\s+|.*\/)/, reason: 'Recursive or forced deletion' },
  { pattern: /\bmkfs\b/, reason: 'Filesystem formatting' },
  { pattern: /\bdd\s+/, reason: 'Raw disk write' },
  { pattern: />\s*\/dev\//, reason: 'Write to device file' },
  { pattern: /\bchmod\s+777\b/, reason: 'Overly permissive file mode' },
  { pattern: /\bcurl\b.*\|\s*(ba)?sh/, reason: 'Pipe remote script to shell' },
  { pattern: /\bwget\b.*\|\s*(ba)?sh/, reason: 'Pipe remote script to shell' },
  { pattern: /\bsudo\b/, reason: 'Elevated privileges' },
  { pattern: /\b(passwd|useradd|userdel|groupadd)\b/, reason: 'User/group management' },
  { pattern: /\bsystemctl\s+(stop|disable|mask)\b/, reason: 'Service management' },
  { pattern: /\bgit\s+push\s+.*--force/, reason: 'Force push' },
  { pattern: /\bgit\s+reset\s+--hard/, reason: 'Hard reset (destructive)' },
  { pattern: /\bkill\s+-9\b/, reason: 'Force kill process' },
  { pattern: /\b(DROP|DELETE|TRUNCATE)\s/i, reason: 'Destructive SQL' },
  { pattern: />(>)?\s*~\/\./, reason: 'Overwrite dotfile' },
]

const BLOCKED_PATTERNS: Array<{ pattern: RegExp; reason: string }> = [
  { pattern: /:\(\)\s*\{\s*:\|:&\s*\}\s*;:/, reason: 'Fork bomb' },
  { pattern: /\brm\s+-rf\s+\/\s*$/, reason: 'Delete root filesystem' },
  { pattern: /\bmkfs\s+\/dev\/sd[a-z]\b/, reason: 'Format primary disk' },
]

const SAFE_PREFIXES: string[] = [
  'ls', 'cat', 'head', 'tail', 'wc', 'find', 'which', 'whoami',
  'echo', 'printf', 'date', 'pwd', 'env', 'printenv',
  'git status', 'git log', 'git diff', 'git branch', 'git show',
  'git remote -v', 'git rev-parse',
  'node --version', 'npm --version', 'npx --version',
  'python --version', 'python3 --version', 'pip --version',
  'cargo --version', 'rustc --version', 'go version',
  'docker ps', 'docker images',
]

export function classifyCommand(command: string): SecurityCheck {
  const trimmed = command.trim()

  for (const { pattern, reason } of BLOCKED_PATTERNS) {
    if (pattern.test(trimmed)) return { risk: 'blocked', reason }
  }

  for (const { pattern, reason } of DANGEROUS_PATTERNS) {
    if (pattern.test(trimmed)) return { risk: 'dangerous', reason }
  }

  for (const prefix of SAFE_PREFIXES) {
    if (trimmed === prefix || trimmed.startsWith(prefix + ' ')) return { risk: 'safe' }
  }

  return { risk: 'normal' }
}
