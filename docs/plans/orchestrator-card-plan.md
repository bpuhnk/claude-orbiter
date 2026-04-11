# Plan: Orchestrator Card — Multi-Agent Workflow Coordination

**Status: ALL 6 PHASES + FAN-OUT + MONOLITH MODE COMPLETE (Apr 9-10 2026).** Foundation, workflow engine, review gate, orchestrator brain + skills, workflow persistence, UI polish, fan-out within phases (file-ownership split, N parallel dev agents), and hierarchical monolith mode (parent→child orchestrators, 2-level nesting, explicit toggle) implemented.

## Context

The app needs a way to coordinate multi-agent workflows: a Planner produces a phased plan, and an Orchestrator drives execution by dynamically spawning Dev agents, routing their output through Reviewers, handling pass/fail, retries, and phase dependencies. The Orchestrator is a new card type that supports both SDK and CLI engines.

**Key design decisions (from discussion):**
- Orchestrator is its own card type, separate from Planner
- Plan handoff gated on `ExitPlanMode` tool use — button appears only when Claude has finalized the plan
- Dev agents (Sonnet) and Reviewer agents (Haiku) are spawned dynamically — not pre-allocated
- Deterministic routing for mechanics (dev→reviewer, pass/fail); LLM invoked only at decision points
- Brain (Opus) absorbed into orchestrator — hidden from canvas, activity streams into orchestrator's activity log. Uses file-based discovery (reads plan + skills from disk via tools)
- Skills system: composable prompt fragments in `resources/skills/` with `.orbiter/skills/` per-project overrides
- Workflow state persisted to `.orbiter/workflows/` with atomic writes and debounced auto-save
- Complementary persistence: session saves layout, disk saves workflow state
- Cost tracking: per-phase dev/reviewer costs accumulated from agent cards
- Phases have success criteria and pre-requirements (dependency DAG)
- **Dual engine support**: works with both SDK and CLI, with engine-appropriate context handoff
- Graceful degradation: brain failure falls back to mechanical behavior at every decision point

---

## Dual Engine Architecture

The Orchestrator supports both SDK and CLI engines. The orchestration logic (phase DAG, review gates, retry loops) is identical — only the spawning and context handoff mechanisms differ.

| Concern | SDK Path | CLI Path |
|---------|----------|----------|
| Orchestrator brain | Own SDK engine (`sdkCreate`) | Own CLI session (Opus, `--resume`) |
| Spawn Dev agent | `spawnAgentCard(template)` with `devModel` | `spawnCliFromTemplate(template)` with `--model sonnet` |
| Spawn Reviewer | `spawnAgentCard(template)` with `reviewerModel` | `spawnCliFromTemplate(template)` with `--model haiku` |
| Context to Dev | Direct message via `sendCardMessage()` | Write `.orbiter/workflows/{id}/phase-{n}.md` + initial prompt referencing it |
| Context from Dev | Extract last assistant text from `card.messages` | Same — CLI cards also populate `card.messages` |
| Model switching | Per-agent via `sdkCreate({ model })` | Per-session via `spawnCliFromTemplate({ model })` |
| Completion detection | `handleSdkEvent` status='idle' | `handleTurnComplete` code=0 → status='idle' |
| Orchestrator re-entry | `sdkSendMessage(engineId, prompt)` | `sendCardMessage(orchCardId, prompt)` to resume CLI session |

**CLI context handoff via files**: Since CLI can't pass structured messages between sessions, the Orchestrator writes phase instructions to `.orbiter/workflows/{id}/phase-{n}.md` containing: phase description, success criteria, relevant plan context, and fix instructions (on retry). Dev agents are spawned with an initial prompt: `"Read .orbiter/workflows/{id}/phase-{n}.md and implement it. When done, summarize what you changed."` This mirrors how developers manually use Claude Code across terminals.

---

## Phase 1 — Foundation (Types + Slice + Basic Card) ✅ COMPLETE

After this phase: Orchestrator card exists on canvas, can be created/dismissed/resized.

### `src/shared/orchestrator-types.ts` (NEW ~70 lines)

