# SDK Engine Phase 3 — Write Tools + Permission System

## Goal

Add file mutation and shell execution tools (Edit, Write, Bash) to the SDK engine, along with a permission system that asks the user before executing dangerous operations. After Phase 3, the Implementer, Debugger, Test Writer, and Full Agent templates are fully functional.

---

## What This Phase Delivers

- **EditTool** — find-and-replace editing of existing files
- **WriteTool** — create new files or overwrite existing ones
- **BashTool** — execute shell commands with security checks
- **Permission system** — allow/deny/ask per tool based on agent profile and rules
- **Permission dialog UI** — visual diffs, command preview, approve/deny buttons in the card
- **Streaming tool executor** — run tools while the model is still streaming (performance optimization)

## What This Phase Does NOT Deliver

- MCP tools — Phase 6
- Hooks execution — Phase 6
- AgentTool (sub-agents) — Phase 6
- Context compaction — Phase 6
- Agent templates UI — Phase 4

## Prerequisites

- Phase 1 complete (engine, auth, IPC bridge)
- Phase 2 complete (tool registry, executor, agentic loop, read-only tools)

---

## Architecture

```
┌─────────────────────────────────────────────────────────────┐
│ SdkEngine Agentic Loop (from Phase 2)                      │
│                                                             │
│  API call → stream → detect tool_use → execute → loop       │
│                                          │                  │
│                                          ▼                  │
│                                  ┌──────────────┐           │
│                                  │ Tool Executor │           │
│                                  └──────┬───────┘           │
│                                         │                   │
│              ┌──────────────────────────┼──────────────┐    │
│              │                          │              │    │
│              ▼                          ▼              ▼    │
│    ┌────────────────┐        ┌──────────────┐  ┌─────────┐ │
│    │ Read-only tools │        │ Write tools  │  │ Bash    │ │
│    │ (Phase 2)       │        │ Edit, Write  │  │ Tool    │ │
│    │ concurrent      │        │ serial       │  │ serial  │ │
│    └────────────────┘        └──────┬───────┘  └────┬────┘ │
│                                     │               │      │
│                              ┌──────▼───────────────▼────┐ │
│                              │   Permission System       │ │
│                              │                           │ │
│                              │ 1. Check agent profile    │ │
│                              │ 2. Check permission rules │ │
│                              │ 3. If 'ask': show dialog  │ │  ──── IPC ────▶ Renderer
│                              │ 4. Wait for user decision │ │  ◀──────────────
│                              │ 5. Allow or deny          │ │
│                              └───────────────────────────┘ │
└─────────────────────────────────────────────────────────────┘
```

---

## 1. Edit Tool

**Behavioral reference:** Claude Code's `FileEditTool.ts` — exact string replacement in files.

### Input Schema

```typescript
{
  file_path: string       // absolute path to the file
  old_string: string      // text to find (must be unique in file)
  new_string: string      // replacement text
  replace_all?: boolean   // replace all occurrences (default: false)
}
```

### Execution Logic

1. Read the file
2. Verify `old_string` exists in the file
3. If `replace_all` is false, verify `old_string` is unique (appears exactly once)
4. Replace `old_string` with `new_string`
5. Write the file atomically (temp file → rename)
6. Return a diff showing what changed

### Implementation

