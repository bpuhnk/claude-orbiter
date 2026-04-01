# Custom Agent Cards Plan — Claude Orbiter

## Goal

Replace the binary "CLI card vs chat card" model with a unified **custom agent card** system where users define the model, tools, system prompt, and persona for each card. Ship pre-built agent templates for common workflows and let users create, save, and share their own.

---

## Core Concept

Every card on the canvas is an **agent** with a configurable profile:

```typescript
interface AgentProfile {
  name: string                    // "Code Reviewer"
  icon: string                    // emoji or icon key
  model: string                   // "claude-sonnet-4-6"
  systemPrompt: string            // personality and constraints
  tools: string[]                 // ["Read", "Glob", "Grep", "AskUserQuestion"]
  mcpTools?: string[]             // ["mcp__github__*"]
  permissionMode?: PermissionMode // tool approval behavior
  maxTurns?: number               // auto-stop after N turns (optional)
  contextFiles?: string[]         // auto-pinned files (optional)
}
```

The tool list determines the card's capabilities — from zero tools (pure chat) to full agent (all tools). The system prompt defines the agent's role and constraints. This is the single card type that replaces both CLI and chat cards.

---

## Agent Spectrum

```
No tools              Read-only tools          All tools
   │                       │                       │
   ▼                       ▼                       ▼
 Chat                  Analyst                 Full Agent
 ─────────────────────────────────────────────────────────
 • Q&A                • Code review            • Edit files
 • Brainstorm         • Planning               • Run commands
 • Explain            • Research               • MCP integrations
 • Draft text         • Documentation          • Sub-agents
                      • Debugging
```

---

## Built-in Agent Templates

### Shipped Templates

| Template | Model | Tools | System Prompt Summary |
|----------|-------|-------|----------------------|
| **Chat** | Sonnet | — | General-purpose assistant. No file access. |
| **Planner** | Opus | Read, Glob, Grep, AskUserQuestion, WebFetch | Analyze the codebase, ask clarifying questions, and produce detailed implementation plans. Never modify files. |
| **Implementer** | Sonnet | Read, Edit, Write, Bash, Glob, Grep | Follow the provided plan. Implement changes methodically, one step at a time. Run tests after each change. |
| **Reviewer** | Opus | Read, Glob, Grep | Review code for bugs, security issues, performance problems, and best practices. Report findings with file:line references. Never modify files. |
| **Debugger** | Sonnet | Read, Glob, Grep, Bash | Diagnose issues by reading code, logs, and running tests. Identify root cause. Don't fix — report findings. |
| **Documenter** | Sonnet | Read, Glob, Grep, Write | Write documentation based on the codebase. Only create or edit markdown files. |
| **Researcher** | Sonnet | WebFetch, WebSearch | Research topics online. Summarize findings. No file system access. |
| **Security Auditor** | Opus | Read, Glob, Grep, WebFetch | Audit code for OWASP Top 10, dependency vulnerabilities, secrets exposure, and auth flaws. Report with severity ratings. |
| **Test Writer** | Sonnet | Read, Edit, Write, Bash, Glob, Grep | Write tests for the specified code. Run them to verify they pass. Follow the project's existing test patterns. |
| **Full Agent** | Sonnet | All | Standard Claude Code behavior — full agentic coding with all tools. |

### Template File Format

```jsonc
// resources/agent-templates.json
[
  {
    "id": "planner",
    "name": "Planner",
    "icon": "📋",
    "model": "claude-opus-4-6",
    "tools": ["Read", "Glob", "Grep", "AskUserQuestion", "WebFetch"],
    "systemPrompt": "You are a senior software architect...",
    "isBuiltIn": true,
    "category": "Planning"
  }
]
```

User-created templates saved to `~/.config/claude-orbiter/agent-templates.json` in the same format with `"isBuiltIn": false`.

---

## Agent Template Schema

