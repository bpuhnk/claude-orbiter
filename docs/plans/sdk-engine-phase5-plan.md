# SDK Engine Phase 5 — Canvas Composition

## Goal

Enable agent cards to pass outputs to other cards — manually (user-triggered) or automatically (completion-triggered). Build pipeline visualization, fan-out, feedback loops, and cross-engine handoff so users can compose multi-agent workflows visually on the canvas.

---

## What This Phase Delivers

- **Manual handoff** — right-click a message → "Send to card..." to forward output
- **Auto-forward on completion** — when Card A finishes, its output auto-sends to Card B
- **Auto-forward on artifact** — detect plans, reviews, test results and forward the specific artifact
- **Fan-out** — one card forwards to multiple targets simultaneously (max 5 concurrent, rest queued)
- **Feedback loops** — Reviewer → Implementer → Reviewer cycle with configurable max iterations
- **Pipeline visualization** — expanded/collapsed status view on the parent card
- **Handoff edges** — visually distinct canvas connections between agent cards
- **Queuing system** — if a target card is busy, queue the handoff with user-visible status and cancel option
- **Cross-engine handoff** — CLI cards and SDK cards can hand off to each other

## What This Phase Does NOT Deliver

- MCP tools — Phase 6
- Hooks — Phase 6
- Sub-agents (AgentTool) — Phase 6
- Context compaction — Phase 6

## Prerequisites

- Phase 1-3 complete (SDK engine with full tool support)
- Phase 4 complete (agent templates, card identity)

---

## Architecture

```
┌─────────────────────────────────────────────────────────────┐
│ Canvas                                                      │
│                                                             │
│  ┌──────────┐  handoff edge  ┌──────────────┐  handoff     │
│  │ Planner  │───────────────▶│ Implementer  │──────────┐   │
│  │ (idle)   │                │ (running)    │          │   │
│  └──────────┘                └──────────────┘          │   │
│                                                        │   │
│                              ┌──────────────┐          │   │
│                              │ Reviewer     │◀─────────┘   │
│                              │ (queuing...) │              │
│                              └──────────────┘              │
│                                                             │
└─────────────────────────────────────────────────────────────┘
        │                              │
        ▼                              ▼
┌─────────────────────────────────────────────────────────────┐
│ Pipeline Orchestrator (main process)                        │
│                                                             │
│  Manages:                                                   │
│  - Handoff connections (source → target, mode, transform)   │
│  - Execution queue (target busy → queue with cancel)        │
│  - Fan-out concurrency (max 5 parallel, rest queued)        │
│  - Feedback loop iteration tracking (max cycles)            │
│  - Message extraction from source card                      │
│  - Transform prompt application                             │
│  - Pipeline state (which step, what was passed)             │
│                                                             │
└─────────────────────────────────────────────────────────────┘
```

---

## 1. Handoff Connection Model

### Data Structure

```typescript
// src/shared/handoff-types.ts

export interface HandoffConnection {
  id: string                        // unique connection ID
  sourceCardId: string              // card that produces output
  targetCardId: string              // card that receives output
  mode: HandoffMode
  transformPrompt?: string          // wraps the content before sending
  maxIterations?: number            // for feedback loops (default: 2)
  iterationCount: number            // current iteration in a feedback loop
  status: HandoffStatus
  queuedMessage?: string            // message waiting to be delivered
}

export type HandoffMode =
  | 'manual'                        // user triggers via right-click
  | 'auto-on-completion'            // triggers when source card goes idle
  | 'auto-on-artifact'              // triggers when source produces a matching artifact

export type HandoffStatus =
  | 'idle'                          // connection exists, nothing happening
  | 'waiting'                       // waiting for source to complete
  | 'delivering'                    // extracting and sending message
  | 'queuing'                       // target is busy, message queued
  | 'delivered'                     // message was delivered
  | 'cancelled'                     // user cancelled a queued handoff
  | 'max-iterations'                // feedback loop hit its limit
```

### Template-Specific Transform Prompts

Each template has a default transform prompt used when its output is handed off:

```typescript
const TEMPLATE_TRANSFORMS: Record<string, string> = {
  planner: 'Implement the following plan step by step:\n\n{content}',
  reviewer: 'Address the following review findings:\n\n{content}',
  'security-auditor': 'Fix the following security issues in order of severity:\n\n{content}',
  debugger: 'The root cause has been identified. Fix the following issue:\n\n{content}',
  'test-writer': 'The following tests were written. Review and verify they pass:\n\n{content}',
  researcher: 'Based on the following research, proceed with implementation:\n\n{content}',
}

// {content} is replaced with the source card's output
// If no template-specific transform exists, content is sent as-is
```