```typescript
// src/main/engines/tools/implementations/edit-tool.ts

export const EditTool: ToolDefinition = {
  name: 'Edit',
  description: 'Replace exact text in a file. The old_string must match exactly and be unique unless replace_all is set.',
  inputSchema: {
    type: 'object',
    properties: {
      file_path: { type: 'string', description: 'Absolute path to the file' },
      old_string: { type: 'string', description: 'The exact text to replace' },
      new_string: { type: 'string', description: 'The replacement text' },
      replace_all: { type: 'boolean', description: 'Replace all occurrences (default: false)' },
    },
    required: ['file_path', 'old_string', 'new_string'],
  },
  isConcurrencySafe: false,
  isReadOnly: false,
  maxResultChars: 10_000,
  requiresPermission: true,

  async execute(input, context) {
    const filePath = input.file_path as string
    const oldString = input.old_string as string
    const newString = input.new_string as string
    const replaceAll = (input.replace_all as boolean) || false

    // Read file
    let content: string
    try {
      content = await readFile(filePath, 'utf-8')
    } catch (err: any) {
      if (err.code === 'ENOENT') return { content: `File not found: ${filePath}`, isError: true }
      return { content: `Error reading file: ${err.message}`, isError: true }
    }

    // Verify old_string exists
    if (!content.includes(oldString)) {
      return { content: `old_string not found in ${filePath}. Make sure it matches exactly (including whitespace).`, isError: true }
    }

    // Verify uniqueness (unless replace_all)
    if (!replaceAll) {
      const count = content.split(oldString).length - 1
      if (count > 1) {
        return {
          content: `old_string appears ${count} times in ${filePath}. Use replace_all: true to replace all, or provide more surrounding context to make it unique.`,
          isError: true,
        }
      }
    }

    // Replace
    const newContent = replaceAll
      ? content.replaceAll(oldString, newString)
      : content.replace(oldString, newString)

    // Atomic write
    const tmpPath = filePath + '.orbiter-tmp'
    await writeFile(tmpPath, newContent, 'utf-8')
    await rename(tmpPath, filePath)

    // Generate a simple diff summary
    const oldLines = oldString.split('\n').length
    const newLines = newString.split('\n').length
    return {
      content: `Edited ${filePath}: replaced ${oldLines} line(s) with ${newLines} line(s).`,
    }
  },
}
```

### Permission Request Content

When the permission dialog shows for Edit, it displays:

```
┌──────────────────────────────────────────────────┐
│ Claude wants to edit a file                      │
│                                                  │
│ File: src/renderer/App.tsx                       │
│                                                  │
│ - const theme = 'dark'                           │
│ + const theme = 'light'                          │
│                                                  │
│      [Allow]  [Allow Always]  [Deny]             │
└──────────────────────────────────────────────────┘
```

The diff is generated from `old_string` vs `new_string`, not the full file diff.

---

## 2. Write Tool

**Behavioral reference:** Claude Code's `FileWriteTool.ts` — create or overwrite files atomically.

### Input Schema

```typescript
{
  file_path: string       // absolute path
  content: string         // full file content
}
```

### Execution Logic

1. Check if file already exists
2. If exists: require permission (overwrite confirmation)
3. Create parent directories if needed (`mkdir -p`)
4. Write atomically (temp file → rename)
5. Return file size and status

### Implementation

```typescript
// src/main/engines/tools/implementations/write-tool.ts

export const WriteTool: ToolDefinition = {
  name: 'Write',
  description: 'Create a new file or overwrite an existing file with the provided content.',
  inputSchema: {
    type: 'object',
    properties: {
      file_path: { type: 'string', description: 'Absolute path to write to' },
      content: { type: 'string', description: 'The full file content' },
    },
    required: ['file_path', 'content'],
  },
  isConcurrencySafe: false,
  isReadOnly: false,
  maxResultChars: 1_000,
  requiresPermission: true,

  async execute(input, context) {
    const filePath = input.file_path as string
    const content = input.content as string

    // Create parent directories
    const dir = path.dirname(filePath)
    await mkdir(dir, { recursive: true })

    // Atomic write
    const tmpPath = filePath + '.orbiter-tmp'
    await writeFile(tmpPath, content, 'utf-8')
    await rename(tmpPath, filePath)

    const lines = content.split('\n').length
    const bytes = Buffer.byteLength(content, 'utf-8')
    return { content: `Wrote ${filePath} (${lines} lines, ${bytes} bytes)` }
  },
}
```

### Permission Request Content

```
┌──────────────────────────────────────────────────┐
│ Claude wants to create a file                    │
│                                                  │
│ File: src/utils/helpers.ts (new file)            │
│ Size: 42 lines, 1,230 bytes                     │
│                                                  │
│ Preview:                                         │
│ ┌──────────────────────────────────────────────┐ │
│ │ import { readFile } from 'fs/promises'       │ │
│ │                                              │ │
│ │ export function parseConfig(path: string) {  │ │
│ │   ...                                        │ │
│ │ }                                            │ │
│ └──────────────────────────────────────────────┘ │
│                                                  │
│      [Allow]  [Allow Always]  [Deny]             │
└──────────────────────────────────────────────────┘
```

