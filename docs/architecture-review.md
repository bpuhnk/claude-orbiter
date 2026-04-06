# Claude Orbiter: Architecture Review & Strategic Direction

**Date:** 2026-04-05 (updated 2026-04-05)
**Scope:** Full codebase review — architecture, design, strategy, and actionable fixes

---

## Vision Statement

Claude Orbiter is a visual layer for the Claude ecosystem. It does not replace Claude Code, the Anthropic SDK, or the CLI. It provides what they lack: spatial awareness, visual feedback, cost monitoring, and workflow automation — all in a single window.

The goal: **stop the alt-tab dev experience.** Let users see their Claude agents working, watch files change, monitor costs in real time, and compose multi-agent workflows visually — all on top of the tools Anthropic is already building.

---

## Part 1: What Works

### The Canvas Metaphor
ReactFlow is the right foundation. Spatial arrangement of agents communicates relationships at a glance — which agent is working on what, what depends on what, what's done, what's stuck. No terminal or IDE gives you this today. This is the core differentiator and it should stay central.

### The Pipeline/Handoff System
`pipeline-store.ts` and the handoff types represent the most novel and defensible part of the project. The design covers real-world needs:
- **auto-on-completion**: chain agents automatically
- **auto-on-artifact**: trigger based on output content (plan detected, review detected)
- **manual handoff**: user-controlled forwarding with context
- **transform prompts**: reshape output for the next agent's role
- **iteration limits + smart exit**: prevent runaway feedback loops (`LGTM`, `all issues resolved`)
- **queue management**: handle busy targets gracefully

This is genuine workflow orchestration that doesn't exist elsewhere in the Claude ecosystem.

### Agent Templates
Preconfigured archetypes (Planner, Implementer, Reviewer, Debugger, Researcher) with restricted tool sets and tailored system prompts. The right level of abstraction — useful out of the box, customizable for power users.

### Dual Engine Support
CLI engine wraps existing `claude` CLI sessions. SDK engine provides full programmatic control. This pragmatic layering lets users start with what they know and graduate to more control.

### SDK Engine Quality
The SDK engine now delegates its agentic loop to the Anthropic SDK's `BetaToolRunner`, which handles streaming, iteration limits, and automatic tool response generation natively. Orbiter's tool implementations are wrapped as `BetaRunnableTool` objects via an adapter layer that embeds permission gating, hook lifecycle, sandbox enforcement, and concurrency serialization inside each tool's `run()` method. Rate limit retries, context compaction, MCP integration, sub-agent spawning, and plan mode are all preserved. This architecture means the SDK engine rides Anthropic's upgrade path — when the SDK improves its loop, compaction, or tool handling, Orbiter benefits automatically.

---

## Part 2: Strategic Alignment (Revised)

### Where We Were

The SDK engine originally reimplemented the full agentic loop (API call → tool extraction → permission check → execution → repeat) in ~250 lines of hand-rolled code, plus ~175 lines of tool executor logic. This duplicated what the Anthropic SDK's `BetaToolRunner` already provides.

### What We Fixed: BetaToolRunner Migration (Completed 2026-04-05)

Migrated the SDK engine to use `BetaToolRunner` from `@anthropic-ai/sdk`. Key changes:

- **Deleted** `tool-executor.ts` (174 lines) — replaced by `BetaToolRunner`'s automatic tool dispatch
- **Deleted** `buildApiToolDefinitions()` — adapter produces `BetaRunnableTool` directly
- **Created** `tool-adapter.ts` — wraps `ToolDefinition` as `BetaRunnableTool` with permission/hook/sandbox/mutex in `run()`
- **Created** `card-event-channel.ts` — push-based async iterable bridging tool events to the engine's generator
- **Rewrote** `sdk-engine.ts sendMessage()` — replaced while loop with `BetaToolRunner` streaming iteration

The public API (`AsyncGenerator<CardEvent>`) is unchanged. No renderer code was touched.

### What Remains: Honest Assessment of Current Overlap

| Orbiter Component | Status | Notes |
|---|---|---|
| Agentic loop | **Resolved** — uses `BetaToolRunner` | SDK handles loop, iteration limits, tool dispatch |
| `bash-tool.ts`, `edit-tool.ts`, etc. | **Necessary** — SDK server-side tools run remotely, not on user's machine | Needed for local file/bash access in SDK-only mode |
| `permission-checker.ts` | **Necessary** — SDK has no permission system for client-side tools | Required for local tool execution safety |
| `sandbox-manager.ts` | **Necessary but limited** — advisory path checks, not real process isolation | Should either invest in real sandboxing or document the limitation |
| `compaction.ts` | **Keep for now** — SDK's `CompactionControl` exists but isn't wired into `BetaToolRunner` yet | Delete when SDK ships built-in compaction in the runner |
| `bash-security.ts` | **Necessary** — local bash execution needs safety checks | Subset of Claude Code's checks; accept the gap |
| `hook-executor.ts` | **Necessary** — supports Claude Code-compatible hooks in SDK mode | Required for SDK-only users who configure hooks |
| `mcp-server-manager.ts` | **Review needed** — SDK now has `BetaMCPToolset` for server-side MCP | Could replace for remote MCP servers; keep for local-only servers |