```typescript
interface AgentTemplate {
  id: string                      // unique identifier
  name: string                    // display name
  icon: string                    // emoji or icon key
  model: string                   // model ID
  systemPrompt: string            // full system prompt
  tools: string[]                 // built-in tool names
  mcpTools?: string[]             // MCP tool patterns (e.g. "mcp__github__*")
  permissionMode?: PermissionMode // default/acceptEdits/bypassPermissions
  maxTurns?: number               // optional turn limit
  contextFiles?: string[]         // relative paths to auto-pin
  isBuiltIn: boolean              // shipped vs user-created
  category: string                // grouping: "Planning", "Coding", "Analysis", etc.
  description?: string            // one-line description for template browser
  createdAt?: number              // user templates only
  lastUsedAt?: number             // usage tracking
  useCount?: number               // popularity tracking
}
```

---

## Create Agent Card UI

### From +New Menu

Add "New Agent Card" between existing items:

```
┌────────────────────────┐
│ ● New Claude           │  ← existing (becomes "Full Agent" shortcut)
│ ● New Chat             │  ← new (zero-tools shortcut)
│ ● New Agent Card...    │  ← new (opens template picker)
│ ─────────────────────  │
│ 📁 Open Project        │
│ ✚ Create Project       │
│ >_ Quick Commands      │
└────────────────────────┘
```

### Template Picker Dialog

Shown when clicking "New Agent Card...":

```
┌──────────────────────────────────────────────────────┐
│ New Agent Card                                  [X]  │
│                                                      │
│ [Search templates...]                                │
│                                                      │
│ ── Built-in ──                                       │
│                                                      │
│ 💬 Chat              📋 Planner         🔨 Implement │
│ General Q&A          Analyze & plan     Execute plans │
│ No tools             Read-only          Full write    │
│                                                      │
│ 🔍 Reviewer          🐛 Debugger        📝 Documenter│
│ Code review          Find root cause    Write docs    │
│ Read-only            Read + Bash        Read + Write  │
│                                                      │
│ 🌐 Researcher        🛡️ Security        🧪 Test Writer│
│ Web research         Security audit     Write tests   │
│ Web tools only       Read-only          Full write    │
│                                                      │
│ 🤖 Full Agent                                        │
│ All tools — standard Claude Code                     │
│                                                      │
│ ── Custom ──                                         │
│                                                      │
│ (your saved templates appear here)                   │
│                                                      │
│              [+ Create Custom]  [Cancel]             │
└──────────────────────────────────────────────────────┘
```

- Click a template → spawns the card immediately
- "Create Custom" → opens the full agent editor

### Custom Agent Editor

```
┌──────────────────────────────────────────────────────┐
│ Create Agent Card                                    │
│                                                      │
│ Name:       [Code Reviewer________________]          │
│ Icon:       [🔍] (click to pick)                     │
│ Category:   [Analysis          ▼]                    │
│                                                      │
│ Model:      [Claude Opus 4.6   ▼]                    │
│ Permissions:[Default           ▼]                    │
│                                                      │
│ System Prompt:                                       │
│ ┌──────────────────────────────────────────────────┐ │
│ │ You are a senior code reviewer. Analyze code for │ │
│ │ bugs, security issues, and performance problems. │ │
│ │ Ask clarifying questions if the scope is unclear. │ │
│ │ Never modify files directly.                     │ │
│ │                                                  │ │
│ │ When reporting issues, include:                  │ │
│ │ - File path and line number                      │ │
│ │ - Severity (critical/warning/info)               │ │
│ │ - Suggested fix                                  │ │
│ └──────────────────────────────────────────────────┘ │
│                                                      │
│ Tools:                                               │
│ ┌──────────────────────────────────────────────────┐ │
│ │ ── File System ──                                │ │
│ │ ☑ Read     ☑ Glob     ☑ Grep                    │ │
│ │ ☐ Edit     ☐ Write                               │ │
│ │                                                  │ │
│ │ ── Execution ──                                  │ │
│ │ ☐ Bash     ☐ Agent                               │ │
│ │                                                  │ │
│ │ ── Network ──                                    │ │
│ │ ☑ WebFetch    ☐ WebSearch                        │ │
│ │                                                  │ │
│ │ ── Interaction ──                                │ │
│ │ ☑ AskUserQuestion                                │ │
│ │                                                  │ │
│ │ ── MCP Tools ── (from configured servers)        │ │
│ │ ☐ mcp__github__*                                 │ │
│ │ ☐ mcp__postgres__*                               │ │
│ └──────────────────────────────────────────────────┘ │
│                                                      │
│ Advanced ▾                                           │
│ ┌──────────────────────────────────────────────────┐ │
│ │ Max turns:    [_____] (blank = unlimited)        │ │
│ │ Auto-pin files: [+ Add file path]                │ │
│ └──────────────────────────────────────────────────┘ │
│                                                      │
│ ☑ Save as template for reuse                         │
│                                                      │
│                    [Cancel]  [Create]                 │
└──────────────────────────────────────────────────────┘
```