For overwrites, show the existing file size and a note: "This will overwrite the existing file (38 lines)."

---

## 3. Bash Tool

**Behavioral reference:** Claude Code's `BashTool.tsx` + `bashPermissions.ts` + `bashSecurity.ts` — shell execution with security classification.

### Input Schema

```typescript
{
  command: string          // shell command to execute
  timeout?: number         // timeout in milliseconds (default: 120000)
}
```

### Execution Logic

1. Run security checks on the command
2. If dangerous: require explicit permission (never auto-allow)
3. Spawn child process (`child_process.spawn`)
4. Stream stdout/stderr as progress events
5. Enforce timeout
6. Return combined output with exit code

### Security Classification

Commands are classified into risk levels. This is our own implementation, informed by the patterns documented in the Claude Code source's `bashSecurity.ts`:

```typescript
// src/main/engines/tools/implementations/bash-security.ts

type RiskLevel = 'safe' | 'normal' | 'dangerous' | 'blocked'

interface SecurityCheck {
  risk: RiskLevel
  reason?: string
}

/** Dangerous command patterns — always require explicit approval */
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

/** Blocked commands — never execute, even with approval */
const BLOCKED_PATTERNS: Array<{ pattern: RegExp; reason: string }> = [
  { pattern: /\b:(){ :\|:& };:/, reason: 'Fork bomb' },
  { pattern: /\brm\s+-rf\s+\/\s*$/, reason: 'Delete root filesystem' },
  { pattern: /\bmkfs\s+\/dev\/sd[a-z]\b/, reason: 'Format primary disk' },
]

/** Read-only / safe commands — can auto-allow */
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

  // Check blocked first
  for (const { pattern, reason } of BLOCKED_PATTERNS) {
    if (pattern.test(trimmed)) return { risk: 'blocked', reason }
  }

  // Check dangerous
  for (const { pattern, reason } of DANGEROUS_PATTERNS) {
    if (pattern.test(trimmed)) return { risk: 'dangerous', reason }
  }

  // Check safe
  for (const prefix of SAFE_PREFIXES) {
    if (trimmed === prefix || trimmed.startsWith(prefix + ' ')) return { risk: 'safe' }
  }

  // Everything else is normal risk — requires permission per mode
  return { risk: 'normal' }
}
```

### Implementation

```typescript
// src/main/engines/tools/implementations/bash-tool.ts

export const BashTool: ToolDefinition = {
  name: 'Bash',
  description: 'Execute a shell command and return the output.',
  inputSchema: {
    type: 'object',
    properties: {
      command: { type: 'string', description: 'The shell command to execute' },
      timeout: { type: 'number', description: 'Timeout in milliseconds (default: 120000)' },
    },
    required: ['command'],
  },
  isConcurrencySafe: false,
  isReadOnly: false,
  maxResultChars: 50_000,
  requiresPermission: true,

  async execute(input, context) {
    const command = input.command as string
    const timeout = (input.timeout as number) || 120_000

    // Security check
    const check = classifyCommand(command)
    if (check.risk === 'blocked') {
      return { content: `Command blocked: ${check.reason}`, isError: true }
    }

    try {
      const { stdout, stderr, exitCode } = await spawnCommand(command, {
        cwd: context.cwd,
        timeout,
        signal: context.signal,
        onStdout: (chunk) => {
          context.onProgress({ type: 'text_delta', text: chunk })
        },
      })

      const output = [
        stdout ? stdout : null,
        stderr ? `stderr:\n${stderr}` : null,
        `Exit code: ${exitCode}`,
      ].filter(Boolean).join('\n\n')

      return { content: output, isError: exitCode !== 0 }
    } catch (err: any) {
      if (err.name === 'AbortError') {
        return { content: 'Command aborted.', isError: true }
      }
      if (err.killed) {
        return { content: `Command timed out after ${timeout / 1000}s`, isError: true }
      }
      return { content: `Execution error: ${err.message}`, isError: true }
    }
  },
}
```

