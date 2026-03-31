# Claude Orbiter

A desktop application for visual orchestration of Claude Code CLI instances. Spawn, manage, and interconnect multiple Claude agents as draggable cards on an interactive canvas — alongside terminals, code editors, and file browsers.

![Electron](https://img.shields.io/badge/Electron-35.2-47848F?logo=electron&logoColor=white)
![React](https://img.shields.io/badge/React-19.1-61DAFB?logo=react&logoColor=white)
![TypeScript](https://img.shields.io/badge/TypeScript-5.8-3178C6?logo=typescript&logoColor=white)

## Features

**Claude Agent Cards**
- Spawn multiple Claude Code CLI instances with independent sessions
- Real-time streaming of responses with markdown rendering
- Plan mode (`--permission-mode plan`) with interactive question UI
- Per-card permission modes (Default / Accept Edits / Bypass) and granular allowed tools
- Sub-agent detection — automatically creates child cards when Claude spawns agents
- Token usage and cost tracking per session
- Thinking indicator with elapsed timer, rate limit handling with retry countdown
- Session resume across app restarts

**Canvas Workspace**
- Drag, resize, and arrange cards freely on a ReactFlow canvas
- Visual connections between projects, agents, terminals, and editors
- Zoom-to-fit individual cards or the full workspace (`F` key)
- Collapse/expand cards to manage screen space
- Smart positioning — new projects spawn adjacent to existing content

**Integrated Terminals**
- Regular shell terminals (bash/zsh)
- Claude-powered terminals for direct CLI interaction
- Scrollback persistence across sessions
- Auto-detects localhost URLs and opens a browser card

**Code Editor**
- Monaco Editor with syntax highlighting for 30+ languages
- Multi-tab editing with dirty state tracking
- Image viewer with zoom/pan for PNG, JPG, SVG, etc.
- Git diff viewing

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
│   ├── claude-process.ts       — Spawns claude CLI, parses streaming JSON
│   ├── claude-process-manager.ts — Manages multiple process lifecycles
│   ├── sub-agent-detector.ts   — Detects Agent tool use and task events
│   ├── stream-parser.ts        — Parses newline-delimited JSON from CLI
│   ├── terminal-manager.ts     — PTY management via node-pty
│   ├── file-server.ts          — Express server for local file preview
│   ├── session-manager.ts      — Workspace save/load
│   └── ipc-handlers.ts         — IPC channel registration
│
├── Preload
│   └── index.ts                — contextBridge API exposed to renderer
│
└── Renderer (React + Zustand)
    ├── stores/orbiter-store.ts — Central state (cards, projects, terminals, editors, browsers)
    ├── components/
    │   ├── Card/               — ClaudeCard, ProjectCard, TerminalCard, EditorCard, BrowserCard
    │   ├── Layout/             — Canvas, Sidebar, FocusMode
    │   ├── FileTree/           — File browser with context menu
    │   └── Tutorial/           — WelcomeModal, TutorialOverlay, step definitions, mock data
    └── hooks/                  — useMonacoEditor, useTerminal, useResizable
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

## License

MIT