Users can override the transform prompt per connection in the handoff setup UI.

---

## 2. Creating Handoff Connections

### Drag to Connect

React Flow's built-in connection system: drag from a source handle on Card A to a target handle on Card B.

**Handle placement:**
- Output handle: right side of card (or bottom)
- Input handle: left side of card (or top)
- Handles only appear on hover to keep the UI clean

When a connection is created:

```
┌──────────────────────────────────────────────┐
│ Set up handoff                               │
│                                              │
│ From: 📋 Planner                             │
│ To:   🔨 Implementer                         │
│                                              │
│ When to hand off:                            │
│ ○ Manual only (right-click to send)          │
│ ● Auto when Planner completes                │
│ ○ Auto when Planner produces a plan          │
│                                              │
│ Transform prompt:                            │
│ ┌──────────────────────────────────────────┐ │
│ │ Implement the following plan step by     │ │
│ │ step:                                    │ │
│ │                                          │ │
│ │ {content}                                │ │
│ └──────────────────────────────────────────┘ │
│ (auto-filled from Planner template)          │
│                                              │
│ ☐ Enable feedback loop back to source        │
│   Max iterations: [2__]                      │
│                                              │
│              [Cancel]  [Connect]             │
└──────────────────────────────────────────────┘
```

### Handoff Edge Styling

Handoff edges look different from project→child edges:

| Edge Type | Style | Color |
|-----------|-------|-------|
| Project → child card | Dashed, thin | `canvas.edgeInactive` (white/12%) |
| Handoff (idle) | Solid, medium, with arrow | `accent.muted` (purple) |
| Handoff (active/delivering) | Solid, medium, animated dash, with arrow | `accent.primary` (red/pink) |
| Handoff (queuing) | Solid, medium, pulsing, with arrow | `status.warning` (yellow) |

Arrow on the target end indicates direction of data flow.

---

## 3. Manual Handoff

Right-click any assistant message in a card → "Send to card...":

```
┌─────────────────────────────┐
│ Send to...                  │
│                             │
│ 🔨 Implementer              │
│ 🔍 Reviewer                 │
│ 🐛 Debugger                 │
│ ─────────────────           │
│ + New card from template... │
└─────────────────────────────┘
```

**Behaviors:**
- Lists all other cards on the canvas (any engine type)
- If the message is on a card with handoff connections, those targets are listed first
- "New card from template..." opens the template picker, spawns the card, then sends the message
- The selected message text becomes the user message on the target card
- If a transform prompt exists for this connection, it's applied

**Also accessible via:**
- Command palette: `Handoff: Send Output to...`
- Drag message bubble onto another card (stretch goal, complex UX)

---

## 4. Auto-Forward on Completion

When Card A's status changes from `running` → `idle`:

1. Pipeline orchestrator checks: does Card A have any `auto-on-completion` handoff connections?
2. If yes: extract the last assistant message from Card A
3. Apply the transform prompt (if configured)
4. Check if target Card B is busy:
   - **Idle** → deliver the message immediately, Card B starts processing
   - **Running** → queue the message, show "Queuing..." on the connection and in Card B's header
5. Emit notification: "Planner completed → forwarding to Implementer"

### Message Extraction

```typescript
function extractHandoffMessage(card: CardState): string {
  // Get the last assistant message
  const messages = card.messages || []
  const lastAssistant = [...messages].reverse().find(m => m.role === 'assistant')

  if (!lastAssistant) return ''

  // For text-only responses: return the full text
  if (typeof lastAssistant.content === 'string') return lastAssistant.content

  // For responses with tool use: extract just the text blocks (skip tool_use/tool_result)
  if (Array.isArray(lastAssistant.content)) {
    return lastAssistant.content
      .filter(block => block.type === 'text')
      .map(block => block.text)
      .join('\n\n')
  }

  return ''
}
```

---

## 5. Auto-Forward on Artifact

More intelligent than "on completion" — detects specific output types:

```typescript
type ArtifactType = 'plan' | 'review' | 'test-results' | 'error-analysis' | 'documentation'

const ARTIFACT_PATTERNS: Record<ArtifactType, RegExp[]> = {
  'plan': [
    /## (Implementation )?Plan/i,
    /### Step \d/i,
    /## Phase \d/i,
  ],
  'review': [
    /## (Code )?Review/i,
    /### Findings/i,
    /severity:\s*(critical|high|medium|low)/i,
  ],
  'test-results': [
    /Tests?\s+(passed|failed)/i,
    /\d+ passing.*\d+ failing/i,
  ],
  'error-analysis': [
    /## Root Cause/i,
    /### Diagnosis/i,
  ],
  'documentation': [
    /^#\s+/m,  // starts with a markdown heading
  ],
}

function detectArtifact(text: string): ArtifactType | null {
  for (const [type, patterns] of Object.entries(ARTIFACT_PATTERNS)) {
    if (patterns.some(p => p.test(text))) return type as ArtifactType
  }
  return null
}
```

When an artifact is detected in a streaming response, the handoff triggers with just the artifact content rather than the full message.

---

## 6. Queuing System

When a handoff target is busy:

```typescript
interface HandoffQueue {
  entries: HandoffQueueEntry[]
}

interface HandoffQueueEntry {
  id: string
  connectionId: string             // which handoff connection
  message: string                  // the content to deliver
  transformedMessage: string       // after transform prompt applied
  sourceCardId: string
  targetCardId: string
  queuedAt: number                 // timestamp
  status: 'queued' | 'delivering' | 'cancelled'
}
```

**UI indicators:**

On the target card header:
```
┌─────────────────────────────────────────────┐
│ 🔨 Implementer         sonnet  ⚙  ✕        │
│ ⏳ 1 message queued from Planner [Cancel]   │
│ ─────────────────────────────────────────── │
```

On the connection edge: pulsing yellow with "Queuing..." label.

**Delivery:** When the target card becomes idle, the oldest queued message is delivered automatically. If multiple messages are queued, they're delivered one at a time (FIFO).

**Cancel:** User clicks [Cancel] on the queued message → entry removed from queue, connection status returns to idle.

---

## 7. Fan-Out

One source card forwards to multiple targets:

```
                    ┌──────────────┐
               ┌───▶│ 🛡️ Security  │
               │    └──────────────┘
┌──────────┐   │    ┌──────────────┐
│ 📋 Plan  │───┼───▶│ 🔍 Reviewer  │
└──────────┘   │    └──────────────┘
               │    ┌──────────────┐
               └───▶│ ⚡ Perf      │
                    └──────────────┘
```

**Concurrency:**
- Max 5 targets start simultaneously
- Targets beyond 5 are queued with "Queuing..." status
- As running targets finish, queued targets start
- Configurable limit in settings (default: 5, min: 1, max: 10)

