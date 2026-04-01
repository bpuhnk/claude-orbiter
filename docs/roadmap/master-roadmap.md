# Claude Orbiter — Master Implementation Roadmap

## Overview

This roadmap sequences all planned features into milestones with explicit dependencies, ordered so that foundational infrastructure ships first and unlocks downstream work. Each milestone is independently shippable and provides user value on its own.

**Plans referenced:**
- `docs/plans/settings-panel-plan.md`
- `docs/plans/dynamic-theme-plan.md`
- `docs/accessibility-plan.md`
- `docs/plans/enhancements-plan.md`
- `docs/plans/tools-and-hooks-plan.md`
- `docs/plans/vscode-compatibility-plan.md`
- `docs/plans/api-integration-analysis.md`
- `docs/plans/custom-agent-cards-plan.md`

---

## Dependency Graph

```
                    ┌──────────────┐
                    │  M1: Testing │
                    │  Foundation  │
                    └──────┬───────┘
                           │
                    ┌──────▼───────┐
                    │ M2: Settings │
                    │    Panel     │
                    └──────┬───────┘
                           │
              ┌────────────┼────────────┐
              │            │            │
       ┌──────▼──────┐ ┌──▼────────┐ ┌─▼──────────────┐
       │ M3: Theme   │ │ M4: Core  │ │ M5: Tools &    │
       │   System    │ │ Enhance.  │ │ Hooks Config   │
       └──────┬──────┘ └──┬────────┘ └─┬──────────────┘
              │            │            │
       ┌──────▼──────┐    │            │
       │ M6: VS Code │    │            │
       │  Compat     │    │            │
       └─────────────┘    │            │
                           │            │
                    ┌──────▼───────┐    │
                    │ M7: SDK      │    │
                    │ Engine P1-P2 │◄───┘
                    └──────┬───────┘
                           │
                    ┌──────▼───────┐
                    │ M8: Custom   │
                    │ Agent Cards  │
                    └──────┬───────┘
                           │
                    ┌──────▼───────┐
                    │ M9: SDK      │
                    │ Engine P3-P4 │
                    └──────┬───────┘
                           │
                    ┌──────▼───────┐
                    │ M10: Canvas  │
                    │ Composition  │
                    └──────┬───────┘
                           │
                    ┌──────▼───────┐
                    │ M11: Polish  │
                    │ & Release    │
                    └──────────────┘
```

---

## Milestone 1: Testing Foundation

**Why first:** Every subsequent milestone needs tests. Establishing the harness now means all new code ships with coverage.

**Duration:** 1 week

| Task | Effort | Notes |
|------|--------|-------|
| Add Vitest for unit tests | 0.5 day | Config, tsconfig paths, first test |
| Add Playwright for E2E | 1 day | Electron E2E setup, first smoke test |
| Mock strategy for Anthropic SDK | 0.5 day | Intercept SDK calls in tests |
| Mock strategy for IPC handlers | 0.5 day | Test main process handlers without Electron |
| CI pipeline (lint + typecheck + test) | 1 day | GitHub Actions workflow |
| Test utilities (factories, fixtures) | 0.5 day | Card factory, project factory, etc. |

**Deliverables:**
- `vitest.config.ts`, `playwright.config.ts`
- `.github/workflows/ci.yml`
- `src/test/` utilities directory
- At least 1 unit test and 1 E2E test passing

**Unlocks:** All subsequent milestones ship with tests.

---

## Milestone 2: Settings Panel

**Why second:** Foundation for themes, accessibility, tools config, auth config, agent defaults, and most enhancements. This is the bottleneck for the entire roadmap.

**Duration:** 2 weeks

**Plan:** `docs/plans/settings-panel-plan.md`

