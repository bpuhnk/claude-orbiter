# Claude Orbiter

A desktop application for visual orchestration of Claude Code CLI instances. Spawn, manage, and interconnect multiple Claude agents as draggable cards on an interactive canvas — alongside terminals, code editors, and file browsers.

![Electron](https://img.shields.io/badge/Electron-35.2-47848F?logo=electron&logoColor=white)
![React](https://img.shields.io/badge/React-19.1-61DAFB?logo=react&logoColor=white)
![TypeScript](https://img.shields.io/badge/TypeScript-5.8-3178C6?logo=typescript&logoColor=white)

## Features

**Claude Agent Cards**
- Spawn multiple Claude Code CLI instances with independent sessions
- Real-time streaming of responses with markdown rendering (10fps throttled for performance)
- Plan mode (`--permission-mode plan`) with interactive question UI
- Per-card permission modes (Default / Accept Edits / Bypass) and granular allowed tools
- Sub-agent detection — automatically creates child cards when Claude spawns agents
- Token usage and cost tracking per session with cost dashboard
- **Pinned files** — pin up to 10 files to a card; contents are prepended to every message automatically
- Thinking indicator with elapsed timer, rate limit handling with retry countdown
- Session resume across app restarts

**Canvas Workspace**
- Drag, resize, and arrange cards freely on a ReactFlow canvas
- Visual connections between projects, agents, terminals, and editors
- Zoom-to-fit individual cards or the full workspace (`F` key)
- Collapse/expand cards to manage screen space
- Smart positioning — new projects spawn adjacent to existing content
- **Project dock/undock** — collapse all child cards into a compact summary card, drag it around, then undock to restore children at their relative positions
- **Minimap** — color-coded bird's-eye view of all nodes (pannable, zoomable)
- **Card search & filter** — filter canvas by status (running/idle/error), project, or model; non-matching cards dim to 20% opacity
- **"Go to" navigation** — jump to any card from the command palette

**Dynamic Theme System**
- 5 built-in themes: Orbiter Dark, Orbiter Light, High Contrast, Dark (Colorblind), Light (Colorblind)
- 70+ CSS custom property tokens driving all UI colors
- Live theme switching — Monaco editor, xterm.js terminals, and all cards update instantly
- Colorblind-safe themes using the Okabe-Ito palette for status indicators
- Theme-aware terminal chrome with scoped CSS variable overrides

**Command Palette**
- VS Code-style command palette (`Ctrl+Shift+P` / `Cmd+Shift+P`)
- 70+ commands across categories: navigation, projects, tools, hooks, MCP, export, filters
- Fuzzy-match search with scoring and category grouping
- Dynamic commands: per-card navigation, per-project filters, per-model switching
- Keyboard navigation with arrow keys and Enter to execute

**Settings Panel**
- VS Code-inspired flat-list settings UI (`Ctrl+,` / `Cmd+,`)
- Categorized sections: Appearance, Editor, Terminal, Claude Defaults, Tools & Permissions, Hooks, MCP Servers, Accessibility, Shortcuts
- Live search/filter across all settings
- Settings persist to `settings.json`, separate from session data
- **CLAUDE.md template management** — create, edit, delete, and set a default template for new projects
- **"Show Raw JSON"** toggle on Tools/Hooks/MCP sections for forward-compatibility

**Accessibility**
- ARIA roles and landmarks throughout (tree, toolbar, live regions)
- Full keyboard navigation for sidebar, file tree, command palette, and settings
- Configurable focus indicators (keyboard-only or always visible)
- Reduced motion setting (on / off / follow OS `prefers-reduced-motion`)
- Status indicator styles: color-only, color + icon, or color + label
- OpenDyslexic font toggle for the application UI
- Screen reader announcements via ARIA live regions

**Tools & Permissions Management**
- Visual tool browser with built-in and MCP tools listed with descriptions and categories
- Toggle individual tools on/off per card (pre-approve for automatic execution)
- Bypass mode shows all tools as checked and disabled with explanatory note
- Visual permission rule editor: allow/deny/ask actions, tool + pattern selectors, scope badges
- Rules saved to Claude Code's own settings files (user, project, or local scope)

**Hook Management**
- Visual hook builder with event dropdown (grouped by category), matcher, command/HTTP type
- 8 pre-built hook templates (lint on save, format on write, block force push, etc.)
- Per-hook scope badges (user/project/local) with edit/remove
- "Disable all hooks" toggle
- Claude CLI environment variables (`$CLAUDE_TOOL_NAME`, `$CLAUDE_FILE_PATH`) as autocomplete suggestions

**MCP Server Management**
- Server list with status dots (green=running, red=error, gray=unknown)
- Add/configure server dialog: stdio or HTTP, comma-separated args, masked environment variables
- Catalog of 10 popular MCP servers with pinned versions and one-click install
- Scope warning when adding secrets to project scope (may be committed to git)
- Environment variables auto-saved to local scope (gitignored)

**Cost Dashboard**
- Session total with breakdown by project (with per-card detail) and by model (with percentage bars)
- Token usage grid: input, output, cache read, cache write
- Opens via command palette (`View: Cost Dashboard`)

**Conversation Export**
- Export as Markdown (with model, date, cost, tool details) or JSON
- Copy conversation to clipboard
- Configurable: include/exclude thinking blocks and tool use details

**Context File Pinning**
- Pin up to 10 files to a Claude card — contents are re-read and prepended to every message
- Click pinned file to open in editor, click ✕ to unpin
- Persisted across sessions

**Auto-Save Sessions**
- Auto-saves every 60 seconds, on window blur, on visibility change, and before quit
- Rolling backups (autosave, autosave-1, autosave-2)
- Timestamp-based crash recovery — recovery banner on startup if auto-save is newer than last manual save

**Per-Card Font Scaling**
- A−/A+ zoom controls on every card header
- Global font scale slider in settings (0.5×–2×)
- Zoom CSS property with dimension compensation so cards don't grow

**Project Creation Dialog**
- Template selection: Empty, React, Next.js, Node.js, Python
- Package manager picker (npm / yarn / pnpm)
- Model and permission mode selectors with defaults from settings
- CLAUDE.md template injection from saved templates
- Git init and terminal spawn toggles
- Initial prompt field
- Directory collision detection with "Open existing" option

**Integrated Terminals**
- Regular shell terminals (bash/zsh) with configurable default shell
- Claude-powered terminals for direct CLI interaction
- Scrollback persistence across sessions
- Auto-detects localhost URLs and opens a browser card
- Configurable cursor style, font size, and scrollback limit

**Code Editor**
- Monaco Editor with syntax highlighting for 30+ languages
- Multi-tab editing with dirty state tracking
- Image viewer with zoom/pan for PNG, JPG, SVG, etc.
- Git diff viewing
- Configurable font size, font family, tab size, word wrap, and minimap

**Browser Preview**
- Embedded webview for previewing localhost dev servers
- URL bar with back/forward/refresh navigation
- Built-in file server for serving static HTML files
- Auto-opens when a terminal prints a localhost URL

**Project Management**
- File tree browser with search filter and context menu (create, rename, delete)
- Dotfiles toggle to show/hide hidden files
- File watching for live updates
- Quick commands panel with named commands, inline editing, and multi-line support
- Dismiss projects with full cleanup of child resources
- Dock/undock buttons in sidebar per project and "Dock All" toggle

**Focus Mode**
- Distraction-free split view: editor on top, terminal/agent on bottom
- File tabs synced from project editors
- Collapsible and resizable bottom panel

**Interactive Tutorial**
- Welcome modal on first launch with guided walkthrough option
- 17-step tour covering all card types, connections, and focus mode
- Spotlight overlay highlights each UI element with positioned tooltips
- Creates realistic mock cards so you see exactly what real usage looks like
- Replayable from the sidebar at any time

**Session Persistence**
- Full workspace state saved automatically (cards, positions, connections, conversations)
- Named sessions with save/load/delete
- Auto-save with rolling backups and crash recovery
- Settings persisted separately from session data

**Keyboard Shortcuts**
| Shortcut | Action |
|----------|--------|
| `Ctrl+Shift+P` | Command palette |
| `Ctrl+,` | Settings |
| `Ctrl+N` | New project |
| `Ctrl+O` | Open project |
| `Ctrl+Shift+N` | New Claude card |
| `Ctrl+Shift+F` | New terminal |
| `Ctrl+=` / `Ctrl+-` | Zoom in / out |
| `Ctrl+0` | Reset zoom |
| `F` | Zoom to fit |
| `Escape` | Close overlay / exit focus mode |

## Prerequisites

- **Node.js** v18+
- **pnpm**
- **Claude Code CLI** — must be installed and available in `PATH`
  - Install: `npm install -g @anthropic-ai/claude-code`
- **Windows only:** C++ build tools are required for the `node-pty` native module. Install one of:
  - `npm install -g windows-build-tools` (from an admin PowerShell), or
  - The "Desktop development with C++" workload from [Visual Studio Build Tools](https://visualstudio.microsoft.com/visual-cpp-build-tools/)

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
│   ├── claude-process.ts        — Spawns claude CLI, parses streaming JSON
│   ├── claude-process-manager.ts — Manages multiple process lifecycles
│   ├── sub-agent-detector.ts    — Detects Agent tool use and task events
│   ├── stream-parser.ts         — Parses newline-delimited JSON from CLI
│   ├── terminal-manager.ts      — PTY management via node-pty
│   ├── file-server.ts           — HTTP static file server for browser preview
│   ├── settings-manager.ts      — Read/write Orbiter settings.json with defaults
│   ├── claude-settings-manager.ts — Read/write Claude Code's settings files (3 scopes)
│   ├── auto-save-manager.ts     — Timer, rolling backups, crash recovery
│   ├── session-manager.ts       — Workspace save/load
│   └── ipc-handlers.ts          — IPC channel registration
│
├── Preload
│   └── index.ts                 — contextBridge API exposed to renderer
│
└── Renderer (React + Zustand)
    ├── stores/
    │   ├── orbiter-store.ts     — Workspace state (cards, projects, dock, focus, themes, filters)
    │   ├── settings-store.ts    — Persistent user preferences (AppSettings)
    │   └── claude-settings-store.ts — Claude Code settings (tools, hooks, MCP, permissions)
    ├── lib/
    │   ├── theme-engine.ts      — 5 themes, 70+ CSS tokens, Monaco/xterm builders
    │   ├── constants.ts         — Model list, permission modes
    │   ├── project-templates.ts — Project scaffolding templates
    │   ├── monaco-setup.ts      — Dynamic Monaco theme integration
    │   └── conversation-export.ts — Markdown/JSON export with configurable options
    ├── components/
    │   ├── Card/                — ClaudeCard, ProjectCard, TerminalCard, EditorCard, BrowserCard, PinnedFiles, FontScaleControl
    │   ├── Layout/              — Canvas (with MiniMap + filter bar), Sidebar, FocusMode, StatusBar
    │   ├── FileTree/            — File browser with context menu
    │   ├── CommandPalette/      — VS Code-style command palette with fuzzy search (70+ commands)
    │   ├── Settings/            — Settings panel with 9 sections and shared controls
    │   ├── ToolBrowser/         — Tool browser, permission rule editor
    │   ├── Hooks/               — Hook manager, editor, templates
    │   ├── McpManager/          — MCP server manager, editor, catalog
    │   ├── CostDashboard.tsx    — Aggregate cost/token dashboard
    │   ├── StatusIndicator.tsx  — Accessible status dots (color/icon/label modes)
    │   ├── CreateProjectDialog.tsx — Full project creation wizard
    │   └── Tutorial/            — WelcomeModal, TutorialOverlay, step definitions
    └── hooks/                   — useMonacoEditor, useTerminal, useResizable
```

**Data flow:** User action → Zustand store → IPC to main process → `claude -p "msg" --output-format stream-json --resume <sessionId>` → StreamParser → events back to renderer via IPC → store update → React re-render.

Each message spawns a fresh CLI process with `--resume` to continue the session. This gives clean turn boundaries and per-turn flag control (e.g., toggling plan mode).

## Tech Stack

| Category | Technology |
|----------|-----------|
| Framework | Electron 35, React 19, TypeScript 5.8 |
| Canvas | @xyflow/react 12 |
| Editor | Monaco Editor 0.55 |
| Terminal | xterm.js 5.5, node-pty 1.0 |
| State | Zustand 5 |
| Styling | Tailwind CSS 3 |
| Markdown | react-markdown, remark-gfm, rehype-highlight |
| Build | electron-vite 3, Vite 6 |
| File Watch | chokidar 5 |

## Performance

- **Streaming throttle** — Claude response deltas are buffered and flushed at ~10fps (100ms intervals) instead of per-chunk, reducing React re-renders by 50-70% during active streaming. Multiple concurrent cards benefit from a single batched state update.
- **Dock system** — docked project children use ReactFlow's `hidden` property, completely removed from the render tree.
- **Collapsed cards** — minimal DOM footprint (header only), no terminal/editor/conversation rendering.
- Comfortable with **15-25 mixed cards** on canvas; **50+** with heavy use of dock/collapse.

## License

PolyForm Noncommercial 1.0.0 — see [LICENSE](LICENSE)