**Same message:** All targets receive the same source message (each gets their own copy with their connection's transform prompt applied).

**Results:** Each target works independently. No automatic result aggregation in Phase 5 — the user reads each card's output individually. Future enhancement: auto-summarize fan-out results into a single card.

---

## 8. Feedback Loops

Bidirectional handoff between two cards with iteration limits:

```
┌──────────────┐  findings   ┌──────────────┐
│ 🔍 Reviewer  │────────────▶│ 🔨 Implement │
│              │             │              │
│              │◀────────────│              │
│              │  fixes      │              │
└──────────────┘             └──────────────┘

Max iterations: 2
After max: Reviewer → User (final report)
```

### Configuration

When creating a feedback loop (two handoff connections forming a cycle):

```
┌──────────────────────────────────────────────┐
│ Feedback Loop Detected                       │
│                                              │
│ Reviewer → Implementer → Reviewer            │
│                                              │
│ Max review cycles: [2__]                     │
│                                              │
│ Exit condition:                              │
│ ● After max cycles, show final in Reviewer   │
│ ○ When Reviewer approves (detects "APPROVED")│
│                                              │
│ What happens after loop ends:                │
│ ● Notify user with final Reviewer output     │
│ ○ Auto-forward to another card: [___▼]       │
│                                              │
│              [Cancel]  [Set Up]              │
└──────────────────────────────────────────────┘
```

### Iteration Tracking

```typescript
// On the handoff connection
{
  maxIterations: 2,
  iterationCount: 0,  // incremented each time the cycle completes
}

// When the cycle completes one full round:
//   Reviewer → Implementer → back to Reviewer = 1 iteration

// When iterationCount >= maxIterations:
//   Stop the loop
//   Set connection status to 'max-iterations'
//   Notify user: "Review loop completed (2/2 cycles). Final report in Reviewer card."
```

### Early Exit (Smart Detection)

The Reviewer's system prompt includes: "If all issues from the previous review have been addressed satisfactorily, respond with 'REVIEW APPROVED' and provide a final summary."

```typescript
function shouldExitLoop(message: string): boolean {
  const exitPatterns = [
    /REVIEW APPROVED/i,
    /all issues.*resolved/i,
    /no (remaining|outstanding) issues/i,
    /LGTM/i,
  ]
  return exitPatterns.some(p => p.test(message))
}
```

When detected: loop exits early, notification sent, same as max-iterations behavior.

---

## 9. Pipeline Visualization

### Pipeline State

```typescript
interface PipelineState {
  id: string
  name: string                      // auto-generated: "Planner → Implementer → Reviewer"
  steps: PipelineStep[]
  currentStepIndex: number
  status: 'idle' | 'running' | 'completed' | 'error' | 'paused'
  startedAt?: number
  completedAt?: number
}

interface PipelineStep {
  cardId: string
  cardName: string
  cardIcon: string
  status: 'pending' | 'running' | 'completed' | 'error' | 'queuing' | 'skipped'
  startedAt?: number
  completedAt?: number
  iterationInfo?: {                 // for feedback loop steps
    current: number
    max: number
  }
}
```

### Expanded Pipeline View

Shown when user clicks the pipeline indicator on the parent card:

```
┌─────────────────────────────────────────────────┐
│ 📋 Planner                           ⚙  ✕      │
│─────────────────────────────────────────────────│
│ Pipeline: Plan → Implement → Review        [▴]  │
│                                                 │
│ ┌─────────┐     ┌──────────────┐     ┌────────┐│
│ │ ✅ Done  │────▶│ ⏳ Running   │────▶│ ⏸ Next ││
│ │ Planner │     │ Implementer  │     │Reviewer││
│ │ 45s     │     │ 1m 23s...    │     │        ││
│ └─────────┘     └──────────────┘     └────────┘│
│                                                 │
│ Handed off: "Implement the following plan..."   │
│─────────────────────────────────────────────────│
│                                                 │
│  (Planner conversation content below)           │
│                                                 │
└─────────────────────────────────────────────────┘
```

Each step shows:
- Template icon
- Card name
- Status icon (✅ done, ⏳ running, ⏸ pending, ❌ error, 🔄 loop iteration)
- Duration
- Connection arrows between steps

"Handed off" shows a preview of what was sent to the current step.

### Collapsed Pipeline View

```
┌─────────────────────────────────────────────────┐
│ 📋 Planner                           ⚙  ✕      │
│ Pipeline: step 2/3 — Implementer running   [▾]  │
│─────────────────────────────────────────────────│
│                                                 │
│  (Planner conversation content)                 │
│                                                 │
└─────────────────────────────────────────────────┘
```

Single line: "step X/Y — {card name} {status}". Click ▾ to expand.

### Feedback Loop in Pipeline View

```
│ ┌─────────┐     ┌──────────────┐     ┌────────┐│
│ │ ✅ Done  │────▶│ ✅ Done      │────▶│🔄 Rev  ││
│ │ Planner │     │ Implementer  │  ┌──│ 1/2    ││
│ │         │     │              │◀─┘  │        ││
│ └─────────┘     └──────────────┘     └────────┘│
│                                                 │
│ Review loop: cycle 1 of 2                       │
```

The 🔄 icon and "1/2" label indicate the current iteration of the feedback loop.

---

## 10. Cross-Engine Handoff

CLI cards and SDK cards can hand off to each other. The handoff boundary is always a plain text string:

```typescript
function extractHandoffText(card: CardState): string {
  // Works for both CLI and SDK cards
  // CLI cards: last assistant message from ConversationMessage[]
  // SDK cards: last assistant message from Anthropic.MessageParam[]
  // Both ultimately produce a text string

  if (card.engineType === 'cli') {
    return extractFromCliCard(card)
  }
  if (card.engineType === 'sdk') {
    return extractFromSdkCard(card)
  }
  return ''
}

function deliverHandoff(targetCard: CardState, message: string): void {
  // Send as the next user message, regardless of engine type
  if (targetCard.engineType === 'cli') {
    window.api.sendMessage(targetCard.processId, message)
  }
  if (targetCard.engineType === 'sdk') {
    window.api.sdkSendMessage(targetCard.engineId!, message)
  }
}
```

No translation layer needed. Text in, text out.

---

## 11. Pipeline Orchestrator

**File:** `src/main/pipeline-orchestrator.ts`

Central coordinator that manages all active pipelines and handoff connections:

```typescript
class PipelineOrchestrator {
  private connections: Map<string, HandoffConnection> = new Map()
  private queues: Map<string, HandoffQueueEntry[]> = new Map()  // per target card
  private pipelines: Map<string, PipelineState> = new Map()

  /** Register a handoff connection between two cards */
  addConnection(connection: HandoffConnection): void

  /** Remove a connection (and cancel any queued messages) */
  removeConnection(connectionId: string): void

  /** Called when a card completes (status → idle) */
  onCardCompleted(cardId: string): void {
    // 1. Check for auto-forward connections from this card
    // 2. Extract message from the card
    // 3. Apply transform prompt
    // 4. For each target:
    //    - If target idle: deliver immediately
    //    - If target busy: queue with notification
    // 5. For fan-out: respect concurrency limit
    // 6. For feedback loops: check iteration count
    // 7. Update pipeline state
  }

  /** Called when a queued target becomes idle */
  onTargetAvailable(cardId: string): void {
    // Deliver oldest queued message for this target
  }

  /** User triggers manual handoff */
  manualHandoff(sourceCardId: string, targetCardId: string, message: string): void

  /** User cancels a queued handoff */
  cancelQueuedHandoff(queueEntryId: string): void

  /** Get pipeline state for UI rendering */
  getPipelineState(parentCardId: string): PipelineState | null

  /** Detect feedback loops in connections */
  private detectCycles(): FeedbackLoop[]

  /** Check if a feedback loop should exit */
  private checkLoopExit(connection: HandoffConnection, message: string): boolean
}
```

---

## Files to Create

| File | Purpose |
|------|---------|
| `src/shared/handoff-types.ts` | HandoffConnection, PipelineState, queue types |
| `src/main/pipeline-orchestrator.ts` | Central handoff/pipeline coordination |
| `src/renderer/components/Canvas/HandoffEdge.tsx` | Custom React Flow edge for handoff connections |
| `src/renderer/components/Canvas/HandoffSetupDialog.tsx` | Configure handoff mode, transform, loop settings |
| `src/renderer/components/Card/PipelineIndicator.tsx` | Expanded/collapsed pipeline view in card header |
| `src/renderer/components/Card/QueueIndicator.tsx` | "Queuing..." status with cancel button |
| `src/renderer/components/Card/HandoffContextMenu.tsx` | Right-click "Send to card..." menu |
| `src/renderer/stores/pipeline-store.ts` | Pipeline state management for renderer |

## Files to Modify

| File | Change |
|------|--------|
| `src/renderer/components/Canvas/Canvas.tsx` | Register HandoffEdge type, handle connection creation, add handoff handles to cards |
| `src/renderer/components/Card/CardHeader.tsx` | Show PipelineIndicator and QueueIndicator |
| `src/renderer/components/Card/CardBody.tsx` | "Send to card..." context menu on assistant messages |
| `src/renderer/stores/orbiter-store.ts` | Handoff connections in state, card completion triggers orchestrator |
| `src/main/ipc-handlers.ts` | Handoff IPC: create/remove connection, manual handoff, cancel queue, get pipeline state |
| `src/preload/index.ts` | Handoff API methods |
| `src/shared/types.ts` | Pipeline + handoff types on OrbiterAPI |
| `src/renderer/components/CommandPalette/commands.ts` | Handoff commands |
| Settings panel | Fan-out concurrency limit setting |

---

## Command Palette Integration

```typescript
// ─── Handoff ───
commands.push({
  id: 'handoff-send',
  label: 'Handoff: Send Output to Card...',
  category: 'Handoff',
  keywords: 'send forward pipe handoff transfer',
  action: () => state.openHandoffPicker(state.selectedCardId),
})

commands.push({
  id: 'handoff-setup',
  label: 'Handoff: Set Up Connection...',
  category: 'Handoff',
  keywords: 'connect pipeline auto-forward',
  action: () => state.openHandoffSetup(state.selectedCardId),
})

commands.push({
  id: 'handoff-cancel-queue',
  label: 'Handoff: Cancel Queued Messages',
  category: 'Handoff',
  keywords: 'cancel queue stop',
  action: () => state.cancelAllQueuedHandoffs(state.selectedCardId),
})

// Dynamic: quick send to connected cards
const card = state.cards[state.selectedCardId]
if (card) {
  const connections = pipelineStore.getState().getConnectionsFrom(card.id)
  for (const conn of connections) {
    const target = state.cards[conn.targetCardId]
    if (target) {
      commands.push({
        id: `handoff:quick:${conn.id}`,
        label: `Handoff: Send to ${target.icon} ${target.label}`,
        category: 'Handoff',
        keywords: `forward ${target.label}`,
        action: () => state.executeManualHandoff(conn.id),
      })
    }
  }
}
```

---

## Resolved Questions

| # | Question | Decision |
|---|----------|----------|
| 1 | What is a handoff? | **Both branching and delegation.** Same mechanism (output → input), difference is manual vs auto trigger. |
| 2 | Transform prompts | **Template-specific defaults** with user override per connection. Planner wraps with "Implement this:", Reviewer with "Address these findings:", etc. |
| 3 | Handoff edge styling | **Distinct from project edges.** Solid with arrow, colored by status (purple idle, red active, yellow queuing). |
| 4 | Auto-forward modes | **All three.** Manual, auto-on-completion, auto-on-artifact. Built in Phase 5. |
| 5 | Target busy | **Queue with notification.** "Queuing..." shown on card header and edge. User can cancel. FIFO delivery when target becomes idle. |
| 6 | Pipeline visualization | **Toggleable expanded/collapsed view on parent card.** Expanded: step boxes with arrows and status. Collapsed: single line "step 2/3 — Implementer running". |
| 7 | Fan-out parallelism | **Parallel with concurrency limit.** Default 5, configurable 1-10 in settings. Beyond limit queued. |
| 8 | Cross-engine handoff | **No translation layer.** Handoff boundary is always plain text. CLI and SDK cards both produce/consume text. |
| 9 | Feedback loops | **Reviewer → Implementer → Reviewer → User.** Max iterations configurable (default 2). Early exit on "REVIEW APPROVED" detection. After loop: notify user with final output. |
| 10 | Pipeline UI | **Expanded: step boxes with arrows/status/duration. Collapsed: single status line.** Toggle with ▾/▴ on the parent card header. |

---

## Estimated Effort

| Task | Effort |
|------|--------|
| Handoff types + data model | 0.5 day |
| Pipeline orchestrator (connections, queuing, fan-out, loops) | 3 days |
| Handoff edge component (React Flow custom edge) | 1.5 days |
| Handoff setup dialog (mode, transform, loop config) | 1.5 days |
| Manual handoff (context menu, card picker) | 1 day |
| Auto-forward on completion | 1 day |
| Auto-forward on artifact (detection patterns) | 1 day |
| Queuing system + cancel UI | 1 day |
| Pipeline visualization (expanded/collapsed) | 2 days |
| Feedback loop tracking + early exit detection | 1 day |
| Cross-engine handoff (text extraction for CLI + SDK) | 0.5 day |
| Pipeline store + IPC handlers | 1 day |
| Command palette integration | 0.5 day |
| Testing (handoff, queuing, fan-out, loops, pipeline UI) | 2.5 days |
| **Total** | **~18 days** |

---

## Testing Plan

| Test | Type | What It Validates |
|------|------|-------------------|
| Manual handoff sends message to target card | E2E | Basic handoff |
| Manual handoff applies transform prompt | Unit | Transform application |
| Auto-forward triggers on card completion | Integration | Completion detection |
| Auto-forward applies correct template transform | Unit | Template-specific transforms |
| Artifact detection matches plan patterns | Unit | Regex patterns |
| Artifact detection matches review patterns | Unit | Regex patterns |
| Queue: message queued when target busy | Integration | Queue creation |
| Queue: message delivered when target becomes idle | Integration | Queue drain |
| Queue: user can cancel queued message | E2E | Cancel flow |
| Fan-out: 3 targets start simultaneously | Integration | Parallel dispatch |
| Fan-out: 6th target queued (limit 5) | Integration | Concurrency limit |
| Fan-out: queued target starts when another finishes | Integration | Queue promotion |
| Feedback loop: completes 2 iterations and stops | Integration | Iteration tracking |
| Feedback loop: exits early on APPROVED | Integration | Smart exit |
| Feedback loop: notifies user on completion | E2E | Notification |
| Pipeline view: shows correct step status | E2E | UI rendering |
| Pipeline view: toggle expanded/collapsed | E2E | Toggle interaction |
| Cross-engine: CLI card hands off to SDK card | Integration | Cross-engine |
| Cross-engine: SDK card hands off to CLI card | Integration | Cross-engine |
| Handoff edge: correct styling per status | E2E | Visual styling |
| Connection setup dialog: saves configuration | E2E | Dialog flow |