| Task | Effort | Depends On |
|------|--------|-----------|
| Settings types + defaults (`settings-types.ts`) | 1 day | — |
| Settings manager (main process read/write/merge) | 2 days | — |
| IPC handlers (`settings:get`, `settings:update`, `settings:reset`) | 1 day | Settings manager |
| Preload API methods | 0.5 day | IPC handlers |
| Zustand settings store (renderer) | 1 day | IPC bridge |
| Settings sidebar + content overlay | 2 days | Store |
| Appearance section (theme selector, font scale slider) | 1 day | Overlay |
| Editor section (font size, word wrap, minimap, tab size) | 1 day | Overlay |
| Terminal section (font size, cursor style, scrollback) | 1 day | Overlay |
| Claude section (default model, permission mode, auto-prompt) | 1 day | Overlay |
| Accessibility section (reduced motion, color blind, focus indicators) | 1 day | Overlay |
| Keyboard shortcuts section (read-only list) | 0.5 day | Overlay |
| Gear icon in sidebar footer | 0.5 day | Sidebar |
| Keyboard shortcut `Ctrl/Cmd + ,` | 0.5 day | App.tsx |
| Wire existing consumers (OpenProjectDialog, CreateProjectDialog, Monaco, xterm) | 1 day | Store |
| Tests | 1 day | All above |

**Deliverables:**
- Fully functional settings panel with 6 categories
- Settings persisted to OS-appropriate config directory
- Existing components read defaults from settings
- No flash of wrong settings on startup

**Unlocks:** M3 (themes), M4 (enhancements), M5 (tools config), M7 (auth config)

---

## Milestone 3: Dynamic Theme System

**Why now:** Needed for accessibility (high contrast, light mode) and VS Code compatibility. Themes are the most visible UX improvement.

**Duration:** 3 weeks

**Plan:** `docs/plans/dynamic-theme-plan.md`

### Phase 1: CSS Variables Foundation (1 week)

| Task | Effort | Depends On |
|------|--------|-----------|
| Theme engine (`theme-engine.ts`) — load JSON, set CSS vars | 2 days | — |
| Tailwind config → CSS variables (`var(--surface-card)`, etc.) | 1 day | Theme engine |
| Create `orbiter-dark.json` (extract current values) | 0.5 day | — |
| Create `orbiter-light.json` | 1 day | Token schema |
| Create `orbiter-high-contrast.json` | 1 day | Token schema |
| Flash prevention (inject theme before first paint) | 0.5 day | Theme engine |

### Phase 2: Migrate Components (1 week)

| Task | Effort | Depends On |
|------|--------|-----------|
| Migrate `styles.css` hardcoded colors → CSS vars | 1 day | Phase 1 |
| Migrate inline hex in components (TerminalCard, BrowserCard, Canvas, etc.) | 1 day | Phase 1 |
| Migrate Tailwind status classes (`bg-green-400` → `bg-status-running`) | 1 day | Phase 1 |
| Handle `text-white/XX` opacity classes (semantic tokens + `color-mix()`) | 2 days | Phase 1 |

### Phase 3: Monaco + xterm + Theme Picker (1 week)

| Task | Effort | Depends On |
|------|--------|-----------|
| `buildMonacoTheme()` from theme tokens | 1 day | Phase 1 |
| `buildXtermTheme()` from theme tokens | 0.5 day | Phase 1 |
| Live theme switching (all open editors + terminals update) | 1 day | Monaco + xterm integration |
| Theme picker in settings (grid of theme cards with previews) | 1 day | M2 settings panel |
| Custom theme loading from user directory | 1 day | Theme engine |
| Tests (visual regression, contrast checks) | 0.5 day | All above |

**Deliverables:**
- 3 built-in themes (Dark, Light, High Contrast)
- Live theme switching with no page reload
- Custom theme support (JSON files in user directory)
- No visual regression on Dark theme

**Unlocks:** M6 (VS Code theme import), accessibility high contrast

---

## Milestone 4: Core Enhancements

**Why now:** High-impact features that are independent of the SDK engine. Users get value from these regardless of the API integration timeline.

**Duration:** 4 weeks

**Plan:** `docs/plans/enhancements-plan.md`

### Week 1: Safety Net