---

## Canvas Composition Patterns

### Pipeline: Sequential Handoff

Connect cards to pass output from one agent to the next:

```
┌──────────────┐       ┌──────────────┐       ┌──────────────┐
│  📋 Planner  │──────▶│ 🔨 Implement │──────▶│ 🔍 Reviewer  │
│              │ plan  │              │ code  │              │
│  Opus        │       │  Sonnet      │       │  Opus        │
│  Read-only   │       │  Full write  │       │  Read-only   │
└──────────────┘       └──────────────┘       └──────────────┘
```

**How handoff works:**
- User clicks "Send to next" on the Planner's output
- Or: drags a message from Planner onto the Implementer card
- Or: automatic — when Planner emits a `plan` artifact, it auto-forwards
- The receiving card gets the content as its next user message

### Fan-out: Parallel Specialists

One card's output feeds multiple specialists:

```
                       ┌──────────────┐
                  ┌───▶│ 🔍 Reviewer  │
                  │    └──────────────┘
┌──────────────┐  │    ┌──────────────┐
│  📋 Planner  │──┼───▶│ 🛡️ Security  │
│              │  │    └──────────────┘
└──────────────┘  │    ┌──────────────┐
                  └───▶│ 🧪 Test Plan │
                       └──────────────┘
```

### Human-in-the-Loop

```
┌──────────────┐           ┌──────────────┐
│  📋 Planner  │◀─────────▶│    User      │
│              │ questions  │  (answers)   │
│  Asks about  │           │              │
│  requirements│           │              │
└──────┬───────┘           └──────────────┘
       │ final plan
       ▼
┌──────────────┐
│ 🔨 Implement │
└──────────────┘
```

The Planner uses `AskUserQuestion` to clarify requirements. Once the plan is approved, the user sends it to the Implementer.

### Message Handoff Mechanism

```typescript
interface CardConnection {
  sourceCardId: string
  targetCardId: string
  handoffMode: 'manual' | 'auto-on-complete' | 'auto-on-artifact'
  transformPrompt?: string    // optional: "Implement the following plan:"
}
```

**Manual handoff:**
- User right-clicks a message → "Send to card..." → picks target card
- Or: drags message to another card on the canvas
- The message content becomes a new user message on the target card

**Auto handoff:**
- When source card completes (status → idle), its last assistant message is sent to the target
- Optional `transformPrompt` wraps the content: e.g. "Implement the following plan:\n\n{content}"
- Target card auto-starts processing

**Auto on artifact:**
- When source card produces a specific artifact type (plan, review, test results), it's forwarded
- Artifact detection via content patterns or tool outputs

---

## SDK Engine Integration

### How Agent Cards Use the SDK

Each agent card runs against the SDK engine (from the API integration plan):