### Process Spawning Utility

```typescript
// src/main/engines/tools/spawn-command.ts

interface SpawnOptions {
  cwd: string
  timeout: number
  signal: AbortSignal
  onStdout?: (chunk: string) => void
  onStderr?: (chunk: string) => void
}

interface SpawnResult {
  stdout: string
  stderr: string
  exitCode: number
}

export function spawnCommand(command: string, options: SpawnOptions): Promise<SpawnResult> {
  return new Promise((resolve, reject) => {
    const proc = spawn('bash', ['-c', command], {
      cwd: options.cwd,
      stdio: ['ignore', 'pipe', 'pipe'],
      timeout: options.timeout,
    })

    let stdout = ''
    let stderr = ''

    proc.stdout.on('data', (chunk: Buffer) => {
      const text = chunk.toString()
      stdout += text
      options.onStdout?.(text)
    })

    proc.stderr.on('data', (chunk: Buffer) => {
      const text = chunk.toString()
      stderr += text
      options.onStderr?.(text)
    })

    // Handle abort
    const abortHandler = () => {
      proc.kill('SIGTERM')
      setTimeout(() => proc.kill('SIGKILL'), 5000)  // force kill after 5s
      reject(Object.assign(new Error('Aborted'), { name: 'AbortError' }))
    }
    options.signal.addEventListener('abort', abortHandler, { once: true })

    proc.on('close', (code) => {
      options.signal.removeEventListener('abort', abortHandler)
      resolve({ stdout, stderr, exitCode: code ?? 1 })
    })

    proc.on('error', (err) => {
      options.signal.removeEventListener('abort', abortHandler)
      reject(err)
    })
  })
}
```

### Permission Request Content for Bash

```
┌──────────────────────────────────────────────────┐
│ Claude wants to run a command                    │
│                                                  │
│ ⚠ Risk: dangerous — Force push                  │
│                                                  │
│ Command:                                         │
│ ┌──────────────────────────────────────────────┐ │
│ │ git push origin main --force                 │ │
│ └──────────────────────────────────────────────┘ │
│                                                  │
│ Working directory: /home/user/project            │
│                                                  │
│      [Allow Once]  [Deny]                        │
│                                                  │
│ ⚠ Dangerous commands cannot be "Always Allowed"  │
└──────────────────────────────────────────────────┘
```

For safe commands (e.g. `npm test`):
```
┌──────────────────────────────────────────────────┐
│ Claude wants to run a command                    │
│                                                  │
│ Command: npm test                                │
│ Working directory: /home/user/project            │
│                                                  │
│    [Allow]  [Allow Always]  [Deny]               │
└──────────────────────────────────────────────────┘
```

---

## 4. Permission System

### Design Principles

1. **Agent profile is the first gate.** If a tool isn't in the agent's `tools` list, Claude never gets the tool definition — it can't even ask to use it.
2. **Permission mode controls the second gate.** When Claude requests a tool that IS in the profile, the mode determines whether to auto-allow, ask, or auto-deny.
3. **Security classification overrides mode.** Dangerous commands always ask, blocked commands always deny, regardless of mode.
4. **User decisions can be persisted.** "Allow Always" saves a rule to the session or settings.

### Permission Modes

```typescript
type PermissionMode = 'default' | 'acceptEdits' | 'bypassPermissions'
```

| Mode | Read tools | Edit/Write | Bash (safe) | Bash (normal) | Bash (dangerous) | Bash (blocked) |
|------|-----------|-----------|------------|--------------|-----------------|---------------|
| **default** | Auto-allow | Ask | Ask | Ask | Ask | Deny |
| **acceptEdits** | Auto-allow | Auto-allow | Ask | Ask | Ask | Deny |
| **bypassPermissions** | Auto-allow | Auto-allow | Auto-allow | Auto-allow | Ask | Deny |

Note: even `bypassPermissions` asks for dangerous commands and always blocks blocked commands. There is no mode that auto-allows destructive operations.