```typescript
type PhaseStatus = 'pending' | 'ready' | 'dev-running' | 'dev-complete' | 'review-running' | 'review-passed' | 'review-failed' | 'retry' | 'done' | 'error'
type WorkflowStatus = 'idle' | 'planning' | 'executing' | 'paused' | 'completed' | 'error'

interface PhaseDefinition {
  id: string; index: number; name: string; description: string
  successCriteria: string[]; preRequirements: string[]  // phase IDs
  status: PhaseStatus
  devCardId: string | null; reviewerCardId: string | null
  retryCount: number; maxRetries: number  // default 2
  devOutput: string | null; reviewOutput: string | null
  reviewVerdict: 'pass' | 'fail' | null; fixInstructions: string | null
  startedAt: number | null; completedAt: number | null
  contextFilePath: string | null  // CLI: path to .orbiter/workflows/{id}/phase-{n}.md
}

interface WorkflowState {
  id: string; name: string; projectId: string | null; projectPath: string
  status: WorkflowStatus; phases: PhaseDefinition[]
  engineType: 'sdk' | 'cli'  // which engine the orchestrator + agents use
  orchestratorEngineId: string | null  // SDK: engine ID; CLI: card ID of own session
  orchestratorSessionId: string | null // CLI: session ID for --resume
  model: string; devModel: string; reviewerModel: string
  rawPlan: string | null
  createdAt: number; updatedAt: number; completedAt: number | null; totalCostUsd: number
}

interface OrchestratorEntry {
  id: string; workflowId: string | null; workflow: WorkflowState | null
  engineType: 'sdk' | 'cli'
  position?: { x: number; y: number }; size?: { width: number; height: number }
}
```

### `src/renderer/stores/slices/orchestrator-slice.ts` (NEW ~120 lines)

- `registerCardType({ typeId: 'orchestratorCard', defaultWidth: 480, defaultHeight: 600, storeKey: 'orchestrators' })`
- State: `orchestrators: Record<string, OrchestratorEntry>`
- Actions: `createOrchestrator(projectId?, engineType?)`, `dismissOrchestrator(id)`, `setWorkflow(id, workflow)`, `updatePhase(orchId, phaseId, partial)`, `updateWorkflowStatus(id, status)`
- `createOrchestrator` accepts `engineType` parameter (default 'sdk')
- Position via `getRightmostEdge()` from `lib/position.ts`

### `src/renderer/stores/orbiter-store-types.ts` (MODIFY)
- Add `OrchestratorSlice` interface + to `OrbiterStore` intersection

### `src/renderer/stores/orbiter-store.ts` (MODIFY)
- Import and spread `createOrchestratorSlice`

### `src/renderer/stores/lib/position.ts` (MODIFY)
- Add `orchestrators` to `getRightmostEdge`

### `src/renderer/components/Card/OrchestratorCard.tsx` (NEW ~100 lines)
- Header: workflow name, status badge, engine type badge (SDK/CLI), pause/resume/cancel buttons
- Body: "No workflow loaded" placeholder or phase list
- Engine selector when creating (before workflow starts)
- Standard drag handle, resize grip, card handles

---

## Phase 2 — Workflow Engine (Plan Parsing + Agent Spawning) ✅ COMPLETE

After this phase: Orchestrator can receive a plan, parse phases, spawn Dev agents, detect completion.

### `src/renderer/stores/lib/workflow-engine.ts` (NEW ~160 lines)

Pure functions, fully testable:
- **`parsePlanToPhases(planText)`** — parses `## Phase N:` headings, extracts success criteria + pre-requirements
- **`getReadyPhases(phases)`** — returns phases where prerequisites are all `'done'`
- **`buildDevPrompt(phase, projectPath, rawPlan, engineType)`** — constructs Dev agent prompt; CLI variant references the context file path instead of inlining full context
- **`buildReviewPrompt(phase, devOutput)`** — constructs Reviewer prompt: goal + criteria + dev output → `REVIEW APPROVED` or `REVIEW REJECTED: <reasons>`
- **`parseReviewVerdict(reviewOutput)`** — extracts pass/fail + reasons
- **`buildPhaseContextFile(phase, projectPath, rawPlan)`** — generates the markdown content for `.orbiter/workflows/{id}/phase-{n}.md` (used by CLI path)

### `src/renderer/stores/slices/orchestrator-slice.ts` (MODIFY — extend)

New actions:

**`initializeWorkflow(orchId, planText)`**
- Calls `parsePlanToPhases()`, creates `WorkflowState` with `engineType` from entry
- SDK: creates orchestrator engine via `window.api.sdkCreate()`
- CLI: the orchestrator IS a CLI card — store its card ID as `orchestratorEngineId`, session ID for `--resume`
- Calls `spawnReadyPhases()`

**`spawnReadyPhases(orchId)`**
- For each ready phase (max 5 concurrent):
  - **SDK path**: `get().spawnAgentCard(implementerTemplate, projectId)` with `devModel` override → sends dev prompt via `sendCardMessage()`
  - **CLI path**: writes phase context file via `window.api.workflowWriteContext(projectPath, workflowId, phaseId, content)` → `get().spawnCliFromTemplate(implementerTemplate, projectId, initialPrompt)` where `initialPrompt` = `"Read .orbiter/workflows/{id}/phase-{n}.md and implement it..."`
  - Both: stores card ID in `phase.devCardId`, sets `phase.status = 'dev-running'`, watches completion