```typescript
class AgentCardEngine {
  private client: Anthropic
  private messages: MessageParam[] = []
  private profile: AgentProfile
  private abortController: AbortController

  constructor(profile: AgentProfile, apiKey: string) {
    this.client = new Anthropic({ apiKey })
    this.profile = profile
  }

  async *sendMessage(userMessage: string): AsyncGenerator<CardEvent> {
    this.messages.push({ role: 'user', content: userMessage })

    const toolDefinitions = this.buildToolDefinitions()

    const stream = this.client.messages.stream({
      model: this.profile.model,
      max_tokens: 8192,
      system: this.profile.systemPrompt,
      messages: this.messages,
      tools: toolDefinitions.length > 0 ? toolDefinitions : undefined,
    })

    // Agentic loop: process stream, execute tools, repeat
    while (true) {
      const assistantMessage = yield* this.consumeStream(stream)
      this.messages.push({ role: 'assistant', content: assistantMessage.content })

      const toolUseBlocks = assistantMessage.content.filter(b => b.type === 'tool_use')
      if (toolUseBlocks.length === 0) break  // No tools → done

      const toolResults = yield* this.executeTools(toolUseBlocks)
      this.messages.push({ role: 'user', content: toolResults })

      // Continue loop — make another API call with tool results
      stream = this.client.messages.stream({
        model: this.profile.model,
        max_tokens: 8192,
        system: this.profile.systemPrompt,
        messages: this.messages,
        tools: toolDefinitions,
      })
    }
  }

  private buildToolDefinitions(): Tool[] {
    return this.profile.tools.map(name => TOOL_DEFINITIONS[name]).filter(Boolean)
  }

  private async *executeTools(blocks: ToolUseBlock[]): AsyncGenerator<CardEvent> {
    const results: ToolResultBlockParam[] = []
    for (const block of blocks) {
      if (block.name === 'AskUserQuestion') {
        // Yield to UI, wait for user response
        yield { type: 'user_question', toolUseId: block.id, ...block.input }
        const response = yield  // resumed when user responds
        results.push({ type: 'tool_result', tool_use_id: block.id, content: response })
      } else {
        // Execute tool in main process
        yield { type: 'tool_start', toolUseId: block.id, name: block.name, input: block.input }
        const result = await executeTool(block.name, block.input)
        yield { type: 'tool_result_display', toolUseId: block.id, result }
        results.push({ type: 'tool_result', tool_use_id: block.id, content: result })
      }
    }
    return results
  }
}
```

### Phased Tool Availability

As the SDK engine gains tools across phases, agent templates unlock:

| Phase | Tools Available | Templates Enabled |
|-------|----------------|-------------------|
| **1** | None + AskUserQuestion | Chat, Researcher (if WebFetch added) |
| **2** | + Read, Glob, Grep, WebFetch, WebSearch | Planner, Reviewer, Debugger (read-only), Researcher, Security Auditor, Documenter (read-only) |
| **3** | + Edit, Write, Bash | Implementer, Test Writer, Documenter (full), Full Agent |
| **4** | + MCP, Agent (sub-agents) | All templates + custom MCP-powered agents |

Templates that require unavailable tools are grayed out in the picker with a label: "Requires Phase 3 tools (Edit, Write, Bash)".

---

## CLI Card Coexistence

During the transition, both engine types coexist:

| Aspect | CLI Card | SDK Agent Card |
|--------|----------|----------------|
| Engine | Spawned `claude` process | In-process SDK client |
| Tools | All (from CLI) | Profile-defined subset |
| Auth | CLI OAuth / API key | Direct API key |
| Startup | ~2-3s (process spawn) | Instant |
| System prompt | CLI default + CLAUDE.md | User-defined per template |
| Session resume | `--resume` flag | In-memory + persist |
| MCP | CLI-managed | Orbiter-managed (Phase 4) |
| Hooks | CLI-managed | Orbiter-managed (Phase 4) |

Users choose per situation:
- Need full CLI features right now → CLI Card
- Want a lightweight specialized agent → SDK Agent Card