### Permission Check Flow

```typescript
// src/main/engines/tools/permission-checker.ts

interface PermissionDecision {
  allowed: boolean
  reason: string
  requiresDialog: boolean
  dialogContent?: PermissionDialogContent
}

interface PermissionDialogContent {
  title: string               // "Claude wants to edit a file"
  toolName: string            // "Edit"
  risk?: 'safe' | 'normal' | 'dangerous'
  details: string             // diff, command text, or file path
  allowAlwaysAvailable: boolean  // false for dangerous commands
}

export function checkPermission(
  toolName: string,
  input: Record<string, unknown>,
  profile: AgentProfile,
  sessionRules: PermissionRule[],
): PermissionDecision {

  // Gate 1: Tool must be in agent profile
  if (!profile.tools.includes(toolName)) {
    return { allowed: false, reason: 'Tool not in agent profile', requiresDialog: false }
  }

  // Gate 2: Read-only tools are always allowed
  const tool = getTool(toolName)
  if (tool?.isReadOnly) {
    return { allowed: true, reason: 'Read-only tool', requiresDialog: false }
  }

  // Gate 3: Bash security classification
  if (toolName === 'Bash') {
    const check = classifyCommand(input.command as string)

    if (check.risk === 'blocked') {
      return { allowed: false, reason: `Blocked: ${check.reason}`, requiresDialog: false }
    }

    if (check.risk === 'dangerous') {
      return {
        allowed: false,
        reason: `Dangerous: ${check.reason}`,
        requiresDialog: true,
        dialogContent: {
          title: 'Claude wants to run a command',
          toolName: 'Bash',
          risk: 'dangerous',
          details: input.command as string,
          allowAlwaysAvailable: false,  // dangerous commands: allow once only
        },
      }
    }

    if (check.risk === 'safe' && profile.permissionMode === 'bypassPermissions') {
      return { allowed: true, reason: 'Safe command + bypass mode', requiresDialog: false }
    }
  }

  // Gate 4: Check session allow-always rules
  const matchingRule = sessionRules.find(r => r.matches(toolName, input))
  if (matchingRule?.decision === 'allow') {
    return { allowed: true, reason: `Matched rule: ${matchingRule.description}`, requiresDialog: false }
  }

  // Gate 5: Permission mode
  if (profile.permissionMode === 'bypassPermissions') {
    return { allowed: true, reason: 'Bypass permissions mode', requiresDialog: false }
  }

  if (profile.permissionMode === 'acceptEdits' && (toolName === 'Edit' || toolName === 'Write')) {
    return { allowed: true, reason: 'Accept edits mode', requiresDialog: false }
  }

  // Gate 6: Ask the user
  return {
    allowed: false,
    reason: 'Requires user approval',
    requiresDialog: true,
    dialogContent: buildDialogContent(toolName, input),
  }
}
```

### Permission Rules (Session-Scoped)

When the user clicks "Allow Always" on a permission dialog, a rule is saved for the session:

```typescript
interface PermissionRule {
  toolName: string
  pattern?: string           // for Bash: command prefix. For Edit/Write: file path glob
  decision: 'allow' | 'deny'
  description: string        // human-readable: "Allow Bash(npm *)"
  scope: 'session'           // Phase 3: session only. Future: persist to settings
}
```

Examples:
- User clicks "Allow Always" on `npm test` → rule: `{ toolName: 'Bash', pattern: 'npm test', decision: 'allow' }`
- User clicks "Allow Always" on Edit `src/index.ts` → rule: `{ toolName: 'Edit', pattern: 'src/**', decision: 'allow' }`

