# Tools & Hooks Management Plan — Claude Orbiter

## Goal

Give Orbiter users visual management of Claude Code's tools, hooks, MCP servers, and permission rules — replacing manual JSON editing of `~/.claude/settings.json` and `.claude/settings.json` with an integrated UI.

---

## Current State

**What Orbiter already supports:**
- `allowedTools` per card — users can type tool names into the card input to pre-approve them
- `extraArgs` pass-through on `SpawnConfig` — can pass any CLI flag
- `permissionMode` per card — default / acceptEdits / bypassPermissions
- Claude CLI reports available tools in the `system.init` event (`tools` array)
- Tool use is visible in the conversation as `tool_use` / `tool_result` blocks

**What's missing:**
- No UI to browse/discover available tools
- No MCP server configuration from within Orbiter
- No hook management (view, create, edit, delete)
- No hook execution visibility (did it run? what was the output?)
- No per-project tool/permission presets
- No visual permission rule editor

---

## Architecture: Claude Code Settings Files

Claude Code uses a hierarchy of JSON settings files:

| Scope | Location | Shareable | Managed By |
|-------|----------|-----------|------------|
| User | `~/.claude/settings.json` | No | User's global preferences |
| Project | `{project}/.claude/settings.json` | Yes (git) | Team configuration |
| Local | `{project}/.claude/settings.local.json` | No (gitignored) | User's project overrides |

**Precedence:** CLI args > Local > Project > User (most specific wins, deny always overrides allow)

Orbiter reads and writes these files via IPC handlers. The UI presents a merged view with scope indicators showing where each setting originates.

---

## 1. Tool Browser & Management

### The Problem
Users must know tool names by heart to add them to `allowedTools`. No way to discover what tools are available or what MCP tools are loaded.

### Design

**Tool browser panel** — accessible from Claude card header or command palette:

```
┌─────────────────────────────────────────────┐
│ Tools — Claude (main)                  [X]  │
│ [Search tools...]                           │
│                                             │
│ ── Built-in Tools ──                        │
│ ✅ Bash          Shell command execution    │
│ ✅ Read          Read files                 │
│ ✅ Edit          Edit files                 │
│ ✅ Write         Write files                │
│ ✅ Glob          File pattern matching      │
│ ✅ Grep          Content search             │
│ ☐  WebFetch     HTTP requests              │
│ ☐  WebSearch    Web search                 │
│ ✅ Agent         Spawn sub-agents           │
│                                             │
│ ── MCP Tools ──                             │
│ ☐  mcp__github__search_repos               │
│ ☐  mcp__github__create_issue               │
│ ☐  mcp__github__list_prs                   │
│                                             │
│ ── Permission Rules ──                      │
│ ✅ Allow: Bash(npm run *)                   │
│ ✅ Allow: Bash(git *)                       │
│ 🚫 Deny: Bash(rm -rf *)                    │
│                                             │
│ [+ Add Permission Rule]                     │
└─────────────────────────────────────────────┘
```

**Data source:**
- Built-in tool list is static (known set: Bash, Read, Edit, Write, Glob, Grep, WebFetch, WebSearch, Agent, AskUserQuestion, ExitPlanMode)
- MCP tools come from the `system.init` event's `tools` array — populated after Claude process starts
- Permission rules read from the settings files

**Toggle behavior:**
- Checking a tool adds it to `allowedTools` on the card (pre-approves it)
- This is per-card state, not persisted to settings files
- For persistent rules, use the "Add Permission Rule" button which writes to settings

### Built-in Tool Reference

| Tool | Description | Requires Approval | Category |
|------|-------------|-------------------|----------|
| `Bash` | Shell command execution | Yes | Execute |
| `Read` | Read file contents | No | Read |
| `Edit` | Edit existing files | Yes | Write |
| `Write` | Create/overwrite files | Yes | Write |
| `Glob` | File pattern matching | No | Read |
| `Grep` | Content search | No | Read |
| `WebFetch` | HTTP requests | Yes | Network |
| `WebSearch` | Web search | Yes | Network |
| `Agent` | Spawn sub-agents | Yes | Execute |
| `AskUserQuestion` | Prompt user for input | Yes | Interact |
| `ExitPlanMode` | Exit plan mode | Yes | Control |