Eventually (Phase 3+), SDK cards reach parity and CLI cards become optional.

---

## Card Visual Differentiation

Agent cards should be visually distinct on the canvas:

```
┌─────────────────────────────────┐
│ 📋 Planner          opus  ⚙ ✕  │  ← icon + name from template
│ Read · Glob · Grep · Ask       │  ← tool pills showing capabilities
│─────────────────────────────────│
│                                 │
│  (conversation messages)        │
│                                 │
│ ┌─────────────────────────────┐ │
│ │ What testing framework does │ │  ← AskUserQuestion rendered as
│ │ this project use?           │ │     interactive widget
│ │                             │ │
│ │ ○ Jest                      │ │
│ │ ● Vitest                    │ │
│ │ ○ Mocha                     │ │
│ │ ○ Other: [___________]     │ │
│ │                   [Submit]  │ │
│ └─────────────────────────────┘ │
│                                 │
│ Message... (@ files, / commands)│
└─────────────────────────────────┘
```

**Visual cues:**
- Template icon in header (📋, 🔍, 🔨, etc.)
- Tool pills below the header showing what this card can do
- Card border color could match template category
- Status dot works the same (running/idle/error)

---

## AskUserQuestion UI

When a card uses the `AskUserQuestion` tool, render it as an interactive widget in the conversation:

### Multiple Choice
```
┌─────────────────────────────────┐
│ Which database should we use?   │
│                                 │
│ ○ PostgreSQL                    │
│ ● SQLite                        │
│ ○ MongoDB                       │
│ ○ Other: [_______________]     │
│                                 │
│                       [Submit]  │
└─────────────────────────────────┘
```

### Yes/No Confirmation
```
┌─────────────────────────────────┐
│ The plan will modify 12 files.  │
│ Should I proceed?               │
│                                 │
│     [Yes, proceed]   [No]      │
└─────────────────────────────────┘
```

### Freeform with Guidance
```
┌─────────────────────────────────┐
│ What API endpoints does this    │
│ service need to expose?         │
│                                 │
│ ┌─────────────────────────────┐ │
│ │                             │ │
│ │                             │ │
│ └─────────────────────────────┘ │
│                       [Submit]  │
└─────────────────────────────────┘
```

After the user responds, the widget collapses into a summary:
```
Q: Which database should we use?
A: SQLite
```

---

## Template Management

### Template CRUD

```typescript
interface TemplateStore {
  templates: AgentTemplate[]

  // CRUD
  createTemplate(template: Omit<AgentTemplate, 'id' | 'createdAt'>): AgentTemplate
  updateTemplate(id: string, partial: Partial<AgentTemplate>): void
  deleteTemplate(id: string): void
  duplicateTemplate(id: string): AgentTemplate  // clone + rename

  // Queries
  getBuiltIn(): AgentTemplate[]
  getCustom(): AgentTemplate[]
  getByCategory(category: string): AgentTemplate[]
  getRecent(limit: number): AgentTemplate[]    // sorted by lastUsedAt
}
```

### Template Import/Export

- **Export:** Right-click a custom template → "Export as JSON"
- **Import:** Drag a `.json` template file onto Orbiter, or use settings
- **Share:** Templates are single JSON objects — easy to share in a team

### "Save Current Card as Template"

Right-click any agent card header → "Save as Template":
- Pre-fills all fields from the current card's profile
- User names it and optionally edits before saving
- Appears in the "Custom" section of the template picker

---

## Command Palette Integration

Add to `getCommands()` in `commands.ts`:

```typescript
// ─── Agent Cards ───
commands.push({
  id: 'agent-new',
  label: 'Agent: New Card...',
  category: 'Agent',
  keywords: 'create spawn custom template',
  action: () => state.openAgentTemplatePicker(),
})

// Dynamic: one shortcut per template
const templates = templateStore.getState().templates
for (const template of templates) {
  commands.push({
    id: `agent:spawn:${template.id}`,
    label: `Agent: New ${template.name}`,
    category: 'Agent',
    keywords: `${template.category} ${template.tools.join(' ')} ${template.description || ''}`,
    action: () => state.spawnAgentCard(template),
  })
}

// Template management
commands.push({
  id: 'agent-create-template',
  label: 'Agent: Create Custom Template...',
  category: 'Agent',
  keywords: 'new template custom define',
  action: () => state.openAgentEditor(),
})
commands.push({
  id: 'agent-save-as-template',
  label: 'Agent: Save Active Card as Template',
  category: 'Agent',
  keywords: 'save template reuse',
  action: () => {
    if (state.selectedCardId) state.saveCardAsTemplate(state.selectedCardId)
  },
})
commands.push({
  id: 'agent-manage-templates',
  label: 'Agent: Manage Templates',
  category: 'Agent',
  keywords: 'edit delete templates',
  action: () => state.openTemplateManager(),
})

// Handoff
commands.push({
  id: 'agent-send-to-card',
  label: 'Agent: Send Output to Another Card...',
  category: 'Agent',
  keywords: 'handoff forward pipe send',
  action: () => state.openHandoffPicker(state.selectedCardId),
})
```

---

## Keyboard Shortcuts

| Shortcut | Action |
|----------|--------|
| `Ctrl/Cmd + Shift + A` | Open agent template picker |
| `Ctrl/Cmd + Shift + 1-9` | Spawn template by position (1=Chat, 2=Planner, etc.) |

---

## Files to Create

| File | Purpose |
|------|---------|
| `src/renderer/components/AgentCards/AgentTemplatePicker.tsx` | Template selection dialog |
| `src/renderer/components/AgentCards/AgentEditor.tsx` | Custom agent creation/edit form |
| `src/renderer/components/AgentCards/ToolSelector.tsx` | Categorized tool checkbox grid |
| `src/renderer/components/AgentCards/AskUserWidget.tsx` | Interactive question widget for cards |
| `src/renderer/components/AgentCards/HandoffPicker.tsx` | Target card selection for message forwarding |
| `src/renderer/stores/template-store.ts` | Zustand store for agent template CRUD |
| `src/main/agent-engine.ts` | SDK-based agent engine (manages API client, agentic loop) |
| `src/main/tool-executor.ts` | Tool execution dispatcher (subset of Claude Code tools) |
| `src/main/tool-definitions.ts` | Tool schemas for API (extracted from Claude Code source) |
| `resources/agent-templates.json` | Built-in template definitions |

## Files to Modify

| File | Change |
|------|--------|
| `src/renderer/components/Layout/Sidebar.tsx` | "New Agent Card" in +New menu |
| `src/renderer/stores/orbiter-store.ts` | `spawnAgentCard(template)`, `handoffMessage(sourceId, targetId, content)` |
| `src/renderer/components/Card/CardHeader.tsx` | Template icon, tool pills, "Save as Template" |
| `src/renderer/components/Card/CardBody.tsx` | Render `AskUserWidget` for question tool_use blocks |
| `src/renderer/components/Card/CardInput.tsx` | Tool indicator pills for active card |
| `src/main/ipc-handlers.ts` | Agent engine IPC: `agent:send-message`, `agent:abort`, `agent:respond-question` |
| `src/preload/index.ts` | Expose agent engine API |
| `src/shared/types.ts` | `AgentProfile`, `AgentTemplate`, agent IPC types |
| `src/renderer/components/CommandPalette/commands.ts` | Agent commands (see above) |

---

## Implementation Order

### Phase 0: Foundation (before SDK integration)

Even before direct API access, we can build the template/UI infrastructure:

1. **Agent template schema + store** — define the data model, persistence
2. **Template picker dialog** — browse and select templates
3. **Agent editor dialog** — create custom templates
4. **Template management** — save, edit, delete, duplicate, import/export

Templates initially spawn CLI cards with the template's model and system prompt passed as `--model` and `--system-prompt` flags. Tools are passed as `--allowedTools`. This gives users the template UX immediately, backed by the existing CLI engine.