| Task | Effort | Depends On |
|------|--------|-----------|
| Auto-save sessions (rolling backups, crash detection, recovery dialog) | 3 days | M2 (settings for interval config) |
| Undo/redo for canvas (undo stack, card delete recovery) | 2 days | — |

### Week 2: Visibility

| Task | Effort | Depends On |
|------|--------|-----------|
| Cost dashboard (aggregate from existing `costUsd`, per-project breakdown) | 2 days | — |
| Notifications panel (bell icon, toast system, event dispatch) | 3 days | — |

### Week 3: Productivity

| Task | Effort | Depends On |
|------|--------|-----------|
| Conversation export (markdown/JSON/clipboard) | 2 days | — |
| Card search + filter (extend command palette, canvas dimming) | 2 days | — |
| Model switching mid-conversation (stop + resume with new model) | 1 day | — |

### Week 4: Canvas

| Task | Effort | Depends On |
|------|--------|-----------|
| Canvas minimap (bird's-eye overlay) | 2 days | — |
| Snap-to-grid + auto-layout (tidy button) | 3 days | — |

**Deferred to later milestones:**
- Prompt library → M8 (pairs with agent templates)
- Context file pinning → M8 (pairs with custom agent profiles)
- Card linking (terminal→claude) → M10 (canvas composition)
- Git integration panel → M10 (large scope, lower priority)
- Session sharing / screenshots → M11 (polish)

**Deliverables:**
- Crash recovery via auto-save
- Undo/redo for destructive canvas operations
- Cost visibility across all cards
- Notification system for background events
- Conversation export in multiple formats
- Card search, filter, and minimap for large canvases

**Unlocks:** M8 (notifications needed for agent completion events)

---

## Milestone 5: Tools & Hooks Configuration

**Why now:** Gives users visual management of Claude Code's configuration without hand-editing JSON. Pairs with settings panel.

**Duration:** 2-3 weeks

**Plan:** `docs/plans/tools-and-hooks-plan.md`

| Task | Effort | Depends On |
|------|--------|-----------|
| Claude settings manager (read/write/merge Claude's settings files) | 3 days | — |
| IPC handlers for Claude settings | 1 day | Settings manager |
| Tool browser panel (built-in + MCP tools, toggles) | 3 days | IPC |
| Permission rule editor (visual builder, scope selector) | 3 days | Tool browser |
| Hook manager (list, enable/disable, delete) | 2 days | Claude settings manager |
| Hook editor (visual builder, event/matcher/command) | 2 days | Hook manager |
| Hook templates (8 pre-built, install to settings) | 1 day | Hook editor |
| MCP server manager (add/configure/remove) | 2 days | Claude settings manager |
| MCP server catalog (10 popular servers, pre-filled configs) | 1 day | MCP manager |
| Settings panel integration (Tools, Hooks, MCP sections) | 1 day | M2 |
| Tests | 1 day | All above |

**Deliverables:**
- Visual tool browser showing available tools per card
- Permission rules created via UI instead of JSON editing
- Hook management with templates for common patterns
- MCP server configuration with popular server catalog

**Unlocks:** M7 (tool definitions needed for SDK engine), M8 (tool selector in agent editor)

---

## Milestone 6: VS Code Compatibility

**Why now:** Themes are the highest-value VS Code import. Grammar and icon support enhance the editor cards. Builds on the theme system.

**Duration:** 2-3 weeks

**Plan:** `docs/plans/vscode-compatibility-plan.md`

### Week 1: Theme Import

| Task | Effort | Depends On |
|------|--------|-----------|
| VSIX extraction utility (ZIP → JSON) | 1 day | — |
| VS Code → Orbiter token translation layer | 2 days | M3 (theme system) |
| Monaco theme pass-through (full fidelity) | 1 day | M3 |
| Import UI in settings ("Import from VS Code...") | 1 day | M2 |

### Week 2: Language Grammars

| Task | Effort | Depends On |
|------|--------|-----------|
| TextMate grammar engine (`vscode-textmate` + `vscode-oniguruma`) | 2 days | — |
| Grammar registry (file extension → language → grammar) | 1 day | Engine |
| Bundle popular grammars (Rust, Go, Dockerfile, Terraform, etc.) | 1 day | Registry |
| Import UI for custom grammars | 1 day | M2 |

### Week 3: Icon Themes

| Task | Effort | Depends On |
|------|--------|-----------|
| Icon resolver (file/folder → icon path) | 1 day | — |
| `<FileIcon>` React component | 1 day | Resolver |
| Wire into file trees (ProjectCard, EditorCard tabs, FocusMode) | 2 days | Component |
| Import UI for icon themes | 1 day | M2 |

**Deliverables:**
- Import any VS Code theme (.vsix or JSON) with full editor color fidelity
- Syntax highlighting for 10+ additional languages out of the box
- File/folder icons from VS Code icon theme packs
- All importable from Settings panel

**Dependencies added:** `vscode-textmate`, `vscode-oniguruma`, `yauzl` (ZIP)

---

## Milestone 7: SDK Engine Phase 1-2 (Chat + Read-Only Tools)

**Why now:** All foundation infrastructure is in place. Settings, themes, tools config, and notification system are ready. This is the first step toward direct API integration.

**Duration:** 3-4 weeks

**Plan:** `docs/plans/api-integration-analysis.md`

### Week 1: Auth + Basic Engine

| Task | Effort | Depends On |
|------|--------|-----------|
| Auth manager (OAuth reader, API key, provider init) | 3 days | M2 (settings for auth config) |
| Auth settings UI (provider selector, opt-in fallback toggle) | 2 days | M2 |
| Engine interface definition (`AgentEngine` abstract) | 1 day | — |
| Implement `CliEngine` (wrap existing spawn logic) | 1 day | Interface |

### Week 2: SDK Engine Core

| Task | Effort | Depends On |
|------|--------|-----------|
| Implement `SdkEngine` (SDK client, message loop, streaming) | 3 days | Auth manager |
| Agentic loop (stream → detect tool_use → execute → tool_result → loop) | 2 days | Engine |
| IPC bridge for SDK cards (send, receive stream events, abort) | 1 day | Engine |
| Session persistence (messages.jsonl) | 1 day | Engine |

### Week 3: Read-Only Tools

| Task | Effort | Depends On |
|------|--------|-----------|
| Tool executor + definition registry | 1 day | — |
| Implement FileReadTool | 1 day | Executor |
| Implement GlobTool + bundle ripgrep | 2 days | Executor |
| Implement GrepTool | 1 day | Ripgrep |
| Implement WebFetchTool | 1 day | Executor |
| Implement AskUserQuestion (interactive widget in card) | 1 day | IPC bridge |

### Week 4: Integration + Error Handling

| Task | Effort | Depends On |
|------|--------|-----------|
| Engine fallback logic (SDK → CLI → error) | 1 day | Both engines |
| Engine preference setting (automatic / always SDK / always CLI) | 0.5 day | M2 |
| Error handling (network failure, auth expiry, tool crash) | 2 days | Engine |
| Cost tracking from SDK responses | 0.5 day | Engine |
| Tests (auth, message loop, each tool, fallback chain) | 2 days | All above |

**Deliverables:**
- SDK engine running chat cards with no tools (Phase 1)
- Read-only tools working: Read, Glob, Grep, WebFetch, AskUserQuestion (Phase 2)
- Auth via CLI OAuth or API key with opt-in fallback
- Engine preference in settings
- `CliEngine` adapter wrapping existing spawn logic (backwards compatible)

**Unlocks:** M8 (agent templates can use SDK engine)

---

## Milestone 8: Custom Agent Cards

**Why now:** SDK engine exists with read-only tools. Agent templates and the template picker can ship immediately, backed by either engine.

**Duration:** 3 weeks

**Plan:** `docs/plans/custom-agent-cards-plan.md`

### Week 1: Template System

| Task | Effort | Depends On |
|------|--------|-----------|
| Agent template schema + store (`template-store.ts`) | 1 day | — |
| Built-in templates JSON (10 templates) | 1 day | Schema |
| Template picker dialog (browse, search, spawn) | 2 days | Store |
| Agent editor dialog (create custom templates) | 2 days | Store + M5 (tool selector) |

### Week 2: Card Integration

| Task | Effort | Depends On |
|------|--------|-----------|
| Spawn agent card from template (engine selection logic) | 1 day | M7 (engine interface) |
| Card header: template icon, tool pills, engine badge | 1 day | — |
| AskUserQuestion widget (multiple choice, freeform, collapse) | 2 days | M7 (AskUserQuestion tool) |
| Tool indicator pills on card input | 0.5 day | — |
| "Save as Template" from card context menu | 0.5 day | Template store |

### Week 3: Productivity Features

| Task | Effort | Depends On |
|------|--------|-----------|
| Prompt library (saved prompts, built-in collection, save from conversation) | 3 days | — |
| Context file pinning (drag file → card, pin section in card header) | 2 days | — |
| +New menu update (New Chat, New Agent Card..., existing items) | 0.5 day | — |
| Command palette integration (template spawning, prompt sending) | 1 day | — |
| Template import/export (JSON) | 0.5 day | — |
| Tests | 1 day | All above |

**Deliverables:**
- 10 built-in agent templates (Chat through Full Agent)
- Custom template creation, editing, and sharing
- Template picker in +New menu and command palette
- Rich AskUserQuestion widgets
- Prompt library for reusable prompts
- Context file pinning per card

**Unlocks:** M9 (templates need write tools), M10 (canvas composition)

---

## Milestone 9: SDK Engine Phase 3-4 (Write Tools + Advanced)

**Why now:** Agent card system is proven with read-only tools. Now add write capabilities to enable Implementer, Test Writer, and Full Agent templates.

**Duration:** 5-6 weeks

**Plan:** `docs/plans/api-integration-analysis.md`

### Weeks 1-2: Write Tools + Permissions

| Task | Effort | Depends On |
|------|--------|-----------|
| Implement FileEditTool | 1 day | — |
| Implement FileWriteTool | 1 day | — |
| Implement BashTool (spawn + security checks) | 3 days | — |
| Permission system (allow/deny/ask per tool from agent profile) | 3 days | — |
| Permission dialog UI in Orbiter (approve/deny with diff preview) | 2 days | — |
| Tool concurrency partitioning (read parallel, write serial) | 1 day | — |
| Streaming tool executor (tools run while model streams) | 2 days | — |

### Weeks 3-4: MCP + Hooks

| Task | Effort | Depends On |
|------|--------|-----------|
| MCP client (using `@modelcontextprotocol/sdk`) | 4 days | — |
| MCP tools available in SDK engine | 1 day | MCP client |
| Hooks execution engine (shell commands on events) | 3 days | — |
| Hook events dispatched during SDK engine execution | 1 day | Hooks engine |
| Claude settings reader (read permission rules from settings files) | 1 day | M5 |

### Weeks 5-6: Context + Sub-Agents + Hardening

| Task | Effort | Depends On |
|------|--------|-----------|
| Context compaction (summarize old messages when approaching limit) | 3 days | — |
| Token counting (estimate tokens for context management) | 2 days | — |
| AgentTool (sub-agent spawning with isolated profiles) | 3 days | — |
| CLAUDE.md loader (directory walk, frontmatter parse) | 1 day | — |
| NotebookEditTool | 1 day | — |
| Error recovery (network drop, tool hang, mid-stream crash) | 2 days | — |
| Security review of BashTool execution model | 1 day | — |
| Tests (write tools, permissions, MCP, hooks, compaction) | 2 days | All above |

**Deliverables:**
- Full write tool support (Edit, Write, Bash)
- Permission dialogs with visual diffs
- MCP server tools working in SDK engine
- Hooks firing during SDK engine execution
- Context compaction for long conversations
- Sub-agent support via AgentTool
- All agent templates fully functional on SDK engine

---

## Milestone 10: Canvas Composition + Remaining Enhancements

**Why now:** Agent cards and SDK engine are mature. Now add the composition layer that makes Orbiter more than a CLI wrapper.

**Duration:** 3-4 weeks

**Plan:** `docs/plans/custom-agent-cards-plan.md` (composition sections) + `docs/plans/enhancements-plan.md` (deferred items)

### Week 1: Card Handoff

| Task | Effort | Depends On |
|------|--------|-----------|
| Manual handoff (right-click message → "Send to card...") | 2 days | M8 |
| Handoff picker dialog (select target card) | 1 day | — |
| Transform prompts ("Implement the following plan:") | 1 day | — |
| Auto-forward on card completion | 1 day | M4 (notifications) |

### Week 2: Canvas Connections as Data Flow

| Task | Effort | Depends On |
|------|--------|-----------|
| Connection-based handoff (draw edge → establishes handoff path) | 2 days | Handoff |
| Pipeline execution (Planner → Implementer → Reviewer chain) | 2 days | Connections |
| Fan-out (one card → multiple targets) | 1 day | Connections |

### Week 3-4: Remaining Enhancements

| Task | Effort | Depends On |
|------|--------|-----------|
| Card linking: terminal output → Claude card | 2 days | — |
| Git integration panel (status, stage, commit, push, pull) | 5 days | — |
| Session sharing (export/import session files) | 2 days | — |
| Canvas screenshot export (dom-to-image) | 1 day | — |

**Deliverables:**
- Visual agent pipelines on the canvas
- Drag-to-handoff between cards
- Auto-forward chains (Planner → Implementer → Reviewer)
- Git panel for project cards
- Session and screenshot export

---

## Milestone 11: Polish & Release

**Duration:** 2-3 weeks

### Accessibility Pass

| Task | Effort | Depends On |
|------|--------|-----------|
| ARIA labels on all interactive elements | 2 days | — |
| Live regions for streaming content and status changes | 1 day | — |
| Focus indicators (visible focus rings, keyboard-only mode) | 1 day | M2 (accessibility settings) |
| Click target sizes (minimum 24x24px) | 1 day | — |
| Color blind status indicators (icon + color) | 1 day | M3 (theme system) |
| Keyboard shortcut implementation (global, canvas, card) | 2 days | — |
| `prefers-reduced-motion` respect | 0.5 day | M2 |
| Screen reader testing (NVDA, VoiceOver, Orca) | 1 day | — |

### Platform Testing

| Task | Effort | Depends On |
|------|--------|-----------|
| Linux testing + fixes | 1 day | — |
| macOS testing + fixes | 1 day | — |
| Windows testing + fixes | 2 days | — |
| Auto-updater setup (electron-updater) | 2 days | — |

### Documentation

| Task | Effort | Depends On |
|------|--------|-----------|
| Update tutorial for new features | 1 day | — |
| Agent card onboarding (first-time template picker walkthrough) | 1 day | M8 |
| README update | 0.5 day | — |

---

## Timeline Summary

| Milestone | Duration | Cumulative | Key Deliverable |
|-----------|----------|-----------|----------------|
| **M1: Testing Foundation** | 1 week | 1 week | CI pipeline, test harness |
| **M2: Settings Panel** | 2 weeks | 3 weeks | Centralized settings with persistence |
| **M3: Theme System** | 3 weeks | 6 weeks | Dark, Light, High Contrast themes + custom |
| **M4: Core Enhancements** | 4 weeks | 10 weeks | Auto-save, undo, cost, notifications, export |
| **M5: Tools & Hooks Config** | 2-3 weeks | 12-13 weeks | Visual tool/hook/MCP management |
| **M6: VS Code Compatibility** | 2-3 weeks | 14-16 weeks | Theme/grammar/icon import |
| **M7: SDK Engine P1-2** | 3-4 weeks | 17-20 weeks | Chat + read-only tools via direct API |
| **M8: Custom Agent Cards** | 3 weeks | 20-23 weeks | Templates, prompt library, file pinning |
| **M9: SDK Engine P3-4** | 5-6 weeks | 25-29 weeks | Full tool parity, MCP, hooks, sub-agents |
| **M10: Canvas Composition** | 3-4 weeks | 28-33 weeks | Pipelines, handoff, git panel |
| **M11: Polish & Release** | 2-3 weeks | 30-36 weeks | Accessibility, platform testing, auto-update |

**Total estimated duration: 30-36 weeks (~7-9 months)**

---

## Parallel Work Opportunities

Some milestones have independent tracks that can run simultaneously with separate contributors:

| Track A | Track B | When |
|---------|---------|------|
| M3: Theme migration (component work) | M4: Enhancements (auto-save, notifications) | After M2 completes |
| M5: Tools & hooks config | M6: VS Code compat (grammar + icon loading) | After M2 + M3 |
| M7: SDK engine core | M8: Template system + UI | Partial overlap (M8 week 1 is independent) |
| M9: Write tools | M10: Canvas composition design | Partial overlap |

With two contributors, the timeline could compress to **~22-26 weeks (~5-6 months)**.

---

## Release Strategy

### Continuous Releases (recommended)

Ship after each milestone as an incremental update. Users get value continuously:

| Release | What Users Get |
|---------|---------------|
| After M2 | Settings panel — customizable defaults |
| After M3 | Theme switching — dark/light/high-contrast |
| After M4 | Auto-save, undo, cost tracking, notifications |
| After M5 | Visual tool/hook management |
| After M6 | VS Code themes and syntax highlighting |
| After M7 | Chat cards + read-only agent cards via SDK |
| After M8 | Custom agent templates with prompt library |
| After M9 | Full agent parity on SDK engine |
| After M10 | Agent pipelines and canvas composition |
| After M11 | Accessibility pass + auto-updater |

### Version Numbers

| Milestone Range | Version | Stage |
|----------------|---------|-------|
| Current | 0.1.x | Alpha |
| M1-M4 | 0.2.x | Alpha (infrastructure) |
| M5-M6 | 0.3.x | Beta (feature-complete CLI experience) |
| M7-M8 | 0.4.x | Beta (SDK engine + agent cards) |
| M9-M10 | 0.5.x | Beta (full SDK parity + composition) |
| M11 | 1.0.0 | Release candidate |

---

## Risk Checkpoints

Evaluate at these points whether to continue, adjust, or pivot:

### After M2 (3 weeks): Architecture Validation
- Does the settings infrastructure work cleanly?
- Is the IPC pattern scalable for the features ahead?
- **Decision:** Proceed as planned or refactor the infrastructure pattern

### After M4 (10 weeks): User Value Check
- Are the enhancements useful? Getting feedback?
- Is the app stable enough for daily use?
- **Decision:** Proceed to SDK engine or invest more in stability

### After M7 (20 weeks): SDK Engine Viability
- Does CLI OAuth token reading work reliably?
- Is the SDK engine stable enough for real use?
- Has Anthropic announced an official agent SDK?
- **Decision:** Continue to full SDK parity (M9) or keep SDK as chat-only and rely on CLI for tools

### After M9 (29 weeks): Full Parity Assessment
- Is the SDK engine as reliable as CLI cards?
- Are users actually using SDK cards over CLI cards?
- **Decision:** Invest in canvas composition (M10) or polish what exists (M11)

---

## What's NOT on this Roadmap

Explicitly deferred to post-1.0:

- **Extension marketplace** — community-hosted extension discovery/install
- **Extension code execution** — custom card types via third-party code
- **Collaborative editing** — multi-user canvas
- **Cloud sync** — settings/sessions synced across devices
- **Mobile companion** — iOS/Android app for monitoring agents
- **Voice input** — speech-to-text for message input
- **Custom keyboard shortcuts** — rebinding (v1 is read-only shortcut list)
- **Per-project settings overrides** — different defaults per project
- **Plugin system** — API for third-party integrations