### Files to Create
| File | Purpose |
|------|---------|
| `src/renderer/components/ToolBrowser/ToolBrowser.tsx` | Tool browser panel component |
| `src/renderer/components/ToolBrowser/ToolItem.tsx` | Individual tool row with toggle/info |
| `src/renderer/components/ToolBrowser/PermissionRuleEditor.tsx` | Add/edit permission rules |

### Files to Modify
| File | Change |
|------|--------|
| `src/renderer/components/Card/CardHeader.tsx` | "Tools" button to open browser |
| `src/renderer/stores/orbiter-store.ts` | Parse init event tools list, store on card |
| Command palette | `Tools: Browse`, `Tools: Allow All`, `Tools: Reset to Default` |

---

## 2. Permission Rule Editor

### The Problem
Permission rules (allow/deny/ask for specific tool+pattern combinations) require hand-editing JSON. The syntax (`Bash(npm run *)`, `Read(/src/**)`, `Edit(*.ts)`) is powerful but not discoverable.

### Design

**Visual rule builder:**

```
┌─────────────────────────────────────────────────┐
│ Add Permission Rule                             │
│                                                 │
│ Action:   [Allow ▼]   [Deny]   [Ask]           │
│                                                 │
│ Tool:     [Bash       ▼]                        │
│                                                 │
│ Pattern:  [npm run *________________]           │
│           Pattern examples:                     │
│           Bash: npm run *, git *, docker *      │
│           Read: /src/**, *.config.ts            │
│           Edit: *.ts|*.tsx, /src/**             │
│           WebFetch: domain:github.com           │
│           MCP: mcp__github__*                   │
│                                                 │
│ Scope:    [● Project  ○ User  ○ Card only]      │
│                                                 │
│               [Cancel]  [Add Rule]              │
└─────────────────────────────────────────────────┘
```

**Scope determines where the rule is saved:**
- **Card only** — added to `CardState.allowedTools`, lost on card close
- **Project** — written to `{project}/.claude/settings.json` `permissions` section
- **User** — written to `~/.claude/settings.json` `permissions` section

**Rule display in the tool browser:**
```
✅ Allow: Bash(npm run *)          [project]  [✕]
✅ Allow: Bash(git *)              [user]     [✕]
🚫 Deny:  Bash(rm -rf *)          [user]     [✕]
❓ Ask:   Bash(docker *)           [project]  [✕]
✅ Allow: mcp__github__*           [user]     [✕]
```

Each rule shows its scope badge and can be removed.

### IPC Handlers

| Handler | Purpose |
|---------|---------|
| `claude-settings:read` | Read and merge all settings scopes for a project path |
| `claude-settings:write-user` | Write to `~/.claude/settings.json` |
| `claude-settings:write-project` | Write to `{project}/.claude/settings.json` |
| `claude-settings:write-local` | Write to `{project}/.claude/settings.local.json` |

**Important:** These handlers read/write Claude's own settings files, NOT Orbiter's settings. They must merge carefully — only modifying the specific fields being changed, preserving all other content.

### Files to Create
| File | Purpose |
|------|---------|
| `src/renderer/components/ToolBrowser/PermissionRuleEditor.tsx` | Visual rule builder |
| `src/main/claude-settings-manager.ts` | Read/write/merge Claude Code settings files |

### Files to Modify
| File | Change |
|------|--------|
| `src/main/ipc-handlers.ts` | Claude settings read/write handlers |
| `src/preload/index.ts` | Expose claude settings API |
| `src/shared/types.ts` | Add claude settings methods to `OrbiterAPI` |

---

## 3. Hook Manager

### The Problem
Hooks are configured as JSON in settings files. Users need to know the exact event names, matcher syntax, and output schema. No visibility into when hooks run or what they produce.

### Hook Event Categories

Group the 20+ hook events into understandable categories:

| Category | Events | Description |
|----------|--------|-------------|
| **Session** | `SessionStart`, `SessionEnd`, `CwdChanged` | Session lifecycle |
| **User Input** | `UserPromptSubmit` | Before user messages are sent |
| **Tool Execution** | `PreToolUse`, `PostToolUse`, `PostToolUseFailure`, `PermissionRequest` | Before/after tool calls |
| **Agent Lifecycle** | `Stop`, `StopFailure`, `SubagentStart`, `SubagentStop` | Agent start/stop |
| **Task Management** | `TaskCreated`, `TaskCompleted`, `TeammateIdle` | Multi-agent tasks |
| **Files & Config** | `FileChanged`, `ConfigChange`, `InstructionsLoaded` | File system events |
| **Context** | `PreCompact`, `PostCompact` | Context management |
| **MCP** | `Elicitation`, `ElicitationResult` | MCP server interactions |
| **Notifications** | `Notification` | System notifications |