Rules are stored in-memory per engine instance. They do NOT persist across sessions in Phase 3 (future: write to Claude's settings files via the Claude Settings Manager from the Tools & Hooks plan).

---

## 5. Permission Dialog UI

### Component

**File:** `src/renderer/components/Card/PermissionDialog.tsx`

The permission dialog appears inline in the card body when a tool needs approval. It does NOT block the entire app — other cards continue working.

### Edit Permission Dialog

```
┌──────────────────────────────────────────────────┐
│ ✏️  Claude wants to edit a file                   │
│                                                  │
│ File: src/renderer/App.tsx                       │
│                                                  │
│ ┌──────────────────────────────────────────────┐ │
│ │ @@ -14,3 +14,3 @@                            │ │
│ │ - const theme = 'dark'                       │ │
│ │ + const theme = 'light'                      │ │
│ └──────────────────────────────────────────────┘ │
│                                                  │
│  [Allow]  [Allow Always ▾]  [Deny]                │
│           Scope: [src/renderer/**____] (editable) │
└──────────────────────────────────────────────────┘
```

### Write Permission Dialog

```
┌──────────────────────────────────────────────────┐
│ 📝 Claude wants to create a file                 │
│                                                  │
│ File: src/utils/helpers.ts (new)                 │
│ Size: 42 lines                                   │
│                                                  │
│ ┌──────────────────────────────────────────────┐ │
│ │ import { readFile } from 'fs/promises'       │ │
│ │                                              │ │
│ │ export function parseConfig(path: string) {  │ │
│ │   const raw = await readFile(path, 'utf-8')  │ │
│ │   ...                                        │ │
│ │ }                                            │ │
│ │ (showing first 10 lines)                     │ │
│ └──────────────────────────────────────────────┘ │
│                                                  │
│  [Allow]  [Allow Always ▾]  [Deny]                │
│           Scope: [src/**_____________] (editable) │
└──────────────────────────────────────────────────┘
```

### Bash Permission Dialog

```
┌──────────────────────────────────────────────────┐
│ ⚡ Claude wants to run a command                  │
│                                                  │
│ ┌──────────────────────────────────────────────┐ │
│ │ $ npm run build && npm test                  │ │
│ └──────────────────────────────────────────────┘ │
│                                                  │
│ Directory: /home/user/my-project                 │
│ Risk: normal                                     │
│                                                  │
│  [Allow]  [Allow Always ▾]  [Deny]                │
│           Scope: [npm *______________] (editable) │
└──────────────────────────────────────────────────┘
```

### Dangerous Bash Dialog

```
┌──────────────────────────────────────────────────┐
│ ⚠️  Claude wants to run a dangerous command       │
│                                                  │
│ ┌──────────────────────────────────────────────┐ │
│ │ $ rm -rf dist/ node_modules/                 │ │
│ └──────────────────────────────────────────────┘ │
│                                                  │
│ Directory: /home/user/my-project                 │
│ Risk: ⚠ dangerous — Recursive or forced deletion │
│                                                  │
│  [Allow Once]                        [Deny]      │
│                                                  │
│ ⚠ "Allow Always" is not available for dangerous  │
│   commands. Each execution requires approval.     │
└──────────────────────────────────────────────────┘
```

### IPC Flow for Permission Dialogs

```
Tool executor detects write tool → checkPermission() returns requiresDialog: true
    │
    ▼
SdkEngine yields: { type: 'permission_request', toolUseId, dialogContent }
    │
    ▼ IPC to renderer
    │
Card renders PermissionDialog inline
    │
    ▼
User clicks [Allow] / [Allow Always] / [Deny]
    │
    ▼ IPC to main
    │
sdk:permission-response { engineId, toolUseId, decision: 'allow'|'deny', saveRule?: PermissionRule }
    │
    ▼
Tool executor resumes:
  - 'allow' → execute tool, return result
  - 'deny' → return tool_result with is_error: true, content: "User denied permission"
  - saveRule → add to session rules for future auto-allow
```

---

## 6. Streaming Tool Executor Enhancement

Phase 2's executor waits for all streaming to finish before executing tools. Phase 3 adds the **streaming tool executor** — tools start executing as soon as their `tool_use` block is complete, even while the model is still streaming other blocks.

```typescript
// Enhancement to tool-executor.ts

/**
 * Streaming tool executor: begins executing tools as they arrive
 * from the stream, not after the full message is received.
 * 
 * This is a performance optimization — while Claude is still
 * streaming text or generating more tool_use blocks, completed
 * tool_use blocks can start executing immediately.
 */
export class StreamingToolExecutor {
  private pendingTools: Map<string, Promise<ExecutionResult>> = new Map()
  private completedResults: ExecutionResult[] = []

  /** Called when a tool_use block is fully received during streaming */
  addTool(block: ToolUseBlock): void {
    // Only start executing read-only tools immediately
    // Mutating tools wait for all streaming to complete (ordering matters)
    const tool = this.toolMap.get(block.name)
    if (tool?.isConcurrencySafe) {
      const promise = executeSingleTool(block, this.toolMap, this.context)
      this.pendingTools.set(block.id, promise)
      promise.then(result => {
        this.completedResults.push(result)
        this.pendingTools.delete(block.id)
      })
    }
  }

  /** Get results that completed during streaming */
  getCompletedResults(): ExecutionResult[] {
    const results = [...this.completedResults]
    this.completedResults = []
    return results
  }

  /** After streaming completes: execute remaining (mutating) tools, drain pending */
  async *getRemainingResults(allBlocks: ToolUseBlock[]): AsyncGenerator<CardEvent> {
    // Wait for any concurrent tools still running
    await Promise.all(this.pendingTools.values())
    yield* this.getCompletedResults().map(r => ({
      type: 'tool_use_result' as const, toolUseId: r.toolUseId, toolName: r.toolName, toolResult: r.result,
    }))

    // Execute mutating tools that weren't started during streaming
    const remainingBlocks = allBlocks.filter(b => !this.completedResults.some(r => r.toolUseId === b.id))
    yield* executeTools(remainingBlocks, this.toolMap, this.context)
  }
}
```

---

## 7. Updated CardEvent Types

Phase 3 adds new event types for permission handling:

```typescript
// Additions to CardEvent type union

| 'permission_request'     // tool needs user approval — show dialog
| 'permission_response'    // user approved/denied — for logging

// New fields on CardEvent:
permissionContent?: PermissionDialogContent   // for permission_request
permissionDecision?: 'allow' | 'deny'         // for permission_response
```

---

## Files to Create

| File | Purpose |
|------|---------|
| `src/main/engines/tools/implementations/edit-tool.ts` | Edit tool implementation |
| `src/main/engines/tools/implementations/write-tool.ts` | Write tool implementation |
| `src/main/engines/tools/implementations/bash-tool.ts` | Bash tool implementation |
| `src/main/engines/tools/implementations/bash-security.ts` | Command security classification |
| `src/main/engines/tools/spawn-command.ts` | Child process spawning utility |
| `src/main/engines/tools/permission-checker.ts` | Permission check logic |
| `src/main/engines/tools/permission-rules.ts` | Session-scoped permission rule storage |
| `src/renderer/components/Card/PermissionDialog.tsx` | Inline permission dialog component |

## Files to Modify

| File | Change |
|------|--------|
| `src/main/engines/tools/tool-registry.ts` | Register EditTool, WriteTool, BashTool |
| `src/main/engines/tools/tool-executor.ts` | Add permission check before execution, add StreamingToolExecutor |
| `src/main/engines/tools/tool-definition.ts` | Add `requiresPermission` field |
| `src/main/engines/sdk-engine.ts` | Integrate permission flow + streaming executor |
| `src/main/ipc-handlers.ts` | Add `sdk:permission-response` handler |
| `src/preload/index.ts` | Add `sdkPermissionResponse()` method |
| `src/shared/types.ts` | Add permission event types to CardEvent |
| `src/renderer/components/Card/CardBody.tsx` | Render PermissionDialog for permission_request events |

---

## Agent Templates Enabled After Phase 3

| Template | Status |
|----------|--------|
| Chat | Working (Phase 1) |
| Planner | Working (Phase 2) |
| Reviewer | Working (Phase 2) |
| Researcher | Working (Phase 2) |
| Security Auditor | Working (Phase 2) |
| **Implementer** | **Now working** |
| **Debugger** | **Now working** |
| **Documenter** | **Now working** |
| **Test Writer** | **Now working** |
| **Full Agent** | **Mostly working** (no MCP/hooks/sub-agents — Phase 6) |

---

## Estimated Effort

| Task | Effort |
|------|--------|
| EditTool implementation | 1 day |
| WriteTool implementation | 0.5 day |
| BashTool implementation + security classifier | 2 days |
| Process spawning utility (with streaming, abort, timeout) | 1 day |
| Permission checker (modes, rules, classification integration) | 2 days |
| Permission dialog UI (Edit/Write/Bash variants, diff display) | 2 days |
| Permission rules (session-scoped allow-always) | 0.5 day |
| Streaming tool executor enhancement | 1.5 days |
| IPC additions (permission-response handler) | 0.5 day |
| Integration (wire into SdkEngine agentic loop) | 1 day |
| Testing (each tool, permissions, dialog flow, security checks) | 2.5 days |
| **Total** | **~14.5 days** |

---

## Resolved Questions

| # | Question | Decision |
|---|----------|----------|
| 1 | Persist permission rules beyond session? | **Session only** for Phase 3. Future: write to `.claude/settings.json` via Claude Settings Manager. |
| 2 | "Allow Always" scope for Bash | **User's choice.** Auto-suggest a prefix (e.g. `npm *`), show editable field so user can narrow (`npm test` exact) or widen (`npm *` all npm). |
| 3 | "Allow Always" scope for Edit/Write | **User's choice.** Auto-suggest parent directory glob (e.g. `src/renderer/**`), show editable field so user can narrow (exact file) or widen (`src/**`). |
| 4 | Maximum Bash output size | **50K characters**, truncate with notice. |
| 5 | Bash shell selection | **Bash on Linux/macOS, PowerShell on Windows.** Reads from `terminal.shell` setting. Users on WSL can override to bash. |
| 6 | Concurrent Bash safety | **Never concurrent.** Even read-looking commands can have side effects. Bash is always serial. Read/Glob/Grep cover concurrent read use cases. |
| 7 | Edit tool: multiple old_string matches? | **Error with count.** "old_string appears 3 times. Provide more context to make it unique, or use replace_all: true." |
| 8 | Write tool: create parent dirs? | **Yes, always.** `mkdir -p` is safe and expected. |
| 9 | Blocked commands show a dialog? | **No.** Return error to Claude silently. Log to notification panel for awareness. No modal. |

---

## Testing Plan

| Test | Type | What It Validates |
|------|------|-------------------|
| EditTool replaces text correctly | Unit | Basic editing |
| EditTool rejects non-unique old_string | Unit | Ambiguity detection |
| EditTool atomic write (no partial files) | Unit | Write safety |
| WriteTool creates file with parent dirs | Unit | Directory creation |
| WriteTool overwrites existing file | Unit | Overwrite behavior |
| BashTool runs command and captures output | Integration | Basic execution |
| BashTool streams stdout to progress events | Integration | Streaming output |
| BashTool enforces timeout | Integration | Timeout kill |
| BashTool handles abort signal | Integration | Cancellation |
| Security: classifies safe commands correctly | Unit | Safe classification |
| Security: classifies dangerous commands correctly | Unit | Dangerous classification |
| Security: blocks blocked commands | Unit | Blocked classification |
| Permission checker: read-only tools auto-allowed | Unit | Gate logic |
| Permission checker: default mode asks for Edit | Unit | Mode behavior |
| Permission checker: acceptEdits auto-allows Edit | Unit | Mode behavior |
| Permission checker: bypass mode asks for dangerous | Unit | Security override |
| Permission checker: session rules auto-allow | Unit | Rule matching |
| Permission dialog renders Edit diff | E2E | UI rendering |
| Permission dialog renders Bash command | E2E | UI rendering |
| Permission dialog: Allow creates session rule | E2E | Rule persistence |
| Permission dialog: Deny returns error to Claude | E2E | Denial flow |
| Full flow: Claude edits file via permission dialog | E2E | End-to-end |
| Full flow: Claude runs npm test auto-allowed | E2E | Auto-allow flow |
| Streaming executor: read-only tools start during stream | Integration | Parallel execution |
| Streaming executor: write tools wait for stream end | Integration | Ordering safety |
