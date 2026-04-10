# Claude Orbiter

A desktop application for visual orchestration of Claude AI agents. Spawn, manage, and interconnect multiple AI agents as draggable cards on an interactive canvas — with both CLI and direct SDK engine support, alongside terminals, code editors, browser previews, and DevTools.

![Electron](https://img.shields.io/badge/Electron-35.2-47848F?logo=electron&logoColor=white)
![React](https://img.shields.io/badge/React-19.1-61DAFB?logo=react&logoColor=white)
![TypeScript](https://img.shields.io/badge/TypeScript-5.8-3178C6?logo=typescript&logoColor=white)

## Features

**Dual Engine Architecture**
- **CLI Engine** — wraps Claude Code CLI with full agentic capabilities, sub-agent tree visualization
- **SDK Engine** — direct Anthropic API access via `@anthropic-ai/sdk` with built-in tool execution
- Both engines share the same card UI, streaming renderer, and canvas workspace
- 5 auth providers: CLI OAuth, API Key, AWS Bedrock, Google Vertex AI, Azure Foundry
- First-launch setup wizard for auth configuration

**Agent Templates & Prompt Library**
- 10 built-in agent templates: Chat, Planner, Implementer, Reviewer, Debugger, Documenter, Researcher, Security Auditor, Test Writer, Full Agent
- Each template has a curated system prompt, tool set, model, and permission mode
- Custom agent editor with icon picker, tool selector, model dropdown, and system prompt
- "Save as Template" captures a running card's configuration for reuse
- 10 built-in prompts with full prompt library (search, categories, send-to-card)
- Save any conversation message as a reusable prompt

**SDK Tool Execution**
- 10 native tools: Read, Glob, Grep, Edit, Write, Bash, WebFetch, WebSearch, AskUserQuestion, Agent (sub-agents)
- Powered by Anthropic's `BetaToolRunner` — SDK-native agentic loop with streaming, iteration limits, and automatic tool dispatch
- Tool adapter layer wraps each tool's `run()` with permission checks, hooks, sandbox enforcement, and CardEvent emission
- Concurrency partitioning via shared mutex: read-only tools run in parallel, write tools run serially
- CardEventChannel bridges tool execution callbacks with the engine's AsyncGenerator yield
- Bash security classifier: safe/normal/dangerous/blocked command classification
- Atomic file writes (temp file → rename) for Edit and Write tools

**Permission System**
- 5-gate permission model: profile → read-only → security classification → session rules → mode
- Three permission modes: Default (ask), Accept Edits (auto-allow writes), Bypass (auto-allow most)
- Inline permission dialogs with diff preview, command preview, and scope editor
- "Allow Always" with configurable scope patterns (e.g., `src/**`, `npm *`)
- Dangerous commands always require explicit approval; blocked commands always denied
- AI-based auto-approve classifier (Haiku, toggleable in settings)

**Canvas Composition & Handoff**
- Manual handoff: right-click message → "Send to card" with target picker
- Auto-forward on completion or artifact detection (plans, reviews, test results)
- Pipeline visualization with expanded/collapsed step view
- Fan-out to multiple targets (max 5 concurrent, rest queued)
- Feedback loops with iteration tracking and smart exit detection
- Transform prompts per template (Planner wraps with "Implement this plan:")
- Cross-engine handoff (CLI ↔ SDK cards interoperate)

**Interactive Agent Workflows**
- AskUserQuestion tool renders interactive buttons with multiple choice + freeform input
- Planner template asks one question at a time, waits for answer before proceeding
- Inline option parsing when Claude puts A/B/C/D options in text
- Scoped write permissions (Planner auto-allowed for `plans/` directory)

**Orchestrator Card (Multi-Agent Workflows)**
- New card type for coordinating multi-phase, multi-agent workflows
- Plan handoff gated on `ExitPlanMode` — "Implement with Orchestrator" appears when any card finalizes a plan (Planner, CLI plan mode, etc.)
- **Orchestrator Brain** (Opus): internal to orchestrator card (hidden from canvas), analyzes plans via file-based discovery, produces execution strategies with parallelism and cost estimates
- Strategy review UI: phase DAG, agent manifest (models + counts), estimated cost/time; approve or reject before spending tokens
- Parallel phase execution: brain identifies phases that can run concurrently based on file ownership
- Brain-powered failure recovery: targeted fix instructions on review failure; escalation decisions (skip/pause/abort) when retries exhausted
- **Skills system**: composable prompt fragments in `resources/skills/` with `.orbiter/skills/` per-project overrides
- Graceful degradation: brain failure at any point falls back to mechanical behavior (regex parser, raw feedback, pause)
- Dev agents (Sonnet) spawned per phase; Reviewer agents (Haiku) verify each implementation
- Review verdict parsing: PASS/FAIL with automatic retry (configurable max retries)
- Cost estimation with model pricing table and heuristic token estimates
- Hybrid dashboard UI: phase list with status badges + activity log with brain-specific styling
- Spawned agents connect to Orchestrator with visual edges on canvas
- Dual engine support: brain, dev, and reviewer agents work with both SDK and CLI engines
- Workflow persistence: `.orbiter/workflows/{id}/workflow.json` with atomic writes and 2-second debounced auto-save
- Session restore enrichment: merges session layout with disk-persisted workflow state (no token cost)
- CLI context files: dev/reviewer instructions written to `.orbiter/workflows/{id}/phase-{n}.md` for CLI agents
- Session persistence: orchestrator state survives app restart
- Manual plan paste input as fallback to Planner handoff

**MCP Integration**
- Connect to MCP servers via stdio transport
- MCP tools automatically wrapped as native tool definitions
- Per-engine server lifecycle management
- Dynamic add/remove via settings

**Hooks Engine**
- 15+ hook event types: PreToolUse, PostToolUse, SessionStart/End, SubagentStart/Stop, etc.
- Reads hooks from Claude's own settings files (global + project scope)
- Shell command execution with JSON stdin/stdout, exit code handling
- PreToolUse hooks can block tool execution

**Context Management**
- CLAUDE.md loader: walks cwd→root, parses YAML frontmatter, merges into system prompt
- Proactive context compaction at 80% of context window (js-tiktoken estimation)
- Reactive compaction on API overflow errors
- Configurable compaction model (same as card or Haiku for cost savings)
- Extended thinking support with configurable token budget

**Database Cards**
- Three card types: DatabaseCard (connect + schema browser), QueryCard (tabbed SQL editor + results grid), TableCard (paginated data viewer/editor)
- Three drivers: PostgreSQL (pg), MySQL (mysql2), SQLite (better-sqlite3) with unified DriverAdapter interface
- Tabbed QueryCard — each query tab has its own Monaco editor model, AG Grid results pane, and independent execution; tabs labeled `query-1.sql`, `query-2.sql`, etc.
- Schema tree with lazy-loaded columns, context menu (Select Top 100, Run Query, Edit Table, Show Indexes, Copy Name)
- Inline data editing in TableCard with dirty row tracking, save/discard, and primary key-based UPDATE statements
- Cross-driver SQL portability: parameterized queries (`$N` for PG, `?` for MySQL/SQLite), portable SQL builders
- Query classifier: read/write/ddl/admin classification with permission enforcement matrix
- Read-only mode enforced per-connection via session settings
- Credential lifecycle: persist session (card survives restart), persist credentials (encrypted via Electron safeStorage or in-memory)
- IPv4-preferred DNS resolution for dual-stack hosts; helpful ENETUNREACH error for IPv6-only hosts (e.g. Supabase direct — use pooler URL instead)
- AG Grid Community v35 with dark theme, custom scrollbars, column separators
- 60+ tests covering query classification, SQL utilities, and permission enforcement

**Browser & DevTools Cards**
- Embedded webview for localhost dev server previews
- Viewport preset picker: 7 device presets + custom sizes + orientation toggle + save custom
- Full Chrome DevTools in a separate canvas card (Elements, Console, Network, etc.)
- Auto-retry on connection refused with server probing
- CORS-compatible for Vite, Next.js, and other dev servers

**Quick Commands**
- File-based command management (`.orbiter/commands/*.sh`)
- Play button (▶) runs command in terminal only
- Globe button (🌐) runs command in terminal + opens browser when server is ready
- URL detection with ANSI stripping, output accumulation, and server readiness probing
- `# url:` header in command files for explicit URL targeting

**Claude Agent Cards**
- Spawn multiple Claude Code CLI instances with independent sessions
- Real-time streaming with plain-text rendering during stream, markdown on complete
- Plan mode with interactive question UI
- Per-card permission modes and granular allowed tools
- Sub-agent detection — automatically creates child cards when Claude spawns agents
- Token usage and cost tracking with friendly model names (Opus 4.6, Sonnet 4.6)
- Image paste support (screenshots as base64 context)
- Code block copy button alongside "Save to Quick Commands"
- Message action buttons: Copy, Send to card, Save to file, Save as prompt
- Inline backtick highlighting in input field

**Groupable Cards (Tabbed Containers)**
- Drag compatible cards together to form tabbed GroupCard containers
- Two group categories: workspace (Project + Database + Quick Commands) and terminal (raw + CLI terminals)
- Tab bar with per-tab close and split-to-standalone actions
- Project card is always the lead tab in workspace groups — dismissing it cascades the group
- Max 5 tabs per group; group dissolves when only 1 tab remains
- Groups persist across sessions and integrate with focus mode

**Canvas Workspace**
- Drag, resize, and arrange cards freely on a ReactFlow canvas
- Visual connections between projects, agents, terminals, browsers, DevTools, database, and group cards
- Cascade close: terminal→browser→DevTools, project→everything, database→query/table cards
- SafeNode wrapper prevents hooks violations on card deletion
- Interaction-aware streaming buffer — zero re-renders during canvas drag
- Canvas decoupled from card content (only re-renders on add/remove/move)
- Smart positioning — new cards spawn adjacent to parent project
- Project dock/undock, minimap, card search & filter

**Dynamic Theme System**
- 5 built-in themes: Orbiter Dark, Orbiter Light, High Contrast, Dark (Colorblind), Light (Colorblind)
- 70+ CSS custom property tokens driving all UI colors
- Live theme switching — Monaco editor, xterm.js terminals, and all cards update instantly

**Command Palette**
- VS Code-style command palette (`Ctrl+Shift+P`)
- 90+ commands: navigation, projects, tools, agents, prompts, handoff, plan mode, filters, export
- Dynamic commands per template, per prompt, per card

**Settings Panel**
- 11 sections: Authentication, Appearance, Claude Defaults, Agents, Tools & Permissions, Hooks, MCP Servers, Editor, Terminal, Accessibility, Shortcuts
- Agents section: manage custom agent templates (edit, duplicate, delete), browse built-in templates
- SDK Engine settings: sandbox mode, permission classifier, extended thinking, compaction model

**Project Management**
- Projects store their default model — inherited by all SDK cards spawned from them
- File tree browser with context menu including "Open Preview" for markdown files
- Tab context menu: Close, Close Others, Close All, Copy Path, Open Preview/Source
- Editor with "Saved" flash indicator and markdown preview rendering
- Session persistence (cards, connections, conversations, font scales, themes, database cards with query tabs, card groups, orchestrators)
- Browsers and DevTools intentionally not persisted (servers stop on restart)
- Database cards auto-reconnect on session restore (if credentials persisted)

**Integrated Terminals**
- Ctrl+Shift+C/V for copy/paste, right-click to copy selection
- Font zoom via xterm fontSize (not CSS zoom — fixes click coordinate offset)
- URL detection with ANSI code stripping for server output parsing

**Accessibility**
- ARIA roles and landmarks, keyboard navigation, screen reader announcements
- Focus indicators, reduced motion, status indicator styles, OpenDyslexic font
- Sidebar stays usable at high zoom (`flex-shrink-0 min-w-[200px]`)

**Keyboard Shortcuts**
| Shortcut | Action |
|----------|--------|
| `Ctrl+Shift+P` | Command palette |
| `Ctrl+,` | Settings |
| `Ctrl+N` | New Claude card |
| `Ctrl+O` | Open project |
| `Ctrl+Shift+N` | Create project |
| `Ctrl+Shift+F` | Toggle focus mode |
| `Ctrl+=` / `Ctrl+-` | Zoom in / out |
| `Ctrl+0` | Reset zoom |
| `Escape` | Close overlay / exit focus mode |

## Prerequisites

- **Node.js** v18+
- **pnpm**
- **Claude Code CLI** — must be installed and available in `PATH`
  - Install: `npm install -g @anthropic-ai/claude-code`
- **ripgrep** (`rg`) — required for Glob and Grep tools in SDK cards
  - Install: `sudo apt install ripgrep` or `brew install ripgrep`
- **Anthropic API Key** (optional) — for SDK agent cards, get one from [console.anthropic.com](https://console.anthropic.com)
- **Windows only:** C++ build tools for `node-pty` native module

## Getting Started

```bash
# Clone the repo
git clone git@github.com:bpuhnk/claude-orbiter.git
cd claude-orbiter

# Install dependencies (includes native module rebuild for node-pty)
pnpm install

# Start in development mode
pnpm dev
```

On first launch, the setup wizard guides you through authentication. Choose CLI Login (Pro/Max subscribers) or enter an API key.

## Scripts

| Command | Description |
|---------|-------------|
| `pnpm dev` | Start dev server with hot reload |
| `pnpm build` | Build for production |
| `pnpm preview` | Preview production build |
| `pnpm typecheck` | Run TypeScript checks (main + renderer) |

## Architecture

```
Claude Orbiter
├── Main Process (Electron)
│   ├── claude-process.ts          — Spawns claude CLI, parses streaming JSON
│   ├── claude-process-manager.ts  — Manages multiple CLI process lifecycles
│   ├── auth-manager.ts            — 5 auth providers, secret storage, CLI OAuth reader
│   ├── engines/
│   │   ├── agent-engine.ts        — AgentEngine interface (CLI + SDK implement)
│   │   ├── sdk-engine.ts          — Direct API engine with agentic loop
│   │   ├── tools/
│   │   │   ├── tool-definition.ts — ToolDefinition, ToolContext, ToolResult interfaces
│   │   │   ├── tool-registry.ts   — Tool lookup, pool assembly
│   │   │   ├── tool-adapter.ts    — Wraps tools as BetaRunnableTool for SDK runner
│   │   │   ├── card-event-channel.ts — Push-based async iterable bridging tools ↔ engine
│   │   │   ├── permission-checker.ts — 5-gate permission model
│   │   │   ├── permission-classifier.ts — AI-based auto-approve (Haiku)
│   │   │   ├── permission-rules.ts — Session-scoped allow/deny rules
│   │   │   ├── spawn-command.ts   — Child process spawner with streaming + abort
│   │   │   └── implementations/   — Read, Glob, Grep, Edit, Write, Bash, WebFetch,
│   │   │                            WebSearch, AskUserQuestion, Agent (sub-agents)
│   │   ├── mcp/                   — MCP client, server manager, tool adapter
│   │   ├── hooks/                 — Hook executor, event types, settings loader
│   │   ├── context/               — Compaction, token counter, CLAUDE.md loader
│   │   └── sandbox/               — Path restrictions (disabled/permissive/strict)
│   ├── skills/skill-loader.ts     — Composable skill loading with project overrides
│   ├── workflow-manager.ts        — Workflow CRUD (.orbiter/workflows/) with atomic writes
│   ├── terminal-manager.ts        — PTY management via node-pty
│   ├── file-server.ts             — HTTP static file server
│   ├── settings-manager.ts        — Orbiter settings with deep merge
│   ├── claude-settings-manager.ts — Claude Code settings (3 scopes)
│   ├── database/
│   │   ├── connection-manager.ts  — Connection pool, credential lifecycle, permission enforcement
│   │   ├── driver-adapter.ts      — DriverAdapter interface + factory (PG, MySQL, SQLite)
│   │   ├── drivers/               — postgresql.ts, mysql.ts, sqlite.ts
│   │   ├── query-classifier.ts    — SQL statement classification (read/write/ddl/admin)
│   │   └── ipc-handlers.ts        — db:* IPC handlers with input validation
│   ├── auto-save-manager.ts       — Timer, rolling backups, crash recovery
│   └── ipc-handlers.ts            — 70+ IPC channel handlers
│
├── Shared
│   ├── types.ts                   — OrbiterAPI, CardEvent, SessionData interfaces
│   ├── database-types.ts          — DatabaseConfig, QueryTab, SchemaInfo, ColumnInfo, QueryResult
│   └── sql-utils.ts               — Portable SQL builders (quoteIdent, buildPagedSelect, buildUpdateStatement)
│
├── Preload
│   └── index.ts                   — contextBridge API (SDK, auth, templates, prompts, DevTools, db)
│
└── Renderer (React + Zustand)
    ├── stores/
    │   ├── orbiter-store.ts       — Store composition from slices
    │   ├── orbiter-store-types.ts — Unified type definitions for all slices
    │   ├── card-registry.ts       — Dynamic card type registration (node types, drag handles, group categories)
    │   ├── slices/                — Domain-specific Zustand slices
    │   │   ├── card-slice.ts      — Claude card state, streaming, SDK/CLI lifecycle
    │   │   ├── project-slice.ts   — Project CRUD, spawn, quick commands
    │   │   ├── terminal-slice.ts  — Terminal PTY state
    │   │   ├── editor-slice.ts    — Editor card state
    │   │   ├── browser-slice.ts   — Browser card state
    │   │   ├── database-slice.ts  — Database/Query/Table card state
    │   │   ├── group-slice.ts     — Tabbed card group containers
    │   │   ├── orchestrator-slice.ts — Orchestrator card, workflow engine, agent spawning
    │   │   ├── connection-slice.ts — Edge connections between cards
    │   │   ├── canvas-slice.ts    — Viewport, zoom, minimap, filter
    │   │   ├── focus-mode-slice.ts — Focus mode state
    │   │   ├── session-slice.ts   — Session save/restore
    │   │   └── tutorial-slice.ts  — Interactive tutorial state
    │   ├── lib/                   — Store utilities (non-slice)
    │   │   ├── streaming-buffer.ts — Batched streaming text flush
    │   │   ├── ipc-init.ts        — IPC listener setup, auto-save subscriber
    │   │   ├── event-processor.ts — Claude event → store action mapping
    │   │   ├── graph-utils.ts     — Connection graph traversal
    │   │   ├── position.ts        — Card positioning helpers
    │   │   ├── file-detection.ts  — File path extraction from messages
    │   │   ├── workflow-engine.ts  — Plan parsing, prompt building, review verdict parsing
    │   │   ├── orchestrator-watcher.ts — Card completion callback registry
    │   │   ├── orchestrator-llm.ts — Orchestrator brain (dual SDK/CLI), decision point functions
    │   │   └── cost-estimator.ts   — Model pricing table, cost/time estimation
    │   ├── settings-store.ts      — Persistent user preferences
    │   ├── template-store.ts      — Agent template CRUD + persistence
    │   ├── prompt-store.ts        — Prompt library CRUD + persistence
    │   └── pipeline-store.ts      — Handoff connections, queuing, fan-out, feedback loops
    ├── components/
    │   ├── Card/                  — ClaudeCard, ProjectCard, TerminalCard, EditorCard,
    │   │                            BrowserCard, DevToolsCard, DatabaseCard, QueryCard,
    │   │                            TableCard, GroupCard, OrchestratorCard, PhaseRow, StrategyReview,
    │   │                            GroupContext, DataGrid, SchemaTree, SafeNode wrapper,
    │   │                            PermissionDialog, AskUserWidget, PipelineIndicator,
    │   │                            QueueIndicator, HandoffContextMenu
    │   ├── AgentCards/            — AgentTemplatePicker, AgentEditor, ToolSelector
    │   ├── PromptLibrary/         — PromptLibrary, PromptEditor
    │   ├── Canvas/                — HandoffEdge, HandoffSetupDialog
    │   ├── Layout/                — Canvas, Sidebar, FocusMode, StatusBar
    │   ├── Settings/              — 11 settings sections including Authentication, Agents
    │   ├── SetupWizard.tsx        — First-launch auth configuration
    │   └── ...                    — FileTree, CommandPalette, Tutorial, CostDashboard
    └── hooks/                     — useMonacoEditor, useTerminal, useResizable
```

**Data flow (CLI):** User → Zustand → IPC → `claude -p "msg" --output-format stream-json --resume` → StreamParser → events → store → React

**Data flow (SDK):** User → Zustand → IPC → SdkEngine.sendMessage() → Anthropic API stream → tool execution loop → CardEvent yields → IPC → store → React

## Tech Stack

| Category | Technology |
|----------|-----------|
| Framework | Electron 35, React 19, TypeScript 5.8 |
| Canvas | @xyflow/react 12 |
| Editor | Monaco Editor 0.55 |
| Terminal | xterm.js 5.5, node-pty 1.0 |
| AI SDK | @anthropic-ai/sdk 0.82 |
| MCP | @modelcontextprotocol/sdk 1.29 |
| Data Grid | AG Grid Community 35 |
| Database | pg (PostgreSQL), mysql2 (MySQL), better-sqlite3 (SQLite) |
| Tokenizer | js-tiktoken 1.0 |
| State | Zustand 5 |
| Styling | Tailwind CSS 3 |
| Markdown | react-markdown, remark-gfm, rehype-highlight |
| Build | electron-vite 3, Vite 6 |

## Performance

- **Streaming** — plain `<pre>` during active streaming, ReactMarkdown only on completion. Zero markdown parsing overhead during stream.
- **Interaction-aware buffer** — streaming text flushes pause during pointer-down (canvas drag, resize). Buffer flushes in one batch on pointer-up. Canvas stays at 60fps.
- **Canvas decoupled** — `useCardLayouts` hook only tracks card IDs/positions. Streaming text, messages, and status changes don't trigger canvas re-renders.
- **SafeNode wrapper** — prevents React hooks violations when cards are deleted mid-render.
- Comfortable with **15-25 mixed cards** on canvas; **50+** with heavy use of dock/collapse.

## License

PolyForm Noncommercial 1.0.0 — see [LICENSE](LICENSE)