### Design

**Hook manager panel** — accessible from Settings > Hooks or command palette:

```
┌────────────────────────────────────────────────────┐
│ Hooks                                         [X]  │
│                                                    │
│ [+ New Hook]                           Scope: All  │
│                                                    │
│ ── Active Hooks ──                                 │
│                                                    │
│ 🟢 Lint on Edit                        [project]  │
│    Event: PostToolUse (Edit, Write)                │
│    Command: eslint --fix $TOOL_INPUT_PATH          │
│                                     [Edit] [✕]    │
│                                                    │
│ 🟢 Test on Code Change                [user]      │
│    Event: PostToolUse (Edit, Write)                │
│    Command: npm test -- --related                  │
│                                     [Edit] [✕]    │
│                                                    │
│ 🔴 Block Force Push                   [project]   │
│    Event: PreToolUse (Bash)                        │
│    Matcher: git push --force*                      │
│    Action: Deny                                    │
│                                     [Edit] [✕]    │
│                                                    │
│ ── Hook Templates ──                               │
│                                                    │
│ 📋 Lint on save                    [+ Install]     │
│ 📋 Run tests after edit           [+ Install]     │
│ 📋 Format code on write           [+ Install]     │
│ 📋 Block dangerous commands       [+ Install]     │
│ 📋 Auto-commit on completion      [+ Install]     │
│ 📋 Notify on completion           [+ Install]     │
└────────────────────────────────────────────────────┘
```

### Hook Editor

**Visual hook builder** — no JSON editing required:

```
┌────────────────────────────────────────────────────┐
│ Edit Hook                                          │
│                                                    │
│ Name:     [Lint on Edit_________________]          │
│                                                    │
│ Event:    [PostToolUse              ▼]             │
│                                                    │
│ Matcher:  [Edit, Write              ]  (optional)  │
│           Tool names to match, comma-separated     │
│                                                    │
│ Hook Type: [● Command  ○ HTTP  ○ Prompt]           │
│                                                    │
│ Command:  [eslint --fix $FILE_PATH_____]           │
│           Available variables:                     │
│           $TOOL_NAME, $TOOL_INPUT, $FILE_PATH      │
│                                                    │
│ Action on match:                                   │
│  [● Continue  ○ Block  ○ Ask]                      │
│                                                    │
│ Advanced ▾                                         │
│ ┌────────────────────────────────────────────────┐ │
│ │ Timeout:    [600    ] seconds                  │ │
│ │ Async:      [☐] Run in background              │ │
│ │ Status msg: [Linting...____________]           │ │
│ └────────────────────────────────────────────────┘ │
│                                                    │
│ Scope:    [● Project  ○ User  ○ Local]             │
│                                                    │
│                    [Cancel]  [Save Hook]            │
└────────────────────────────────────────────────────┘
```

### Hook Templates

Ship pre-built hooks for common patterns:

| Template | Event | Matcher | Command | Action |
|----------|-------|---------|---------|--------|
| Lint on save | `PostToolUse` | `Edit, Write` | `eslint --fix $FILE` | Continue |
| Format on write | `PostToolUse` | `Write` | `prettier --write $FILE` | Continue |
| Run tests after edit | `PostToolUse` | `Edit, Write` | `npm test -- --related` | Continue |
| Block force push | `PreToolUse` | `Bash` | (pattern: `git push --force*`) | Deny |
| Block rm -rf | `PreToolUse` | `Bash` | (pattern: `rm -rf *`) | Deny |
| Auto-commit on stop | `Stop` | — | `git add -A && git commit -m "auto"` | Continue |
| Notify on completion | `Stop` | — | `notify-send "Claude finished"` | Continue |
| Validate JSON edits | `PostToolUse` | `Edit, Write` | `jq . $FILE > /dev/null` | Continue |

Templates are stored as JSON in `resources/hook-templates.json` and installed to the user's chosen scope.

### Hook Execution Log

When hooks fire, show their execution in the Claude card's activity feed:

```
┌─────────────────────────────────────────┐
│  ...conversation messages...            │
│                                         │
│  🔧 Tool: Edit src/index.ts            │
│  ✅ Result: File edited successfully    │
│                                         │
│  ⚡ Hook: "Lint on Edit" ran (0.3s)    │  ← NEW
│     eslint --fix src/index.ts           │
│     ✅ Passed                           │
│                                         │
│  🔧 Tool: Bash npm test                │
│  ⚡ Hook: "Block Force Push" checked   │  ← NEW
│     ✅ Allowed (no match)               │
│                                         │
└─────────────────────────────────────────┘
```

**Implementation:** The Claude CLI doesn't natively report hook execution through the streaming JSON. Two options:
1. **File watcher approach** — hooks can write to a known log file, Orbiter watches it
2. **Wrapper approach** — Orbiter wraps hook commands to capture output and timing
3. **CLI enhancement** — if Claude CLI adds hook execution events to the stream in the future

For v1, use option 1: hooks write to `{project}/.orbiter/hook-log.jsonl`, Orbiter tails it.

### Files to Create
| File | Purpose |
|------|---------|
| `src/renderer/components/Hooks/HookManager.tsx` | Hook list and management panel |
| `src/renderer/components/Hooks/HookEditor.tsx` | Visual hook builder |
| `src/renderer/components/Hooks/HookTemplates.tsx` | Template browser and installer |
| `resources/hook-templates.json` | Pre-built hook template definitions |

### Files to Modify
| File | Change |
|------|--------|
| `src/main/claude-settings-manager.ts` | Hook CRUD operations on settings files |
| `src/renderer/components/Card/CardBody.tsx` | Render hook execution entries in conversation |
| Settings panel | "Hooks" category in settings sidebar |
| Command palette | `Hooks: New Hook`, `Hooks: Open Manager`, `Hooks: Disable All` |

---

## 4. MCP Server Manager

### The Problem
MCP servers extend Claude with additional tools (GitHub, databases, APIs, etc.) but must be configured by hand-editing `settings.json`. Users need to know the exact command paths and configuration schema.

### Design

**MCP server panel** — accessible from Settings > MCP or command palette:

```
┌────────────────────────────────────────────────────┐
│ MCP Servers                                   [X]  │
│                                                    │
│ [+ Add Server]                                     │
│                                                    │
│ ── Active Servers ──                               │
│                                                    │
│ 🟢 github                             [user]      │
│    stdio: npx -y @modelcontextprotocol/server-github│
│    Tools: 12 available                             │
│                                  [Configure] [✕]   │
│                                                    │
│ 🟢 postgres                           [project]   │
│    stdio: npx -y @modelcontextprotocol/server-postgres│
│    Tools: 8 available                              │
│                                  [Configure] [✕]   │
│                                                    │
│ 🔴 slack (not running)                [user]       │
│    stdio: npx -y @anthropic/mcp-server-slack       │
│    Error: SLACK_TOKEN not set                      │
│                                  [Configure] [✕]   │
│                                                    │
│ ── Popular Servers ──                              │
│                                                    │
│ 📦 GitHub         Code & issue management          │
│ 📦 PostgreSQL     Database queries                 │
│ 📦 Filesystem     Extended file operations         │
│ 📦 Slack          Team messaging                   │
│ 📦 Linear         Project management               │
│ 📦 Brave Search   Web search                       │
│                              [+ Install]           │
└────────────────────────────────────────────────────┘
```

### Add/Configure Server Dialog

```
┌────────────────────────────────────────────────────┐
│ Configure MCP Server                               │
│                                                    │
│ Name:       [github____________________]           │
│                                                    │
│ Type:       [● Stdio (local)  ○ HTTP (remote)]     │
│                                                    │
│ ── Stdio Configuration ──                          │
│ Command:    [npx______________________]            │
│ Args:       [-y, @modelcontextprotocol/server-github]│
│             [+ Add Arg]                            │
│                                                    │
│ ── Environment Variables ──                        │
│ GITHUB_TOKEN  [ghp_xxxx...________]  [👁] [✕]     │
│ [+ Add Variable]                                   │
│                                                    │
│ ── OR: HTTP Configuration ──                       │
│ URL:        [http://localhost:3000____]             │
│ Transport:  [● HTTP  ○ SSE]                        │
│ Headers:    (optional)                             │
│  Authorization  [Bearer $API_TOKEN___]             │
│                                                    │
│ Scope:      [● User  ○ Project  ○ Local]           │
│                                                    │
│                     [Cancel]  [Save]               │
└────────────────────────────────────────────────────┘
```