**`onDevCompleted(orchId, phaseId, devCardId)`**
- Extracts dev output from card messages (identical for both engines — CLI cards also have `card.messages`)
- Updates phase to `'dev-complete'`
- Triggers review gate (Phase 3)

**Completion monitoring**: `watchCardCompletion(cardId, callback)` — subscribes to `cards[cardId].status`, fires callback when `'running' → 'idle'`. Also watches for card deletion (user dismissed it). Works identically for SDK and CLI cards since both update `status` on completion.

### `src/main/ipc-handlers.ts` (MODIFY — add context file writer)
- `workflow:write-context` handler: writes markdown to `.orbiter/workflows/{id}/phase-{n}.md` (creates dirs as needed)

### `src/preload/index.ts` (MODIFY)
- Expose `workflowWriteContext(projectPath, workflowId, phaseId, content)`

---

## Phase 3 — Review Gate (Pass/Fail + Retry) ✅ COMPLETE

After this phase: Full dev→review→pass/fail→retry loop works for both engines.

### `src/renderer/stores/slices/orchestrator-slice.ts` (MODIFY — extend)

**`spawnReviewer(orchId, phaseId)`**
- **SDK path**: spawns reviewer card with `reviewer` template, `reviewerModel` (Haiku), sends review prompt via `sendCardMessage()`
- **CLI path**: spawns CLI reviewer with `--model haiku`, writes review context to `.orbiter/workflows/{id}/phase-{n}-review.md`, initial prompt references it
- Both: stores `phase.reviewerCardId`, sets `phase.status = 'review-running'`, watches completion

**`onReviewCompleted(orchId, phaseId, reviewerCardId)`**
- Parses verdict via `parseReviewVerdict()` — identical for both engines
- **Pass**: phase `'done'` → `spawnReadyPhases()` to unblock dependents → `checkWorkflowCompletion()`
- **Fail + retries left**: phase `'retry'` → increment `retryCount` → invoke Orchestrator LLM for fix instructions (Phase 4) → send fix feedback to **existing** Dev card via `retryDevForPhase()` (reuses session context via `--resume`)
  - Falls back to spawning new card if original was dismissed or errored
  - On retry completion, reviewer also reused via `retryReviewerForPhase()` with updated dev summary
- **Fail + retries exhausted**: phase `'error'` → invoke Orchestrator LLM to decide (skip/escalate)

**`checkWorkflowCompletion(orchId)`**
- All phases `'done'` → workflow `'completed'`
- Any phase `'error'` with none running → workflow `'error'`

---

## Phase 4 — Orchestrator LLM Re-entry ✅ COMPLETE

After this phase: Orchestrator has its own LLM brain for judgment calls. Works with both engines.

### `src/renderer/stores/lib/orchestrator-llm.ts` (NEW ~100 lines)

**Engine-agnostic interface** — callers don't care which engine is underneath:

```typescript
interface OrchestratorBrain {
  invoke(prompt: string): Promise<string>
  destroy(): Promise<void>
}

function createSdkBrain(model, cwd): Promise<OrchestratorBrain>
function createCliBrain(cardId, sessionId): OrchestratorBrain
```

**SDK brain**: Creates own SDK engine via `sdkCreate()`. `invoke()` sends message, waits for idle, returns text. `destroy()` calls `sdkDestroy()`.

**CLI brain**: The orchestrator IS a CLI card. `invoke()` calls `sendCardMessage(cardId, prompt)` which resumes the CLI session via `--resume`. Waits for turn completion. Returns last assistant text from `card.messages`. `destroy()` is a no-op (card dismissal handles it).

**Shared logic** (engine-agnostic):
- **`buildDecisionPrompt(workflow, trigger, context)`** — builds prompt for each decision point
- **`parseOrchestratorAction(response)`** — extracts JSON action from LLM response
- System prompt instructs structured JSON output: `{ action: "approve_plan" | "generate_fix" | "skip_phase" | "workflow_complete" | "request_human", ... }`

**Decision points** (deterministic routing invokes LLM only here):
1. Plan received from Planner → LLM validates, approves, reorders phases
2. Review fails → LLM generates specific fix instructions for Dev
3. Retries exhausted → LLM decides: skip, escalate, or alternate approach
4. All phases complete → LLM generates summary

**Cleanup**: `dismissOrchestrator()` calls `brain.destroy()` + unsubscribes all watchers

---

## Phase 5 — Persistence ✅ COMPLETE

After this phase: Workflow state survives app restart.

### `src/main/workflow-manager.ts` (NEW ~80 lines)
- `saveWorkflow(projectPath, data)` → writes `.orbiter/workflows/{id}/workflow.json`
- `loadWorkflow(projectPath, id)` → reads
- `listWorkflows(projectPath)` → lists directories in `.orbiter/workflows/`
- `deleteWorkflow(projectPath, id)` → removes directory
- `writeContextFile(projectPath, workflowId, filename, content)` → writes phase context `.md` files
- `readContextFile(projectPath, workflowId, filename)` → reads (for restore)