### The Guiding Principle

Orbiter is a **visual harness** for the Claude ecosystem, not a parallel runtime. It provides:
- **Visualization**: watch what Claude is doing in real time
- **Orchestration**: compose agents, define pipelines, manage handoffs
- **Monitoring**: cost tracking, token usage, time spent, status dashboards
- **Configuration**: templates, system prompts, tool restrictions, permission modes
- **Spatial context**: arrange work visually, group by project, focus/zoom

What Orbiter should minimize owning long-term:
- Tool execution (use SDK `BetaRunnableTool` with local `run()` functions — done)
- Agentic loop (use `BetaToolRunner` — done)
- Context compaction (use SDK's when it ships in the runner)
- MCP connections (use `BetaMCPToolset` where possible)

---

## Part 3: Technical Debt & Fixes

### Issue 1: God Store (`orbiter-store.ts`)

**Problem:** A single Zustand store (35k+ tokens, unreadable in one pass) manages cards, projects, terminals, editors, browsers, devtools, connections, focus mode, settings mode, canvas filters, themes, session save/restore, and more.

**Impact:** Every new feature touches this file. Merge conflicts are inevitable. Reasoning about state changes requires holding the entire store in your head.

**Fix — Split by domain:**

```
stores/
  card-store.ts          # Card CRUD, messages, status, streaming
  project-store.ts       # Project CRUD, file tree, model selection
  terminal-store.ts      # Terminal lifecycle, pty state
  editor-store.ts        # Editor instances, Monaco state
  canvas-store.ts        # Node positions, zoom, focus, filters
  session-store.ts       # Save/restore, auto-save
  ui-store.ts            # Modals, settings mode, focus mode, sidebar
  pipeline-store.ts      # (already separate — good)
  settings-store.ts      # (already separate — good)
  template-store.ts      # (already separate — good)
```

Use Zustand's `subscribeWithSelector` for cross-store reactions (e.g., when a card completes, pipeline-store reacts). Each store is independently testable.

**Migration path:** This can be done incrementally. Start by extracting `terminal-store.ts` and `editor-store.ts` (lowest coupling), then `canvas-store.ts`, then tackle the card/project split.

---

### Issue 2: DOM Event Bus (`window.dispatchEvent`)

**Problem:** `App.tsx` has 10+ custom event listeners (`orbiter:open-agent-picker`, `orbiter:handoff-context-menu`, `orbiter:open-command-palette`, etc.) wired up in a single `useEffect`. Components communicate by firing `CustomEvent` on `window`. No type safety on payloads. Invisible coupling. Can't trace data flow statically.

**Impact:** Adding a new modal or action requires: (1) define event name string, (2) add listener in App.tsx, (3) add state variable, (4) wire up the component. Four places to touch for one thing.

**Fix — Typed event bus or store-driven UI state:**

Option A: **Store-driven modals** (simpler, recommended)
```typescript
// ui-store.ts
interface UIStore {
  activeModal:
    | null
    | { type: 'agent-picker'; projectId?: string; engineFilter?: string }
    | { type: 'agent-editor'; initial?: AgentTemplate }
    | { type: 'prompt-library' }
    | { type: 'cost-dashboard' }
    | { type: 'handoff-menu'; sourceCardId: string; message: string; x: number; y: number }
  openModal: (modal: UIStore['activeModal']) => void
  closeModal: () => void
}
```

Any component can call `useUIStore.getState().openModal(...)`. App.tsx renders based on `activeModal`. One state variable replaces 13. Type-safe. Traceable.

Option B: **Typed event emitter** (if you prefer decoupling)
```typescript
// events.ts
type OrbiterEvents = {
  'open-agent-picker': { projectId?: string; engineFilter?: string }
  'open-cost-dashboard': undefined
  // ...
}
const bus = createTypedEmitter<OrbiterEvents>()
```

Recommendation: **Option A.** It's simpler, works with React's render model, and you get devtools visibility via Zustand.

---

### Issue 3: No Tests (Partially Resolved)

**Original problem:** 14,500+ lines of TypeScript, zero test files.

**What's been resolved:** Vitest installed, 93 tests across 5 files covering the most critical pure-logic paths: pipeline handoffs, artifact detection, loop exit heuristics, stream parsing, bash security classification, and the new CardEventChannel.

**What remains:**

Priority 2 (important but more setup):
- `sdk-engine.ts` — BetaToolRunner integration behavior (mock the Anthropic client)
- `permission-checker.ts` — permission decisions
- `tool-adapter.ts` — permission/hook/mutex wrapping, ToolError propagation
- `sub-agent-detector.ts` — spawn/completion detection (pure logic, deferred from P1)

Priority 3 (integration):
- Session save/restore round-trip
- Template spawn → message → completion → handoff flow

Priority 4 (UI, requires `@testing-library/react`):
- Component rendering for CardHeader, CardBody, PermissionDialog

---

### Issue 4: Cost Controls

**Problem:** Multi-agent pipelines multiply API spend. A Planner -> Implementer -> Reviewer -> Fixer loop can easily exceed $20 per run. Auto-on-completion loops with no budget cap could surprise users.

**Impact:** Users who experiment with auto-pipelines could get unexpected bills. This is both a UX problem and a trust problem.

**Fix:**

1. **Per-pipeline budget cap**: When creating a handoff connection, allow setting a max cost (e.g., "$5 for this pipeline run"). Pause and notify when approached.

2. **Session-level budget**: Global setting: "Alert me when this session exceeds $X."

3. **Pre-run cost estimate**: Before starting an auto-pipeline, show rough estimate based on template models and expected turns. Even a crude "This pipeline uses Opus for 2 stages — expect $3-10 per run" is valuable.

4. **Pause gate on auto-pipelines**: After each stage completes, if cumulative cost exceeds a threshold, pause and ask user before continuing. Default threshold: $5 (configurable).

5. **Cost-per-card in the header**: Each card header already shows status. Add a running cost counter (`$0.42`) so users have constant visibility.

---

### Issue 5: SDK Engine Tool Reimplementation (Partially Resolved)

**Original problem:** Orbiter reimplements 11 tools plus an agentic loop that duplicate what Claude Code and the SDK provide.

**What's been resolved:** The agentic loop now uses `BetaToolRunner`. Tool implementations are wrapped as `BetaRunnableTool` via `tool-adapter.ts`, which means when the SDK adds native local tool execution, we replace the `run()` functions — not the entire engine.

**What remains:** The 11 tool `run()` implementations (626 lines) are still ours. This is *necessary* — the SDK's server-side bash/editor tools run on Anthropic's infrastructure, not the user's machine. SDK-only users need local execution.

**Ongoing strategy:**

- **Now:** Tool implementations are stable. Don't invest further in parity with Claude Code's tools. Accept they're simplified.
- **When SDK ships local tools:** Replace our `run()` functions with SDK-provided ones. The adapter pattern makes this mechanical — swap the `execute()` call, keep the permission/hook wrapper.
- **When Claude Code ships server/daemon mode:** The SDK engine becomes unnecessary. Every card becomes a CLI-style card with different configs. Orbiter is purely visual + orchestration.

---

## Part 4: Architecture — Current State & Target

### Current State (after BetaToolRunner migration)

```
+------------------------------------------------------------------+
|                        Claude Orbiter (Electron)                  |
|                                                                   |
|  +-------------------+  +---------------------+  +-------------+ |
|  |   Canvas Layer    |  |  Orchestration Layer |  |  Monitoring | |
|  |  (ReactFlow)      |  |  (Pipelines,         |  |  (Cost,     | |
|  |                   |  |   Handoffs,           |  |   Tokens,   | |
|  |  - Card rendering |  |   Templates,          |  |   Status)   | |
|  |  - Spatial layout |  |   Queue mgmt)         |  |             | |
|  |  - Drag/connect   |  |                       |  |             | |
|  +--------+----------+  +-----------+-----------+  +------+------+ |
|           |                         |                      |       |
|  +--------v-------------------------v----------------------v-----+ |
|  |                     Event Bridge                              | |
|  |  CardEventChannel + IPC: normalizes all events into CardEvent | |
|  +----------------------------+----------------------------------+ |
|                               |                                    |
+-------------------------------|------------------------------------+
                                |
        +-----------------------+-----------------------+
        |                       |                       |
  +-----v------+        +------v------+         +------v------+
  | Claude CLI  |        | SDK Engine  |         | Future:     |
  | (process    |        | BetaTool-   |         | Claude Code |
  |  spawn +    |        |  Runner +   |         | Server Mode |
  |  stream     |        |  local tool |         |             |
  |  parse)     |        |  adapters   |         |             |
  +-------------+        +-------------+         +-------------+
                          Uses SDK loop,
                          our tools provide
                          local run() only
```

**Key principle:** Everything below the Event Bridge is replaceable. The SDK engine is now one step closer — it uses the SDK's loop and will adopt SDK-provided tools as they become available for local execution. Orbiter's value is everything above the bridge.

### Target State (when SDK ships local tools or Claude Code ships daemon mode)

```
  +-----v------+        +------v------+
  | Claude CLI  |        | SDK Engine  |
  | (unchanged) |        | BetaTool-   |
  |             |        |  Runner +   |
  |             |        |  SDK local  |   ← our tool run() functions deleted
  |             |        |  tools      |   ← permission via SDK config, not our checker
  +-------------+        +-------------+
```

---

## Part 5: Prioritized Action Items

### Completed
- ~~**Migrate SDK engine to BetaToolRunner**~~ — Done 2026-04-05. Replaced hand-rolled agentic loop with SDK's `BetaToolRunner`. Created `tool-adapter.ts` (permission/hook/sandbox/mutex in `run()`), `card-event-channel.ts` (event bridge). Deleted `tool-executor.ts` and `buildApiToolDefinitions()`. Net ~-135 lines. Public API unchanged.
- ~~**Add Vitest and write Priority 1 tests**~~ — Done 2026-04-05. Installed `vitest@4.1.2`, created `vitest.config.ts`, added `test`/`test:watch` scripts. 5 test files, 93 tests covering:
  - `handoff-types.ts` (27 tests) — `detectArtifact()`, `shouldExitLoop()`, `TEMPLATE_TRANSFORMS`, `ARTIFACT_PATTERNS`
  - `pipeline-store.ts` (18 tests) — auto-on-completion delivery, queuing, iteration limits, smart exit, auto-on-artifact, dequeue, manual handoff, cancel
  - `stream-parser.ts` (8 tests) — JSON parsing, partial buffering, flush, mixed input
  - `bash-security.ts` (22 tests) — blocked/dangerous/safe/normal classification
  - `card-event-channel.ts` (8 tests) — push/consume ordering, close behavior, for-await-of

### Immediate (This Week)
1. **Add per-card cost display** in CardHeader (data already exists in `card.costUsd`)
3. **Add session budget alert** — simple threshold in settings, warning toast when exceeded

### Short-term (Next 2 Weeks)
4. **Extract `terminal-store.ts`** and **`editor-store.ts`** from orbiter-store
5. **Replace DOM event bus** with store-driven modal state (UI store)
6. **Add pipeline budget cap** to handoff connection config
7. **Extract `canvas-store.ts`** (positions, zoom, focus, filters)

### Medium-term (Next Month)
8. **Extract `card-store.ts`** and **`session-store.ts`** (the big split)
9. **Add integration tests** for the pipeline flow (spawn -> complete -> handoff -> deliver)
10. **Delete `compaction.ts`** when SDK ships `CompactionControl` in the `BetaToolRunner`
11. **Evaluate `BetaMCPToolset`** for replacing `mcp-server-manager.ts` (works for remote MCP; keep local pool for local-only servers)
12. **Add pre-run cost estimates** for auto-pipelines

### Strategic (Ongoing)
13. **Track Anthropic's SDK releases** — when `BetaToolRunner` gains compaction, local tool execution, or permission APIs, adopt them and delete our implementations
14. **Maintain the CLI engine as the primary engine** — it inherits all Claude Code improvements for free
15. **Position the SDK engine as "advanced mode"** — for users who need custom system prompts, restricted tool sets, or workflows the CLI can't express
16. **Explore Claude Code server/daemon mode** — if Anthropic ships a long-running Claude Code process with an event API, Orbiter should be the first client

---

## Summary

Claude Orbiter's strength is its visual orchestration layer — the canvas, the pipelines, the templates, the spatial metaphor.

With the `BetaToolRunner` migration complete, the SDK engine is now aligned with the project's core principle: **build on top of the Claude ecosystem, not alongside it.** The agentic loop is Anthropic's. The tool adapters are thin wrappers that will shrink further as the SDK matures. The permission and hook systems are necessary for local execution but structured to be replaceable.

**Next focus areas should be the things only Orbiter can do:**
1. **Cost visibility and controls** — per-card costs, session budgets, pipeline budget caps
2. **Store architecture cleanup** — split the god store so the codebase can grow without friction
3. **DOM event bus replacement** — make the UI maintainable before adding more features

The pipeline/handoff system — Orbiter's crown jewel — is now protected by 93 tests. The SDK engine runs on Anthropic's `BetaToolRunner`. The foundation is solid enough to build on.