### Popular Server Catalog

Ship a catalog of well-known MCP servers with pre-filled configurations:

```typescript
interface McpServerTemplate {
  name: string
  description: string
  command: string
  args: string[]
  requiredEnvVars: { name: string; description: string; placeholder: string }[]
  optionalEnvVars?: { name: string; description: string; default: string }[]
  docsUrl: string
}
```

| Server | Package | Required Env Vars |
|--------|---------|-------------------|
| GitHub | `@modelcontextprotocol/server-github` | `GITHUB_TOKEN` |
| PostgreSQL | `@modelcontextprotocol/server-postgres` | `DATABASE_URL` |
| Filesystem | `@modelcontextprotocol/server-filesystem` | (none, pass dirs as args) |
| Slack | `@anthropic/mcp-server-slack` | `SLACK_TOKEN` |
| Linear | `@anthropic/mcp-server-linear` | `LINEAR_API_KEY` |
| Brave Search | `@anthropic/mcp-server-brave-search` | `BRAVE_API_KEY` |
| Puppeteer | `@anthropic/mcp-server-puppeteer` | (none) |
| SQLite | `@modelcontextprotocol/server-sqlite` | (none, pass db path as arg) |
| Memory | `@anthropic/mcp-server-memory` | (none) |
| Fetch | `@anthropic/mcp-server-fetch` | (none) |

Catalog stored in `resources/mcp-catalog.json`, updatable without app releases.

### Environment Variable Security

MCP servers often require API keys. Orbiter should:
- **Never display tokens in plain text** — show masked (`ghp_xxxx...xxxx`) with a reveal toggle
- **Store secrets securely** — use Electron's `safeStorage` API to encrypt env var values, or write them to `.claude/settings.local.json` (gitignored) rather than `.claude/settings.json` (committed)
- **Warn about scope** — if a user adds an env var to project scope, warn that it will be committed to git

### MCP Tool Discovery

After an MCP server is configured and Claude starts, the `system.init` event includes the server's tools in the `tools` array. The tool browser (section 1) already shows these. Additionally:

- Show per-server tool count in the MCP panel
- Clicking a server expands its tool list
- Individual MCP tools can be added to permission rules: `mcp__github__*` (all tools) or `mcp__github__search_repos` (specific tool)

### Files to Create
| File | Purpose |
|------|---------|
| `src/renderer/components/McpManager/McpManager.tsx` | MCP server list and management |
| `src/renderer/components/McpManager/McpServerEditor.tsx` | Add/configure server dialog |
| `src/renderer/components/McpManager/McpCatalog.tsx` | Popular server browser |
| `resources/mcp-catalog.json` | Pre-filled server configurations |

### Files to Modify
| File | Change |
|------|--------|
| `src/main/claude-settings-manager.ts` | MCP server CRUD in settings files |
| `src/main/ipc-handlers.ts` | Env var encryption via `safeStorage` |
| Settings panel | "MCP Servers" category |
| Command palette | `MCP: Add Server`, `MCP: Open Manager`, `MCP: Restart Server` |

---

## 5. Settings Integration

### New Settings Categories

Add to the existing settings panel (see `settings-panel-plan.md`):

**Tools & Permissions** section:
- Default permission mode (already exists)
- Default allowed tools for new cards
- Permission rules (allow/deny/ask) with the visual rule editor
- Tool browser shortcut

**Hooks** section:
- Active hooks list with enable/disable toggles
- New hook button → opens hook editor
- Hook templates browser
- Global "Disable all hooks" toggle

**MCP Servers** section:
- Active server list with status indicators
- Add/configure/remove servers
- Popular server catalog
- Per-server tool list (expandable)

### Scope Indicator Pattern

Throughout all panels, show where each setting comes from:

```
[user]     — from ~/.claude/settings.json
[project]  — from {project}/.claude/settings.json
[local]    — from {project}/.claude/settings.local.json
[card]     — per-card override, not persisted to files
```

Color-coded badges: user = blue, project = green, local = amber, card = gray.

---

## 6. Command Palette Integration

Add to `getCommands()` in `commands.ts`:

