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

The Orchestrator Card coordinates multi-phase software projects by decomposing a plan into parallel workstreams, spawning developer and reviewer agents for each phase, and managing the full lifecycle — retries, failure recovery, and completion summaries — without manual intervention after strategy approval.

*Workflow lifecycle:*

1. **Plan** — A Planner card (or any card using plan mode) finalizes a plan via `ExitPlanMode`. An "Implement with Orchestrator" button appears on the card.
2. **Analyze** — Clicking "Implement" creates an Orchestrator and spawns a hidden **Brain agent** (Opus). The Brain reads the plan, explores the codebase with Glob/Grep/Read, and produces an `ExecutionStrategy` — a JSON structure defining phases, file ownership, dependency graph, parallel groups, and token estimates.
3. **Review Strategy** — The strategy renders as an interactive review: a phase DAG showing parallel groups, an agent manifest (model + count for brain/dev/reviewer), and estimated cost and time. The user approves or rejects before any dev tokens are spent.
4. **Execute** — On approval, the Orchestrator becomes visible on canvas with an edge from the planner. It spawns Dev agents (Sonnet) for each ready phase in parallel, respecting the dependency graph. Phases in the same parallel group run concurrently; phases with dependencies wait.
5. **Review** — Each completed dev phase triggers a Reviewer agent (Haiku) that reads the modified files and issues a `VERDICT: PASS` or `VERDICT: FAIL`. Passing phases are marked done. Failing phases enter the retry loop.
6. **Retry** — On failure, the Brain generates targeted fix instructions based on the reviewer's feedback and the current file state. The dev agent receives these and retries. The reviewer then re-reviews. This repeats up to `maxRetries` (default 2).
7. **Escalation** — When retries are exhausted, the Brain decides: `skip` the phase (non-critical), `pause` for human intervention, or `abort` the workflow. This prevents silent failures from cascading.
8. **Complete** — When all phases finish, the Brain generates a workflow summary with key changes and recommendations. The Orchestrator card collapses the phase list and shows the summary.

*Three-tier agent architecture:*

| Agent | Model | Role | Tools |
|-------|-------|------|-------|
| Brain | Opus | Coordinator — analyzes plans, generates strategies, produces fix instructions, handles escalation | Read, Glob, Grep |
| Dev | Sonnet | Implementer — writes code for a single phase | Read, Edit, Write, Bash, Glob, Grep |
| Reviewer | Haiku | Verifier — reviews implementation against requirements, issues PASS/FAIL verdict | Read, Glob, Grep |

The Brain is an internal card hidden from canvas — its activity renders as an overlay on the planner card during analysis, and as entries in the Orchestrator's activity log during execution. Dev and reviewer agents appear as collapsed cards on canvas, connected to the Orchestrator with visual edges.

*Key design principles:*

- **Cost gate** — No dev/reviewer tokens are spent until the user explicitly approves the strategy. The strategy review shows estimated cost (model pricing table with per-phase breakdown) and time (based on parallel group structure).
- **File ownership** — The Brain ensures no two concurrent phases modify the same files, preventing merge conflicts between parallel dev agents.
- **Graceful degradation** — If the Brain fails at any decision point (plan analysis, fix generation, escalation), the system falls back to mechanical behavior: regex-based plan parsing, raw reviewer feedback as retry instructions, or pausing for human input.
- **Dual engine** — Brain, dev, and reviewer agents work with both SDK and CLI engines. CLI agents receive their instructions via context files written to `.orbiter/workflows/{id}/phase-{n}.md`; SDK agents receive prompts directly.
- **Persistence** — Workflow state is saved to `.orbiter/workflows/{id}/workflow.json` with atomic writes and 2-second debounced auto-save. Session restore merges the canvas layout with disk-persisted workflow data, so orchestrator state survives app restarts without re-running the brain.

*Skills system:*

The Orchestrator's prompts are driven by composable skill files — markdown documents with YAML frontmatter stored in `resources/skills/`. Projects can override any skill by placing a same-named file in `.orbiter/skills/`. Skills include the brain's system prompt, plan ingestion instructions, fix generation format, escalation protocol, and summary template.

*Additional capabilities:*
- Manual plan paste: create an Orchestrator directly from the command palette and paste a plan as fallback to the Planner handoff
- Activity log with brain-specific styling (purple entries for brain decisions)
- Phase rows expandable to show description, success criteria, file list, dev/reviewer output summaries, and zoom-to-agent buttons
- Canvas filtering hides brain cards and pre-approval orchestrators from the workspace

*Resilience:*
- **Agent crash detection** — `notifyCardError` detects non-zero CLI exits and SDK error status, preventing phases from staying stuck at `dev-running` forever
- **Model escalation** — On agent crash, automatically escalates model tier (Haiku → Sonnet → Opus) and spawns a fresh card
- **Poison pill guard** — Repeated crashes on the same phase skip escalation and mark error immediately (prevents burning money on data/environment issues)
- **Brain session recovery** — If the brain's CLI session becomes poisoned (e.g., corrupt image in conversation history), `resetBrain()` destroys the old session and creates a fresh brain instance
- **Brain tool restriction** — Brain uses `--tools Read,Glob,Grep` (not `--allowedTools`) to prevent permission deadlocks on non-interactive cards
- **Error visibility** — Red error banner on OrchestratorCard displays the last error prominently, not buried in collapsed activity logs
- **Concurrent-safe brain invocation** — `orchestrator-watcher` supports multiple waiters per card, and `brain-factory` serializes `invoke()` calls per-brain so parallel phases failing review simultaneously can't deadlock on a shared brain card

*Known limitations (to revisit):*
- Poison pill detection relies on activity log string matching (`'crashed'`, `'crashed/OOM'`) — if message wording changes, the guard silently stops working. Planned fix: add structured `isCrash` field to log entries.
- Model escalation chain is hardcoded to current model name substrings (`haiku`/`sonnet`/`opus`). Will need updating when model naming conventions change. Planned fix: model tier map or config-driven tiers.
- Snapshot diffs match files by basename only — two files with the same name in different directories could match the wrong snapshot. Planned fix: store snapshots with relative paths.
- `resetBrain()` has a theoretical race condition if two concurrent error handlers fire for the same orchestrator. In practice, the sequential phase flow prevents this. Planned fix: per-orchestrator mutex.

**Markdown Export (Obsidian Integration)**
- Export agent runs and orchestrations as structured markdown files with YAML frontmatter
- Universal schema: `source: orbiter`, `orbiter-project`, `orbiter-parent`, `orbiter-node-type`, `orbiter-run-id`, cost/token fields
- Hierarchical folder structure: orchestrations export into dated subfolders (`2026-04-14-bug-fixes-and-ux/`), standalone cards remain flat
- Role-aware filenames: `_orchestrator.md`, `_brain.md`, `p0-fix-images-dev.md`, `p0-fix-images-review.md`, with retry (`-retry1`) and fan-out (`-a1`, `-a2`) suffixes
- Wiki-links use structured filenames for Obsidian graph view readability
- Three-tier file diffs: git diff → snapshot diff → files-touched-only
- Execution history derived from conversation messages (tool use, file edits, bash commands, errors)
- Auto-generated `orbiter-schema.md` with Dataview query examples
- Manage Exports UI: list, delete, and browse exported files per project
- Compatible with Obsidian, Logseq, or any markdown-based knowledge base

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
- SDK cards re-create their engine on first message after restore, with prior conversation context prepended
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