Note: each workflow gets its own directory (`.orbiter/workflows/{id}/`) containing `workflow.json` + phase context `.md` files. This keeps everything self-contained.

### `src/main/ipc-handlers.ts` (MODIFY)
- Add `workflow:save`, `workflow:load`, `workflow:list`, `workflow:delete`, `workflow:write-context`, `workflow:read-context` handlers

### `src/preload/index.ts` (MODIFY)
- Expose 6 workflow API methods

### `src/renderer/stores/slices/orchestrator-slice.ts` (MODIFY)
- Auto-save workflow on every phase status change (2-second debounce)

### `src/renderer/stores/slices/session-slice.ts` (MODIFY)
- Serialize/restore `orchestrators` alongside other card types
- On restore: reload workflow state from `.orbiter/workflows/` if projectPath available

---

## Phase 6 — UI Polish ✅ COMPLETE

After this phase: Rich visualization of workflow progress.

### `src/renderer/components/Card/OrchestratorCard.tsx` (MODIFY — full UI)

**Header**: Workflow name, engine badge (SDK/CLI), status badge, elapsed time, total cost, pause/resume/cancel

**Phase list** (main body): Vertical list with per-phase:
- Status icon (spinner, check, X, retry loop)
- Name, assigned agent badge (clickable → `zoomToNode()`)
- Review verdict badge
- Retry count
- Expandable: description, success criteria, dev/review output summaries
- CLI path: link to context file in `.orbiter/workflows/`

**Timeline footer**: Horizontal progress bar with phase segments colored by status

### `src/renderer/components/Card/PhaseRow.tsx` (NEW ~60 lines)
- Single phase row component with status styling, expand/collapse, agent zoom link

---

## Files Summary

| Phase | File | Action |
|-------|------|--------|
| 1 | `src/shared/orchestrator-types.ts` | NEW |
| 1 | `src/renderer/stores/slices/orchestrator-slice.ts` | NEW |
| 1 | `src/renderer/stores/orbiter-store-types.ts` | MODIFY |
| 1 | `src/renderer/stores/orbiter-store.ts` | MODIFY |
| 1 | `src/renderer/stores/lib/position.ts` | MODIFY |
| 1 | `src/renderer/components/Card/OrchestratorCard.tsx` | NEW |
| 2 | `src/renderer/stores/lib/workflow-engine.ts` | NEW |
| 2 | `src/renderer/stores/slices/orchestrator-slice.ts` | EXTEND |
| 2 | `src/main/ipc-handlers.ts` | MODIFY |
| 2 | `src/preload/index.ts` | MODIFY |
| 3 | `src/renderer/stores/slices/orchestrator-slice.ts` | EXTEND |
| 4 | `src/renderer/stores/lib/orchestrator-llm.ts` | NEW |
| 5 | `src/main/workflow-manager.ts` | NEW |
| 5 | `src/main/ipc-handlers.ts` | MODIFY |
| 5 | `src/preload/index.ts` | MODIFY |
| 5 | `src/renderer/stores/slices/session-slice.ts` | MODIFY |
| 6 | `src/renderer/components/Card/OrchestratorCard.tsx` | EXTEND |
| 6 | `src/renderer/components/Card/PhaseRow.tsx` | NEW |

---

## Risks

1. **File conflicts**: Concurrent Dev agents editing same files. Mitigation: Orchestrator LLM's plan approval step identifies ownership per phase; phases touching same files run sequentially.
2. **Cost runaway**: Track `totalCostUsd`, expose in UI, add configurable cost ceiling.
3. **User dismisses agent**: `watchCardCompletion` watches for deletion, treats as error.
4. **Plan parsing fragility**: Lenient parser + LLM approval step as safety net. Falls back to single-phase if parsing fails.
5. **Engine cleanup**: `dismissOrchestrator()` calls `brain.destroy()` + unsubscribes all watchers + cleans up spawned cards.
6. **CLI context staleness**: Phase context files could become stale if plan changes. Mitigation: context files are always re-written before spawning a dev agent, never reused from previous attempts.

## Verification (per phase)

1. Create Orchestrator card (both SDK and CLI variants) on canvas, drag, resize, dismiss
2. Paste a plan → phases appear in UI → Dev cards spawn on canvas; CLI variant writes context files to `.orbiter/workflows/`
3. Dev completes → Reviewer spawns → pass/fail works → retry loop reuses existing dev/reviewer cards (both engines)
4. LLM invoked at decision points only, actions parsed correctly; CLI uses `--resume` for re-entry
5. Kill app → restart → workflow state restored from `.orbiter/workflows/`
6. Visual: phases update in real-time, click agent badge zooms to card, engine badge visible