```typescript
// ─── Tools ───
commands.push({
  id: 'tools-browse',
  label: 'Tools: Browse Available',
  category: 'Tools',
  keywords: 'tool list available enable disable',
  action: () => state.openToolBrowser(),
})
commands.push({
  id: 'tools-allow-all',
  label: 'Tools: Allow All for Active Card',
  category: 'Tools',
  keywords: 'pre-approve bypass',
  action: () => {
    if (state.selectedCardId) {
      state.setCardAllowedTools(state.selectedCardId, ['Bash', 'Read', 'Edit', 'Write', 'Glob', 'Grep', 'WebFetch', 'WebSearch', 'Agent'])
    }
  },
})
commands.push({
  id: 'tools-reset',
  label: 'Tools: Reset Active Card to Default',
  category: 'Tools',
  keywords: 'clear remove allowed',
  action: () => {
    if (state.selectedCardId) state.setCardAllowedTools(state.selectedCardId, [])
  },
})

// ─── Permission Rules ───
commands.push({
  id: 'permissions-add-rule',
  label: 'Permissions: Add Rule...',
  category: 'Tools',
  keywords: 'allow deny ask permission',
  action: () => state.openPermissionRuleEditor(),
})
commands.push({
  id: 'permissions-view',
  label: 'Permissions: View All Rules',
  category: 'Tools',
  keywords: 'list rules allow deny',
  action: () => state.openToolBrowser('permissions'),
})

// ─── Hooks ───
commands.push({
  id: 'hooks-manager',
  label: 'Hooks: Open Manager',
  category: 'Hooks',
  keywords: 'automation scripts events triggers',
  action: () => state.openHookManager(),
})
commands.push({
  id: 'hooks-new',
  label: 'Hooks: New Hook...',
  category: 'Hooks',
  keywords: 'create add automation',
  action: () => state.openHookEditor(),
})
commands.push({
  id: 'hooks-disable-all',
  label: 'Hooks: Disable All',
  category: 'Hooks',
  keywords: 'turn off stop all hooks',
  action: () => state.setClaudeSetting('disableAllHooks', true, 'user'),
})
commands.push({
  id: 'hooks-enable-all',
  label: 'Hooks: Enable All',
  category: 'Hooks',
  keywords: 'turn on start all hooks',
  action: () => state.setClaudeSetting('disableAllHooks', false, 'user'),
})

// ─── MCP Servers ───
commands.push({
  id: 'mcp-manager',
  label: 'MCP: Open Server Manager',
  category: 'MCP',
  keywords: 'model context protocol servers tools',
  action: () => state.openMcpManager(),
})
commands.push({
  id: 'mcp-add',
  label: 'MCP: Add Server...',
  category: 'MCP',
  keywords: 'install configure new server',
  action: () => state.openMcpServerEditor(),
})

// Dynamic: one command per configured MCP server
const claudeSettings = claudeSettingsStore.getState()
const servers = claudeSettings.mcpServers || {}
for (const [name, config] of Object.entries(servers)) {
  commands.push({
    id: `mcp:configure:${name}`,
    label: `MCP: Configure "${name}"`,
    category: 'MCP',
    keywords: `server ${name} edit settings`,
    action: () => state.openMcpServerEditor(name),
  })
}
```

---

## 7. Claude Settings Manager (Main Process)

Central module for reading/writing Claude Code's settings files:

```typescript
// src/main/claude-settings-manager.ts

interface ClaudeSettings {
  hooks?: Record<string, HookConfig[]>
  disableAllHooks?: boolean
  mcpServers?: Record<string, McpServerConfig>
  permissions?: {
    allow?: string[]
    deny?: string[]
    ask?: string[]
  }
  [key: string]: unknown  // preserve unknown fields
}

interface HookConfig {
  matcher?: string
  hooks: Array<{
    type: 'command' | 'http' | 'prompt' | 'agent'
    command?: string
    url?: string
    prompt?: string
    timeout?: number
    async?: boolean
    statusMessage?: string
  }>
}

interface McpServerConfig {
  command?: string
  args?: string[]
  env?: Record<string, string>
  url?: string
  transport?: 'sse'
  headers?: Record<string, string>
}

class ClaudeSettingsManager {
  // Read merged settings (all scopes)
  readMerged(projectPath: string): ClaudeSettings

  // Read a specific scope
  readScope(projectPath: string, scope: 'user' | 'project' | 'local'): ClaudeSettings

  // Write to a specific scope (merges with existing, preserves unknown fields)
  writeScope(projectPath: string, scope: 'user' | 'project' | 'local', partial: Partial<ClaudeSettings>): void

  // Hook CRUD
  addHook(projectPath: string, scope: string, event: string, hook: HookConfig): void
  removeHook(projectPath: string, scope: string, event: string, index: number): void
  updateHook(projectPath: string, scope: string, event: string, index: number, hook: HookConfig): void

  // MCP CRUD
  addMcpServer(projectPath: string, scope: string, name: string, config: McpServerConfig): void
  removeMcpServer(projectPath: string, scope: string, name: string): void
  updateMcpServer(projectPath: string, scope: string, name: string, config: McpServerConfig): void

  // Permission CRUD
  addPermissionRule(projectPath: string, scope: string, type: 'allow' | 'deny' | 'ask', rule: string): void
  removePermissionRule(projectPath: string, scope: string, type: 'allow' | 'deny' | 'ask', rule: string): void
}
```