### Phase 1: SDK Chat Engine (2 weeks)

5. **API key management** — secure storage, settings UI
6. **AgentCardEngine class** — SDK client, message management, streaming
7. **IPC bridge for SDK cards** — send message, receive stream events, abort
8. **Chat template works** — zero-tool cards via direct SDK

### Phase 2: Read-Only Tools (2 weeks)

9. **Tool executor** — dispatch tool_use blocks to implementations
10. **Port Read, Glob, Grep** — file system tools (pure fs + ripgrep)
11. **Port WebFetch, WebSearch** — network tools
12. **Port AskUserQuestion** — interactive widget in card UI
13. **Agentic loop** — tool_use → execute → tool_result → continue
14. **Planner, Reviewer, Researcher templates fully functional**

### Phase 3: Write Tools + Permissions (3-4 weeks)

15. **Port Edit, Write** — file mutation tools
16. **Port BashTool** — shell execution with security checks
17. **Permission system** — allow/deny/ask with Orbiter dialog UI
18. **Permission dialog component** — visual diffs, approve/deny buttons
19. **Implementer, Test Writer, Full Agent templates fully functional**

### Phase 4: Canvas Composition (2 weeks)

20. **Message handoff mechanism** — manual drag + auto-forward
21. **Connection-based data flow** — canvas edges represent handoff paths
22. **Transform prompts** — "Implement the following plan:" wrappers
23. **Pipeline execution** — Planner → Implementer → Reviewer auto-chain

### Phase 5: Advanced (3-4 weeks)

24. **MCP integration** — MCP tools available in agent profiles
25. **Agent tool (sub-agents)** — agent cards can spawn child agents
26. **Context compaction** — handle long conversations
27. **Session persistence** — save/resume SDK agent conversations

---

## Integration with Existing Plans

| Plan | Connection |
|------|-----------|
| **Settings Panel** | Agent defaults (default model, default template) in Claude section |
| **Enhancements** | Prompt Library → prompts can auto-populate agent system prompts |
| **Enhancements** | Notifications → agent completion events |
| **Enhancements** | Cost Dashboard → per-agent-type cost breakdown |
| **Enhancements** | Conversation Export → export with template metadata |
| **Tools & Hooks** | Tool browser populates the tool selector in agent editor |
| **Tools & Hooks** | MCP tools appear in the agent editor's tool list |
| **Theme System** | Agent card colors/styles follow theme tokens |
| **VS Code Compat** | Language grammars enhance code display in agent conversations |

---

## Testing Checklist

### Templates
- [ ] Built-in templates load on first launch
- [ ] Custom template create/edit/delete/duplicate works
- [ ] Template picker displays all templates with correct icons
- [ ] Spawning from template creates card with correct profile
- [ ] "Save as Template" captures current card's full configuration
- [ ] Template import/export round-trips correctly

### SDK Engine
- [ ] Chat card (no tools) streams responses correctly
- [ ] AskUserQuestion renders as interactive widget
- [ ] User response resumes the conversation correctly
- [ ] Multiple choice and freeform modes both work
- [ ] Read-only tools execute and return results
- [ ] Write tools execute with permission checks
- [ ] BashTool respects security checks
- [ ] Abort stops the current stream and tool execution
- [ ] Cost/token tracking works for SDK cards

### Canvas Composition
- [ ] Manual handoff sends message to target card
- [ ] Auto-forward triggers on card completion
- [ ] Transform prompt wraps content correctly
- [ ] Pipeline chain executes sequentially
- [ ] Fan-out sends to multiple targets
- [ ] Handoff works between SDK and CLI cards

### Coexistence
- [ ] CLI cards and SDK cards run simultaneously
- [ ] Mixed pipeline (CLI Planner → SDK Implementer) works
- [ ] Template picker shows which engine each template uses
- [ ] Switching a template's engine type works
