# Enhancements Plan — Claude Orbiter

## Overview

This plan covers feature enhancements across six areas: Claude/AI, canvas/workflow, developer experience, collaboration, reliability, and quality-of-life. Each section is self-contained and can be implemented independently.

### Command Palette as the Integration Backbone

The existing command palette (`Ctrl/Cmd+Shift+P` or `Ctrl/Cmd+K`) is the primary integration point for all enhancements. Commands are registered in `src/renderer/components/CommandPalette/commands.ts` via the `getCommands()` function, which dynamically builds the command list from current app state each time the palette opens.

**Registration pattern:** Each feature adds commands under a new `// ─── Section ───` comment block in `getCommands()`. Static commands are pushed directly; dynamic commands (per-project, per-card, per-prompt) loop over state and push one command per item — the same pattern used by existing focus mode and dock/undock commands.

**Cost data note:** All cost/token tracking relies on the Claude CLI's `total_cost_usd` field in `CLIResultEvent`, already stored per card as `CardState.costUsd`. No pricing tables or per-token calculation is needed on Orbiter's side — the dashboard just aggregates existing values.

### Complete Command Registry by Feature

| Feature | Commands | Type |
|---------|----------|------|
| Auto-Save | `Session: Force Auto-Save`, `Session: Restore Auto-Save` | Static |
| Cost Dashboard | `View: Cost Dashboard`, `View: Toggle Cost in Sidebar` | Static |
| Prompt Library | `Prompt: Open Library`, `Prompt: New Prompt`, plus per-saved-prompt: `Prompt: Send "{name}"` | Static + Dynamic |
| Context Pinning | `Context: Pin File...`, `Context: Unpin All from Active Card`, `Context: Show Pinned Files` | Static |
| Model Switching | Per-model: `Model: Switch to Sonnet 4.6`, `Model: Switch to Opus 4.6`, `Model: Switch to Haiku 4.5` | Dynamic (from `CLAUDE_MODELS`) |
| Conversation Export | `Export: Conversation as Markdown`, `Export: Conversation as JSON`, `Export: Copy Conversation to Clipboard` | Static |
| Notifications | `Notifications: Clear All`, `Notifications: Toggle Panel`, `Notifications: Toggle OS Notifications` | Static |
| Card Linking | `Terminal: Send Output to Claude`, `Terminal: Send Selection to Claude` | Static |
| Minimap | `View: Toggle Minimap` | Static |
| Card Search | Per-card: `Go to: {card.label} ({project.name})` matching by label/project/status | Dynamic (from cards + projects) |
| Card Filter | `Filter: Running Cards`, `Filter: Error Cards`, `Filter: By Project: {name}`, `Filter: Clear` | Static + Dynamic |
| Auto-Layout | `Canvas: Auto Layout`, `Canvas: Toggle Snap to Grid`, `Canvas: Set Grid Size` | Static |
| Undo/Redo | `Edit: Undo`, `Edit: Redo` | Static |
| Git Panel | `Git: Status`, `Git: Commit`, `Git: Push`, `Git: Pull`, `Git: Switch Branch` | Static |
| Screenshots | `Export: Canvas Screenshot`, `Export: Share Session` | Static |

**Dynamic command example** (prompt library, follows existing dock/undock pattern):
```typescript
// ─── Prompt Library ───
commands.push({
  id: 'prompt-library',
  label: 'Prompt: Open Library',
  category: 'Prompt',
  keywords: 'saved templates reuse',
  action: () => { /* open prompt library panel */ },
})

const savedPrompts = promptStore.getState().prompts
for (const prompt of savedPrompts) {
  commands.push({
    id: `prompt:send:${prompt.id}`,
    label: `Prompt: Send "${prompt.name}"`,
    category: 'Prompt',
    keywords: prompt.tags.join(' '),
    action: () => {
      const activeCardId = state.selectedCardId
      if (activeCardId) state.sendPromptToCard(activeCardId, prompt.prompt)
    },
  })
}
```

**Dynamic command example** (card search/navigation):
```typescript
// ─── Card Navigation ───
const allCards = Object.values(state.cards).filter((c) => !c.isTutorial)
for (const card of allCards) {
  const projectName = Object.values(state.projects).find((p) =>
    state.connections.some((c) => c.source === p.id && c.target === card.id)
  )?.name
  commands.push({
    id: `goto:${card.id}`,
    label: `Go to: ${card.label}${projectName ? ` (${projectName})` : ''}`,
    category: 'Navigate',
    keywords: `${card.status} ${card.model} card`,
    action: () => {
      state.selectCard(card.id)
      state.focusNode(card.id)
    },
  })
}
```

---

## 1. Auto-Save Sessions

### Problem
Sessions are only saved manually. A crash, accidental close, or power loss means losing all canvas state, conversation history, and card positions.

### Design

**Auto-save behavior:**
- Save session snapshot every 60 seconds (configurable in settings)
- Save on window blur (user switches to another app)
- Save before quit (`before-quit` event)
- Save after significant state changes (project opened/closed, card completed)
- Debounce rapid changes — don't save more than once per 10 seconds