**Critical implementation detail:** When writing to settings files, the manager MUST:
1. Read the existing file first
2. Deep-merge only the fields being changed
3. Preserve all unknown/unrelated fields
4. Write back with proper JSON formatting
5. Never overwrite the entire file

---

## Implementation Priority

| # | Feature | Effort | Impact | Priority |
|---|---------|--------|--------|----------|
| 1 | Claude Settings Manager (main process) | Medium | Foundation | **P0** |
| 2 | Tool Browser & toggles | Medium | High | **P1** |
| 3 | Permission Rule Editor | Medium | High | **P1** |
| 4 | MCP Server Manager | Medium-High | High | **P1** |
| 5 | MCP Server Catalog | Low | Medium | **P2** |
| 6 | Hook Manager | Medium | Medium | **P2** |
| 7 | Hook Editor | Medium | Medium | **P2** |
| 8 | Hook Templates | Low | Medium | **P2** |
| 9 | Hook Execution Log | High | Low-Med | **P3** |

### Suggested Build Order
1. **Claude Settings Manager** — foundation for everything else; read/write/merge Claude's settings files
2. **Tool Browser** — leverages existing `allowedTools` + init event tools list
3. **Permission Rule Editor** — pairs with tool browser, writes to settings files
4. **MCP Server Manager** — CRUD for MCP configs, uses settings manager
5. **MCP Catalog** — pre-filled templates, low effort once manager exists
6. **Hook Manager** — list/enable/disable hooks from settings files
7. **Hook Editor** — visual builder for new hooks
8. **Hook Templates** — pre-built hooks, low effort once editor exists
9. **Hook Execution Log** — requires either file watcher or CLI enhancement, defer

---

## Testing Checklist

### Tool Browser
- [ ] Built-in tools listed with correct descriptions
- [ ] MCP tools appear after Claude process starts (init event)
- [ ] Toggling a tool adds/removes from card's allowedTools
- [ ] Tool pre-approval works on next message send

### Permission Rules
- [ ] Add allow rule to project scope — appears in `.claude/settings.json`
- [ ] Add deny rule to user scope — appears in `~/.claude/settings.json`
- [ ] Remove rule — correctly removed from the right file
- [ ] Rules display with correct scope badges
- [ ] Pattern syntax examples shown for each tool type

### MCP Servers
- [ ] Add stdio server — config written to settings file
- [ ] Add HTTP server — config written correctly
- [ ] Environment variables stored in local scope (not committed)
- [ ] Server appears in Claude's tool list after restart
- [ ] Remove server — config removed, tools disappear
- [ ] Catalog install pre-fills config correctly
- [ ] Env var masking works (show/hide toggle)

### Hooks
- [ ] Create a PostToolUse hook — written to settings file
- [ ] Hook fires when matching tool is used
- [ ] Disable all hooks toggle works
- [ ] Remove hook — removed from settings file
- [ ] Hook templates install correctly
- [ ] Scope badges display correctly
- [ ] Settings file not corrupted (unknown fields preserved)

### Settings File Safety
- [ ] Writing to one scope doesn't affect other scopes
- [ ] Unknown fields in settings files are preserved after writes
- [ ] Concurrent writes don't corrupt the file (use file locking or atomic writes)
- [ ] Invalid JSON in existing settings file is handled gracefully (backup + warn)