**Storage:**
- Auto-saves go to a dedicated file: `~/.config/claude-orbiter/autosave.json`
- Separate from manual saves (user's named sessions in the session list are untouched)
- Keep the last 3 auto-saves as rolling backups (`autosave.json`, `autosave-1.json`, `autosave-2.json`)

**Recovery flow:**
- On startup, check if an auto-save exists
- If the app was closed cleanly (graceful quit), ignore auto-save and start fresh
- If the app crashed (no clean shutdown flag), show a recovery prompt: "Orbiter didn't shut down cleanly. Restore your last session?"
- User can choose: Restore / Start Fresh / View Details

**Clean shutdown detection:**
- On clean quit: write a `shutdown-clean` flag to a marker file
- On startup: if marker file is missing or stale → previous session was a crash
- Delete marker file on startup, recreate on clean quit

### Files to Create
| File | Purpose |
|------|---------|
| `src/main/auto-save-manager.ts` | Timer, debounce, rolling backup logic |

### Files to Modify
| File | Change |
|------|--------|
| `src/main/ipc-handlers.ts` | Add `autosave:save`, `autosave:check-recovery` handlers |
| `src/preload/index.ts` | Expose auto-save API methods |
| `src/shared/types.ts` | Add auto-save methods to `OrbiterAPI` |
| `src/renderer/stores/orbiter-store.ts` | Trigger auto-save on state changes, add recovery restore action |
| `src/renderer/App.tsx` | Show recovery dialog on startup if crash detected |
| Settings panel | Auto-save interval setting, enable/disable toggle |

### Command Palette Integration

Add to `getCommands()` under `// ─── Auto-Save ───`:

```typescript
commands.push({
  id: 'autosave-force',
  label: 'Session: Force Auto-Save',
  category: 'Session',
  keywords: 'save now backup snapshot',
  action: () => state.forceAutoSave(),
})
commands.push({
  id: 'autosave-restore',
  label: 'Session: Restore Auto-Save',
  category: 'Session',
  keywords: 'recover crash backup',
  action: () => state.restoreAutoSave(),
})
```

---

## 2. Cost Dashboard

### Problem
Each card tracks `costUsd` and `tokenUsage` individually, but there's no aggregate view. Users running multiple cards have no visibility into total spend.

### Design

**Dashboard panel** — a lightweight overlay or sidebar section showing:

```
┌─────────────────────────────────┐
│ Cost Dashboard            [X]   │
│                                 │
│ This Session     $0.4823        │
│ ───────────────────────────     │
│                                 │
│ By Project                      │
│  simple-web-app    $0.3210      │
│    ├ Claude (main)   $0.2840    │
│    └ Sub-agent #1    $0.0370    │
│  grocery-list        $0.1613    │
│    └ Claude (main)   $0.1613    │
│                                 │
│ By Model                        │
│  Sonnet 4.6    $0.3102 (64%)    │
│  Opus 4.6      $0.1721 (36%)    │
│                                 │
│ Token Usage                     │
│  Input:    48,230               │
│  Output:   12,450               │
│  Cache R:  31,000               │
│  Cache W:   5,200               │
│                                 │
│ ──── Historical ────            │
│ Today           $1.23           │
│ This Week       $8.47           │
│ This Month     $32.10           │
└─────────────────────────────────┘
```

**Data sources:**
- Per-session: aggregate from `CardState.costUsd` and `CardState.tokenUsage` across all cards
- Historical: persist daily cost summaries to `~/.config/claude-orbiter/cost-history.json`

**Historical tracking:**
```typescript
interface CostEntry {
  date: string           // "2026-03-31"
  totalCost: number
  tokenUsage: { input: number; output: number; cacheRead: number; cacheWrite: number }
  byModel: Record<string, number>
}
```
- Append to history on session end or auto-save
- Keep last 90 days of data

**Presentation options:**
- **Sidebar section** — collapsible panel at the bottom of the sidebar showing session total
- **Full dashboard** — opens as a canvas overlay (like settings) with detailed breakdowns
- **Statusbar** — small always-visible cost indicator at the bottom of the sidebar

### Files to Create
| File | Purpose |
|------|---------|
| `src/renderer/components/CostDashboard.tsx` | Dashboard overlay component |
| `src/main/cost-tracker.ts` | Historical cost persistence |

### Files to Modify
| File | Change |
|------|--------|
| `src/renderer/components/Layout/Sidebar.tsx` | Add session cost display in sidebar footer |
| `src/renderer/stores/orbiter-store.ts` | Add computed selectors for aggregate cost/tokens |
| `src/main/ipc-handlers.ts` | Add cost history read/write handlers |
| Command palette | See below |

### Command Palette Integration

Add to `getCommands()` under `// ─── Cost ───`:

```typescript
commands.push({
  id: 'cost-dashboard',
  label: 'View: Cost Dashboard',
  category: 'View',
  keywords: 'spend money tokens usage price billing',
  action: () => state.openCostDashboard(),
})
commands.push({
  id: 'cost-sidebar-toggle',
  label: 'View: Toggle Cost in Sidebar',
  category: 'View',
  keywords: 'spend money sidebar footer',
  action: () => state.toggleSidebarCost(),
})
```

---

## 3. Prompt Library

### Problem
Users repeatedly type similar prompts across projects ("review for security", "write tests", "set up CI/CD"). No way to save and reuse prompts.

### Design

**Prompt structure:**
```typescript
interface SavedPrompt {
  id: string
  name: string                    // "Security Review"
  prompt: string                  // The actual prompt text
  category: string                // "Review", "Setup", "Debug", "Custom"
  tags: string[]                  // ["security", "review", "code-quality"]
  model?: string                  // Optional model override
  permissionMode?: PermissionMode // Optional permission override
  createdAt: number
  lastUsedAt: number
  useCount: number
}
```

**Storage:** `~/.config/claude-orbiter/prompt-library.json`

**UI — Prompt Library Panel:**
```
┌──────────────────────────────────────────┐
│ Prompt Library                     [X]   │
│ [Search prompts...]                      │
│                                          │
│ ── Built-in ──                           │
│ 🔍 Security Review                       │
│    Review this codebase for security...  │
│ 🧪 Write Tests                           │
│    Write comprehensive tests for...      │
│ 📝 Code Review                           │
│    Review the recent changes for...      │
│ 🏗️ Set Up CI/CD                          │
│    Set up a CI/CD pipeline using...      │
│                                          │
│ ── Custom ──                             │
│ My API Setup                             │
│    Create a REST API with Express...     │
│                                          │
│         [+ New Prompt]                   │
└──────────────────────────────────────────┘
```

**Usage flow:**
1. Open prompt library (command palette, sidebar button, or keyboard shortcut)
2. Browse/search prompts
3. Click a prompt → sends it to the currently selected Claude card
4. Or: right-click → "Send to new Claude card" (spawns a new card with this prompt)
5. Or: use as initial prompt in Create Project dialog

**Built-in prompts** — ship a curated set:
- Security Review
- Write Tests
- Code Review
- Explain This Code
- Refactor for Readability
- Set Up CI/CD
- Debug This Error
- Document This Code
- Performance Review
- Accessibility Audit

**Save from conversation:**
- Right-click any user message in a Claude card → "Save as Prompt"
- Pre-fills the prompt text, user names it and categorizes it

### Files to Create
| File | Purpose |
|------|---------|
| `src/renderer/components/PromptLibrary/PromptLibrary.tsx` | Library panel component |
| `src/renderer/components/PromptLibrary/PromptEditor.tsx` | Create/edit prompt dialog |
| `src/renderer/stores/prompt-store.ts` | Zustand store for prompt CRUD |
| `resources/built-in-prompts.json` | Shipped prompt collection |

### Files to Modify
| File | Change |
|------|--------|
| `src/main/ipc-handlers.ts` | Prompt library read/write handlers |
| `src/preload/index.ts` | Expose prompt API |
| `src/shared/types.ts` | Add prompt API methods to `OrbiterAPI` |
| `src/renderer/components/Card/CardBody.tsx` | "Save as Prompt" context menu on user messages |
| `src/renderer/components/CreateProjectDialog.tsx` | "Browse prompts" button next to initial prompt textarea |
| Command palette | See below |

### Command Palette Integration

Add to `getCommands()` under `// ─── Prompt Library ───`:

```typescript
commands.push({
  id: 'prompt-library',
  label: 'Prompt: Open Library',
  category: 'Prompt',
  keywords: 'saved templates reuse collection',
  action: () => state.openPromptLibrary(),
})
commands.push({
  id: 'prompt-new',
  label: 'Prompt: New Prompt',
  category: 'Prompt',
  keywords: 'create save template',
  action: () => state.openPromptEditor(),
})

// Dynamic: one command per saved prompt
const savedPrompts = promptStore.getState().prompts
for (const prompt of savedPrompts) {
  commands.push({
    id: `prompt:send:${prompt.id}`,
    label: `Prompt: Send "${prompt.name}"`,
    category: 'Prompt',
    keywords: `${prompt.category} ${prompt.tags.join(' ')}`,
    action: () => {
      const activeCardId = state.selectedCardId
      if (activeCardId) state.sendPromptToCard(activeCardId, prompt.prompt)
    },
  })
}
```

---

## 4. Context File Pinning

### Problem
Claude discovers files on its own during conversations, but users sometimes need to guarantee specific files are always in context (config files, API schemas, design docs). Currently no way to "pin" files to a Claude card.

### Design

**Pinning mechanism:**
- Drag a file from the project file tree onto a Claude card → pins it
- Or: click a pin icon in the file tree next to a file name
- Or: command palette: `Context: Pin File to Active Card`
- Pinned files are listed in a collapsible section at the top of the Claude card

**How it works technically:**
- Pinned file paths stored on `CardState.contextFiles` (field already exists but unused)
- When sending a message, prepend pinned file contents as context: `"[Pinned context - {filename}]\n{content}\n\n"`
- Or: pass as `--context-file` CLI args if Claude CLI supports it
- Files are re-read on each message send to ensure fresh content

**UI on Claude card:**
```
┌─────────────────────────────────────┐
│ Claude (main)               ⚙ ✕    │
│                                     │
│ 📌 Pinned Files              [▾]   │
│  ├ tsconfig.json              ✕     │
│  ├ src/schema.prisma          ✕     │
│  └ .env.example               ✕     │
│ ─────────────────────────────────── │
│                                     │
│  (conversation messages...)         │
│                                     │
└─────────────────────────────────────┘
```

- Click ✕ to unpin
- Click a pinned file name to open it in the editor
- Pinned files are saved/restored with session data (already in `SerializedCard.contextFiles`)
- Visual indicator: small pin badge on the card header showing count

**Limits:**
- Max 10 pinned files per card (prevent context window bloat)
- Show estimated token count for pinned context
- Warning if pinned files exceed a threshold (e.g. 20K tokens)

### Files to Create
| File | Purpose |
|------|---------|
| `src/renderer/components/Card/PinnedFiles.tsx` | Pinned files section component |

### Files to Modify
| File | Change |
|------|--------|
| `src/renderer/components/Card/CardBody.tsx` | Render `PinnedFiles` section, handle file drop |
| `src/renderer/components/Card/ProjectCard.tsx` | Pin icon on file tree items |
| `src/renderer/stores/orbiter-store.ts` | `pinFile(cardId, filePath)`, `unpinFile(cardId, filePath)` actions; include pinned content when sending messages |
| Command palette | See below |

### Command Palette Integration

Add to `getCommands()` under `// ─── Context Pinning ───`:

```typescript
commands.push({
  id: 'context-pin-file',
  label: 'Context: Pin File...',
  category: 'Context',
  keywords: 'attach include always file',
  action: () => state.openFilePinnerForActiveCard(),
})
commands.push({
  id: 'context-unpin-all',
  label: 'Context: Unpin All from Active Card',
  category: 'Context',
  keywords: 'remove clear detach',
  action: () => {
    const activeCardId = state.selectedCardId
    if (activeCardId) state.unpinAllFiles(activeCardId)
  },
})
commands.push({
  id: 'context-show-pinned',
  label: 'Context: Show Pinned Files',
  category: 'Context',
  keywords: 'list attached files',
  action: () => {
    const activeCardId = state.selectedCardId
    if (activeCardId) state.togglePinnedFilesPanel(activeCardId)
  },
})
```

---

## 5. Model Switching Mid-Conversation

### Problem
Changing the model on a Claude card currently requires starting a new card. Users want to start cheap (Haiku for exploration) and switch to a more capable model (Opus for implementation) without losing conversation history.

### Design

**How Claude CLI sessions work:**
- Each card runs a Claude CLI process with `--model` set at spawn time
- The CLI supports `--resume` to continue an existing session
- To switch models: stop the current process, resume the session with a different `--model` flag

**Switch flow:**
1. User selects a new model from the card header dropdown (already exists in `ProjectCard`)
2. Store updates `CardState.model`
3. Current Claude process is stopped gracefully
4. New process is spawned with `--resume {sessionId} --model {newModel}`
5. Conversation history is preserved (it's stored both in Orbiter's state and Claude's session file)
6. Card status briefly shows "Switching model..." during the transition

**UI changes:**
- Model dropdown in card header becomes always-editable (currently may only be settable at creation)
- Add a visual indicator when model changes: "Switched to Opus 4.6" system message in conversation
- Model name in card header updates immediately

**Edge cases:**
- If no session ID exists yet (card was just spawned, never ran), just update the model and spawn fresh
- If the card is mid-response (streaming), queue the switch for after the current turn completes
- If resume fails (session expired or incompatible), show error and offer to start fresh with history visible

### Files to Modify
| File | Change |
|------|--------|
| `src/renderer/stores/orbiter-store.ts` | `switchModel(cardId, newModel)` action — stops process, respawns with resume |
| `src/renderer/components/Card/CardHeader.tsx` or `ProjectCard.tsx` | Model dropdown triggers `switchModel` instead of just updating state |
| `src/main/claude-process-manager.ts` | Ensure resume + model change works correctly in process spawning |
| Command palette | See below |

### Command Palette Integration

Add to `getCommands()` under `// ─── Model Switching ───`. Uses `CLAUDE_MODELS` from `lib/constants.ts` (same array used by CreateProjectDialog and ProjectCard):

```typescript
import { CLAUDE_MODELS } from '../../lib/constants'

// Dynamic: one command per available model
if (state.selectedCardId) {
  const currentCard = state.cards[state.selectedCardId]
  if (currentCard) {
    for (const model of CLAUDE_MODELS) {
      if (model.value !== currentCard.model) {
        commands.push({
          id: `model:switch:${model.value}`,
          label: `Model: Switch to ${model.label}`,
          category: 'Model',
          keywords: `${model.shortLabel} change swap`,
          action: () => state.switchModel(state.selectedCardId!, model.value),
        })
      }
    }
  }
}
```

Note: commands only appear when a card is selected, and the current model is excluded from the list.

---

## 6. Conversation Export

### Problem
No way to export a Claude card's conversation for documentation, sharing, or creating tutorials from real sessions.

### Design

**Export formats:**
- **Markdown** (primary) — clean, readable, shareable
- **JSON** (raw) — full message data for programmatic use
- **HTML** (rendered) — styled conversation view for sharing

**Markdown format:**
```markdown
# Claude Conversation — simple-web-app
**Model:** Claude Sonnet 4.6 | **Date:** 2026-03-31 | **Cost:** $0.0284

---

## User
Set up a basic Express server with TypeScript

## Claude
I'll set up an Express server with TypeScript for you...

**Tool Use:** Write `src/index.ts`
```typescript
import express from 'express'
// ...
```

**Tool Use:** Write `package.json`
...

---

## User
Add a health check endpoint

## Claude
...
```

**Export options:**
- Include/exclude thinking blocks
- Include/exclude tool use details (show just results, or full input/output)
- Include/exclude token usage and cost
- Date range filter (export only part of a conversation)

**Trigger points:**
- Right-click card header → "Export Conversation"
- Command palette → `Export: Conversation as Markdown`
- Card menu (⚙ icon) → "Export..."
- Keyboard shortcut: `Ctrl/Cmd + Shift + E` when a card is selected

**Output:**
- Opens a native save dialog with suggested filename: `{project-name}-{card-label}-{date}.md`
- Or: copy to clipboard option for quick sharing

### Files to Create
| File | Purpose |
|------|---------|
| `src/renderer/lib/conversation-export.ts` | Conversion logic: messages → markdown/JSON/HTML |

### Files to Modify
| File | Change |
|------|--------|
| `src/renderer/components/Card/CardHeader.tsx` | "Export" option in card menu |
| `src/main/ipc-handlers.ts` | File save dialog handler (or reuse existing write-file) |
| Command palette | See below |

### Command Palette Integration

Add to `getCommands()` under `// ─── Conversation Export ───`:

```typescript
commands.push({
  id: 'export-md',
  label: 'Export: Conversation as Markdown',
  category: 'Export',
  keywords: 'save download chat history',
  action: () => state.exportConversation(state.selectedCardId, 'markdown'),
})
commands.push({
  id: 'export-json',
  label: 'Export: Conversation as JSON',
  category: 'Export',
  keywords: 'save download raw data',
  action: () => state.exportConversation(state.selectedCardId, 'json'),
})
commands.push({
  id: 'export-clipboard',
  label: 'Export: Copy Conversation to Clipboard',
  category: 'Export',
  keywords: 'copy paste share',
  action: () => state.exportConversation(state.selectedCardId, 'clipboard'),
})
```

---

## 7. Notifications Panel

### Problem
With multiple Claude cards running simultaneously, users miss completions, errors, and rate limits on cards they're not currently viewing.

### Design

**Notification types:**
| Event | Priority | Example |
|-------|----------|---------|
| Card completed | Normal | "Claude (simple-web-app) finished — 12 tool uses, $0.03" |
| Card error | High | "Claude (grocery-list) encountered an error" |
| Rate limited | Low | "Claude (api-project) rate limited — retrying in 30s" |
| Sub-agent completed | Normal | "Sub-agent 'test-runner' completed on simple-web-app" |
| Session auto-saved | Low | "Session auto-saved" |
| Long-running task | Info | "Claude (project) has been running for 5 minutes" |

**UI — Notification bell in sidebar header:**
```
┌────────────────────────────────┐
│ Claude Orbiter          🔔 (3) │
│                                │
```

**Clicking the bell opens a dropdown:**
```
┌────────────────────────────────┐
│ Notifications          Clear   │
│                                │
│ ● Claude (web-app) completed   │
│   12 tool uses · $0.03 · 2m   │
│                          1m ago│
│                                │
│ ● Claude (api) rate limited    │
│   Retrying in 28s...           │
│                          3m ago│
│                                │
│ ○ Session auto-saved           │
│                          5m ago│
└────────────────────────────────┘
```

- Click a notification → focuses/scrolls to that card on the canvas
- Notifications auto-dismiss after 30 seconds (configurable)
- High-priority notifications (errors) persist until clicked or cleared
- Badge count on the bell shows unread count
- Optional: OS-level notifications via Electron's `Notification` API (configurable in settings)

**Toast notifications:**
- In addition to the panel, show brief toast popups in the bottom-right corner for important events
- Toasts auto-dismiss after 5 seconds
- Click toast → navigate to relevant card

### Files to Create
| File | Purpose |
|------|---------|
| `src/renderer/components/Notifications/NotificationPanel.tsx` | Dropdown notification list |
| `src/renderer/components/Notifications/Toast.tsx` | Toast popup component |
| `src/renderer/stores/notification-store.ts` | Notification state, add/dismiss/clear actions |

### Files to Modify
| File | Change |
|------|--------|
| `src/renderer/components/Layout/Sidebar.tsx` | Bell icon in header with badge count |
| `src/renderer/stores/orbiter-store.ts` | Emit notifications on card complete/error/rate-limit events |
| `src/renderer/App.tsx` | Render toast container |
| Settings panel | Notification preferences (OS notifications, auto-dismiss time, sound) |
| Command palette | See below |

### Command Palette Integration

Add to `getCommands()` under `// ─── Notifications ───`:

```typescript
commands.push({
  id: 'notifications-toggle',
  label: 'Notifications: Toggle Panel',
  category: 'View',
  keywords: 'alerts bell messages events',
  action: () => notificationStore.getState().togglePanel(),
})
commands.push({
  id: 'notifications-clear',
  label: 'Notifications: Clear All',
  category: 'View',
  keywords: 'dismiss remove alerts',
  action: () => notificationStore.getState().clearAll(),
})
commands.push({
  id: 'notifications-os-toggle',
  label: 'Notifications: Toggle OS Notifications',
  category: 'View',
  keywords: 'system native desktop alerts',
  action: () => notificationStore.getState().toggleOsNotifications(),
})
```

---

## 8. Card Linking (Terminal → Claude)

### Problem
When a terminal shows an error, users manually copy/paste output into Claude. There's no direct way to pipe terminal output as context to a Claude card.

### Design

**Link mechanism:**
- Draw a connection from a terminal card to a Claude card (drag from terminal's output handle to Claude's input handle)
- Or: right-click terminal → "Send output to Claude"
- Or: command palette: `Terminal: Send Output to Active Claude Card`

**What gets sent:**
- Last N lines of terminal output (configurable, default 50 lines)
- Or: user selects text in terminal → right-click → "Send selection to Claude"
- Wrapped in a context block: `"[Terminal output from {terminal-label}]\n{output}\n\n[End terminal output]\n\nPlease analyze the above terminal output."`

**Persistent linking (optional):**
- A persistent link means every time the terminal shows a new error pattern, it's automatically forwarded to Claude
- Visual: dashed connection line between terminal and Claude card on canvas
- Configurable triggers: on error exit code, on specific text patterns, or manual only

**For v1:** Manual send only (right-click or command). Persistent linking is a future enhancement.

### Files to Modify
| File | Change |
|------|--------|
| `src/renderer/components/Card/TerminalCard.tsx` | Context menu with "Send output to Claude" option |
| `src/renderer/stores/orbiter-store.ts` | `sendTerminalOutputToClaude(terminalId, cardId, lineCount?)` action |
| `src/renderer/hooks/useTerminal.ts` | Method to extract recent scrollback content |
| Command palette | See below |

### Command Palette Integration

Add to `getCommands()` under `// ─── Card Linking ───`:

```typescript
commands.push({
  id: 'terminal-send-output',
  label: 'Terminal: Send Output to Claude',
  category: 'Terminal',
  keywords: 'pipe error log output debug',
  action: () => state.sendTerminalOutputToActiveCard(),
})
commands.push({
  id: 'terminal-send-selection',
  label: 'Terminal: Send Selection to Claude',
  category: 'Terminal',
  keywords: 'selected text pipe',
  action: () => state.sendTerminalSelectionToActiveCard(),
})
```

---

## 9. Canvas Minimap

### Problem
With many projects and cards, the canvas gets large and it's easy to lose orientation. No overview of the full layout.

### Design

**Minimap widget** — a small (200x150px) semi-transparent overlay in the bottom-right corner of the canvas showing a bird's-eye view of all nodes.

```
┌──────────────────────────────────────────────────┐
│                                                  │
│              Main Canvas                         │
│                                                  │
│                                                  │
│                                                  │
│                                       ┌────────┐ │
│                                       │ ▪ ▪▪   │ │
│                                       │  ▪     │ │
│                                       │▪▪  ▪▪  │ │
│                                       │ [view] │ │
│                                       └────────┘ │
└──────────────────────────────────────────────────┘
```

- Each card/project rendered as a small colored rectangle
- Current viewport shown as a semi-transparent rectangle
- Click on minimap to navigate to that area
- Drag the viewport rectangle to pan the canvas
- Color-coded: projects = amber, Claude cards = accent, terminals = green, editors = blue
- Toggle visibility via settings or command palette
- Hide automatically when only 1-3 nodes on canvas (not useful)

### Files to Create
| File | Purpose |
|------|---------|
| `src/renderer/components/Canvas/Minimap.tsx` | Minimap overlay component |

### Files to Modify
| File | Change |
|------|--------|
| `src/renderer/components/Canvas/Canvas.tsx` | Render minimap overlay, pass node positions and viewport |
| Settings panel | Toggle minimap visibility |
| Command palette | See below |

### Command Palette Integration

Add to `getCommands()` under `// ─── Minimap ───`:

```typescript
commands.push({
  id: 'minimap-toggle',
  label: 'View: Toggle Minimap',
  category: 'View',
  keywords: 'overview map bird eye canvas navigate',
  action: () => state.toggleMinimap(),
})
```

---

## 10. Card Search & Filter

### Problem
As the canvas grows with many cards, finding a specific card by name, status, or content becomes difficult.

### Design

**Approach:** Extend the command palette rather than building a separate search UI. When the user types in the palette, dynamically show matching cards alongside commands.

**Enhanced palette behavior:**
- Current: shows commands only
- Enhanced: shows a "Cards" section with matching cards (by label, project name, status, message content)
- Selecting a card result → focuses/navigates to it on canvas

**Additionally, a filter bar on the canvas:**
```
┌──────────────────────────────────────────────────┐
│ [🔍 Filter: running ✕]                          │
│                                                  │
│     (only running cards visible, others dimmed)  │
│                                                  │
└──────────────────────────────────────────────────┘
```

- Filter by: status (running/idle/error/completed), project, model, type (claude/terminal/editor)
- Non-matching cards dim to 20% opacity (not hidden, so layout doesn't jump)
- Clear filter restores all cards

### Files to Modify
| File | Change |
|------|--------|
| `src/renderer/components/CommandPalette/commands.ts` | Add card/node search results to command list |
| `src/renderer/components/Canvas/Canvas.tsx` | Filter state, dim non-matching nodes |
| `src/renderer/stores/orbiter-store.ts` | `canvasFilter` state, `setCanvasFilter` action |
| Command palette | See below |

### Command Palette Integration

Add to `getCommands()` under `// ─── Card Search & Filter ───`. This is the most dynamic section — it generates both navigation commands per card AND filter commands:

```typescript
// Dynamic: one "Go to" command per card for quick navigation
const allCards = Object.values(state.cards).filter((c) => !c.isTutorial)
for (const card of allCards) {
  const projectName = Object.values(state.projects).find((p) =>
    state.connections.some((c) => c.source === p.id && c.target === card.id)
  )?.name
  commands.push({
    id: `goto:${card.id}`,
    label: `Go to: ${card.label}${projectName ? ` (${projectName})` : ''}`,
    category: 'Navigate',
    keywords: `${card.status} ${card.model} card navigate find`,
    action: () => {
      state.selectCard(card.id)
      state.focusNode(card.id)
    },
  })
}

// Static filter commands
const filters = [
  { id: 'running', label: 'Running Cards', keywords: 'active busy' },
  { id: 'error', label: 'Error Cards', keywords: 'failed broken' },
  { id: 'idle', label: 'Idle Cards', keywords: 'waiting ready' },
  { id: 'completed', label: 'Completed Cards', keywords: 'done finished' },
]
for (const f of filters) {
  commands.push({
    id: `filter:${f.id}`,
    label: `Filter: ${f.label}`,
    category: 'Filter',
    keywords: `${f.keywords} show only`,
    action: () => state.setCanvasFilter({ status: f.id }),
  })
}

// Dynamic: filter by project
for (const project of projects) {
  commands.push({
    id: `filter:project:${project.id}`,
    label: `Filter: Project "${project.name}"`,
    category: 'Filter',
    keywords: 'show only project',
    action: () => state.setCanvasFilter({ projectId: project.id }),
  })
}

commands.push({
  id: 'filter-clear',
  label: 'Filter: Clear',
  category: 'Filter',
  keywords: 'reset show all remove filter',
  action: () => state.setCanvasFilter(null),
})
```

---

## 11. Snap-to-Grid & Auto-Layout

### Problem
Cards can be positioned anywhere, leading to messy layouts. No way to quickly tidy up the canvas.

### Design

**Snap-to-grid (optional):**
- Grid size: 20px (configurable)
- When enabled, card positions snap to nearest grid point on drag end
- Toggle via settings or command palette
- Visual grid dots already exist on canvas — align to them

**Auto-layout ("Tidy Up"):**
- One-click button to auto-arrange all cards
- Algorithm: group cards by project, arrange each project's cards in a column or cluster, space projects evenly
- Preserve connection relationships (parent above children)
- Animated transition to new positions (respect reduced-motion preference)
- Layout options: horizontal flow (left-to-right), vertical flow (top-to-bottom), grid

**Layout for a project cluster:**
```
     [Project Card]
      /     |     \
[Claude] [Terminal] [Editor]
    |
[Sub-agent]
```

### Files to Create
| File | Purpose |
|------|---------|
| `src/renderer/lib/auto-layout.ts` | Layout algorithm — tree-based positioning per project cluster |

### Files to Modify
| File | Change |
|------|--------|
| `src/renderer/components/Canvas/Canvas.tsx` | Snap-to-grid on node drag, "Tidy Up" button |
| `src/renderer/stores/orbiter-store.ts` | `autoLayout()` action, `snapToGrid` setting |
| Settings panel | Snap-to-grid toggle, grid size, default layout direction |
| Command palette | See below |

### Command Palette Integration

Add to `getCommands()` under `// ─── Canvas Layout ───`:

```typescript
commands.push({
  id: 'canvas-auto-layout',
  label: 'Canvas: Auto Layout',
  category: 'Canvas',
  keywords: 'tidy organize arrange clean',
  action: () => state.autoLayout(),
})
commands.push({
  id: 'canvas-snap-toggle',
  label: 'Canvas: Toggle Snap to Grid',
  category: 'Canvas',
  keywords: 'grid align snap magnetic',
  action: () => state.toggleSnapToGrid(),
})
```

---

## 12. Undo/Redo for Canvas

### Problem
Accidentally closing a card, deleting a project, or moving cards has no undo. This is especially painful for card deletion since conversation history is lost.

### Design

**Undo stack:**
- Track canvas-level operations: card create/delete, card move, card resize, project open/close, connection create/delete
- Stack depth: 50 operations (configurable)
- Keyboard shortcuts: `Ctrl/Cmd + Z` (undo), `Ctrl/Cmd + Shift + Z` (redo)

**What's undoable:**
| Operation | Undo Behavior |
|-----------|--------------|
| Delete card | Restore card with full conversation history |
| Close project | Restore project and all child cards |
| Move card | Restore previous position |
| Resize card | Restore previous size |

**What's NOT undoable (side effects):**
- Messages sent to Claude (can't unsend)
- File system changes made by Claude
- Terminal commands executed

**Implementation:**
```typescript
interface UndoAction {
  type: 'card-delete' | 'project-close' | 'card-move' | 'card-resize'
  timestamp: number
  data: any   // snapshot of the state needed to undo
  redo: any   // snapshot of the state needed to redo
}
```

- On delete: snapshot the full `CardState` (including messages) before removing
- On undo: restore the snapshot to the store
- Note: restoring a deleted Claude card restores the UI state but does NOT restart the process. The card shows as "stopped" with history visible. User can resume.

### Files to Create
| File | Purpose |
|------|---------|
| `src/renderer/stores/undo-store.ts` | Undo/redo stack management |

### Files to Modify
| File | Change |
|------|--------|
| `src/renderer/stores/orbiter-store.ts` | Push to undo stack before destructive operations |
| `src/renderer/App.tsx` | Keyboard shortcuts for undo/redo |
| Command palette | See below |

### Command Palette Integration

Add to `getCommands()` under `// ─── Undo/Redo ───`:

```typescript
const undoStore = useUndoStore.getState()

commands.push({
  id: 'edit-undo',
  label: 'Edit: Undo',
  category: 'Edit',
  keywords: 'revert back previous',
  action: () => undoStore.undo(),
})
commands.push({
  id: 'edit-redo',
  label: 'Edit: Redo',
  category: 'Edit',
  keywords: 'forward repeat',
  action: () => undoStore.redo(),
})
```

Note: also wired to `Ctrl/Cmd+Z` and `Ctrl/Cmd+Shift+Z` via global keyboard handler in `App.tsx`.

---

## 13. Git Integration Panel

### Problem
Git status, branch info, and staged changes for a project require opening a terminal and running git commands. A dedicated view would be faster for common operations.

### Design

**Git panel** — shows in the sidebar or as a card when a project is selected:

```
┌─────────────────────────────────┐
│ Git — simple-web-app       [X]  │
│                                 │
│ Branch: main                    │
│ Status: 2 modified, 1 untracked │
│                                 │
│ Modified                        │
│  M src/index.ts          [+][-] │
│  M package.json           [+][-]│
│                                 │
│ Untracked                       │
│  ? src/utils.ts           [+]   │
│                                 │
│ [Commit] [Push] [Pull]          │
└─────────────────────────────────┘
```

- `[+]` stages a file, `[-]` unstages
- Click a modified file → opens diff in editor card
- Commit button opens a small commit message input
- Pull/push execute in the background with progress indication
- Branch name is clickable → shows branch list for switching

**Data source:** Execute git commands via `execFileAsync` in the main process (same pattern as existing `git:diff-file` and `git:init` handlers).

### IPC Handlers to Add
| Handler | Command |
|---------|---------|
| `git:status` | `git status --porcelain -b` |
| `git:stage` | `git add {file}` |
| `git:unstage` | `git restore --staged {file}` |
| `git:commit` | `git commit -m "{message}"` |
| `git:push` | `git push` |
| `git:pull` | `git pull` |
| `git:branch-list` | `git branch -a` |
| `git:checkout` | `git checkout {branch}` |
| `git:log` | `git log --oneline -n 20` |

### Files to Create
| File | Purpose |
|------|---------|
| `src/renderer/components/GitPanel.tsx` | Git status/operations panel |
| `src/main/git-manager.ts` | Git command execution helpers |

### Files to Modify
| File | Change |
|------|--------|
| `src/main/ipc-handlers.ts` | Git operation handlers |
| `src/preload/index.ts` | Expose git API methods |
| `src/shared/types.ts` | Add git methods to `OrbiterAPI` |
| Command palette | See below |

### Command Palette Integration

Add to `getCommands()` under `// ─── Git ───`. Git commands are context-aware — they target the currently focused/selected project:

```typescript
commands.push({
  id: 'git-status',
  label: 'Git: Show Status',
  category: 'Git',
  keywords: 'changes modified staged untracked',
  action: () => state.openGitPanel(),
})
commands.push({
  id: 'git-commit',
  label: 'Git: Commit...',
  category: 'Git',
  keywords: 'save changes message',
  action: () => state.openGitCommitDialog(),
})
commands.push({
  id: 'git-push',
  label: 'Git: Push',
  category: 'Git',
  keywords: 'upload remote origin',
  action: () => state.gitPush(),
})
commands.push({
  id: 'git-pull',
  label: 'Git: Pull',
  category: 'Git',
  keywords: 'download fetch remote sync',
  action: () => state.gitPull(),
})
commands.push({
  id: 'git-branch',
  label: 'Git: Switch Branch...',
  category: 'Git',
  keywords: 'checkout branch change',
  action: () => state.openGitBranchPicker(),
})
```

---

## 14. Session Sharing & Screenshot Export

### Problem
No way to share canvas state with others or export the canvas as an image for documentation.

### Design

**Session sharing:**
- Export a session file that includes: canvas layout, card positions, conversation history, project structure (file tree) — but NOT actual file contents
- Import shows the conversations and layout as read-only
- File format: same as current `SessionData` but with a `readOnly: true` flag

**Canvas screenshot:**
- Export the visible canvas (or full canvas) as a PNG image
- Use `html2canvas` or React Flow's built-in `toObject()` + custom renderer
- Options: visible viewport only, or full canvas (all nodes)
- Include/exclude: sidebar, card contents, connection lines

**Trigger:**
- Card menu: `Export: Screenshot of This Card`

### Command Palette Integration

Add to `getCommands()` under `// ─── Sharing & Screenshots ───`:

```typescript
commands.push({
  id: 'export-screenshot-canvas',
  label: 'Export: Canvas Screenshot',
  category: 'Export',
  keywords: 'image picture png capture',
  action: () => state.screenshotCanvas(),
})
commands.push({
  id: 'export-screenshot-viewport',
  label: 'Export: Screenshot Visible Area',
  category: 'Export',
  keywords: 'image picture png capture viewport',
  action: () => state.screenshotCanvas({ viewportOnly: true }),
})
commands.push({
  id: 'export-share-session',
  label: 'Export: Share Session',
  category: 'Export',
  keywords: 'share send collaborate session file',
  action: () => state.exportShareableSession(),
})
```

### Dependencies
| Package | Purpose |
|---------|---------|
| `html2canvas` or `dom-to-image-more` | DOM → image conversion |

---

## Implementation Priority

| # | Feature | Effort | Impact | Priority |
|---|---------|--------|--------|----------|
| 1 | Auto-Save Sessions | Medium | Critical | **P0** |
| 2 | Cost Dashboard | Low | High | **P1** |
| 3 | Notifications Panel | Medium | High | **P1** |
| 4 | Conversation Export | Low | Medium | **P1** |
| 5 | Undo/Redo | Medium | High | **P1** |
| 6 | Prompt Library | Medium | High | **P2** |
| 7 | Context File Pinning | Medium | Medium | **P2** |
| 8 | Model Switching | Low-Med | Medium | **P2** |
| 9 | Card Search & Filter | Low | Medium | **P2** |
| 10 | Card Linking | Medium | Medium | **P3** |
| 11 | Git Integration Panel | High | Medium | **P3** |
| 12 | Canvas Minimap | Low | Low-Med | **P3** |
| 13 | Snap-to-Grid & Auto-Layout | Medium | Low-Med | **P3** |
| 14 | Session Sharing & Screenshots | Medium | Low | **P4** |

### Suggested Build Order
1. **Auto-Save Sessions** — crash protection is foundational, everything else builds on having reliable state
2. **Notifications Panel** — needed before adding more background features that produce events
3. **Cost Dashboard** — low effort, high visibility, data already exists
4. **Conversation Export** — low effort, immediately useful
5. **Undo/Redo** — safety net before adding more destructive operations
6. **Prompt Library** — differentiating feature, high reuse value
7. **Context File Pinning** — improves Claude interaction quality
8. **Model Switching** — quality of life for power users
9. **Card Search & Filter** — scales with canvas complexity
10. **Card Linking** — builds on terminal + Claude card integration
11. **Git Integration** — large scope but high value
12. **Canvas Minimap** — nice to have once canvases get complex
13. **Snap-to-Grid** — polish feature
14. **Session Sharing** — community/collaboration feature
