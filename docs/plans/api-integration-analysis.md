# Direct API Integration Analysis — Claude Orbiter

## Source Analyzed

Claude Code source from `collection-claude-code-source-code` — a decompiled/extracted version of the Claude Code CLI.

---

## Executive Summary

The Claude Code source is a ~50,000+ line TypeScript codebase with a well-layered architecture. The core engine (agentic loop, tools, permissions, MCP, hooks) is **architecturally separable** from the CLI shell (Ink terminal UI, stdin/stdout, process lifecycle). However, the separation is not clean — it would require significant refactoring, not just import swapping.

**Bottom line: It's feasible but it's a 2-3 month project, not a weekend hack.**

---

## Architecture Layers (from most to least portable)

```
┌─────────────────────────────────────────────────┐
│ Layer 5: CLI Shell (NOT portable)               │
│  Ink (React for terminals), stdin/stdout,       │
│  readline, SIGINT handlers, ANSI rendering      │
│  Files: main.tsx (4,683 lines),                 │
│         interactiveHelpers.tsx (57KB),           │
│         cli/print.ts (212KB)                    │
├─────────────────────────────────────────────────┤
│ Layer 4: Session & Persistence (portable)       │
│  Append-only transcript, session resume,        │
│  cost tracking, message serialization           │
│  Files: sessionStorage.ts, sessionRestore.ts    │
├─────────────────────────────────────────────────┤
│ Layer 3: Tool System (mostly portable)          │
│  40+ tools, permission system, classifier,      │
│  concurrency partitioning, tool hooks           │
│  Files: tools.ts, Tool.ts, toolExecution.ts,    │
│         toolOrchestration.ts, permissions/       │
├─────────────────────────────────────────────────┤
│ Layer 2: Agentic Loop (portable)                │
│  query loop, context compaction, recovery,      │
│  streaming tool executor                        │
│  Files: query.ts (1,729 lines)                  │
├─────────────────────────────────────────────────┤
│ Layer 1: API Client (fully portable)            │
│  Anthropic SDK, streaming, retry, auth,         │
│  multi-provider (1P, Bedrock, Vertex, Foundry)  │
│  Files: services/api/claude.ts (3,419 lines),   │
│         client.ts, withRetry.ts                 │
├─────────────────────────────────────────────────┤
│ Layer 0: Settings & Config (fully portable)     │
│  JSON settings, merge hierarchy, Zod schemas,   │
│  CLAUDE.md loading, frontmatter parsing         │
│  Files: utils/settings/, config.ts              │
└─────────────────────────────────────────────────┘
```

---

## What Each Layer Contains

### Layer 0: Settings & Config — Fully Portable
- **Effort to integrate:** Low (1-2 days)
- Settings loading from `~/.claude/settings.json`, `.claude/settings.json`, `.claude/settings.local.json`
- Zod schema validation
- Merge hierarchy (policy > local > project > user)
- CLAUDE.md discovery and frontmatter parsing
- **No CLI coupling.** Pure file I/O and JSON parsing.

### Layer 1: API Client — Fully Portable
- **Effort to integrate:** Low (2-3 days)
- `@anthropic-ai/sdk` wrapper with streaming
- Multi-provider support (Anthropic direct, AWS Bedrock, Google Vertex, Azure Foundry)
- Retry logic with exponential backoff, jitter, model fallback
- Rate limit handling (429), overload handling (529)
- OAuth token refresh
- **No CLI coupling.** Pure HTTP/SDK calls.

### Layer 2: Agentic Loop — Portable with Minor Refactoring
- **Effort to integrate:** Medium (1-2 weeks)
- `query.ts` — 1,729 line async generator that orchestrates the full agent cycle
- State machine with recovery paths (context collapse, reactive compact, max-token escalation)
- Streaming tool executor (runs tools while model is still streaming)
- Uses `async function*` generators throughout — callers consume via `for await`
- **CLI coupling:** Abort signal comes from SIGINT handler. Would need to wire to Orbiter's card-level abort instead. The `yield` pattern for streaming messages maps well to Orbiter's existing event-based card updates.

### Layer 3: Tool System — Mostly Portable, Heaviest Lift
- **Effort to integrate:** High (4-6 weeks)
- 40+ tools with individual implementations
- Permission system: 25+ files, ~1,500 lines of core logic
- Tool-specific security: BashTool alone has 271KB of permission/security modules
- Concurrency partitioning (read-only parallel, mutations serial)

**Per-tool portability:**

| Tool | Lines | Portability | Blockers |
|------|-------|-------------|----------|
| BashTool | 1,143 + 271KB security | High | Uses `child_process.spawn()` — works in Electron main process |
| FileReadTool | 39K | High | Pure `fs` operations — works in Electron |
| FileEditTool | 625 | High | Pure `fs` operations |
| FileWriteTool | 434 | High | Pure `fs` operations |
| GlobTool | 198 | High | Delegates to ripgrep — needs rg binary bundled |
| GrepTool | 20K | High | Delegates to ripgrep — needs rg binary bundled |
| WebFetchTool | 434 | High | HTTP fetch + HTML→Markdown — fully portable |
| WebSearchTool | 435 | Medium | Depends on Tavily API key/service |
| AgentTool | Complex | Medium | Recursive agent spawning — needs careful lifecycle management |
| AskUserQuestion | N/A | Low | Requires interactive UI — would need Orbiter dialog integration |
| NotebookEdit | N/A | Medium | Jupyter kernel interaction |

**Key dependency: ripgrep (`rg`).** GlobTool and GrepTool delegate to the `rg` binary. Orbiter would need to bundle it (it's ~5MB, MIT licensed, available for all platforms).

**Permission system portability:** The permission logic itself is pure TypeScript with no CLI coupling. The only interactive piece is the "ask user" flow — currently rendered as a terminal dialog, would need to become an Orbiter IPC call that shows a permission dialog in the renderer.

### Layer 4: Session & Persistence — Portable
- **Effort to integrate:** Low-Medium (3-5 days)
- Append-only JSONL transcript
- Session resume via message replay
- Cost tracking per message
- **Minor coupling:** Session directory defaults to `~/.claude/sessions/{id}/`. Would use the same location for compatibility with CLI sessions, or a custom Orbiter path.

### Layer 5: CLI Shell — NOT Portable (Replace Entirely)
- **Effort:** 0 (we don't port this — Orbiter IS the replacement)
- Ink (React for terminals) — 100% replaced by Orbiter's React UI
- stdin/stdout streaming — replaced by IPC events to card renderer
- SIGINT handling — replaced by card-level abort buttons
- Markdown→ANSI rendering — replaced by Orbiter's existing markdown renderer
- REPL loop — replaced by card message input

---

## Integration Strategy

### Option A: Embedded Engine (Recommended)

Run the agentic engine **inside Electron's main process** as a library, not as a spawned CLI process.

```
┌─────────────────────────────────────────────────────────────┐
│ Electron Main Process                                       │
│                                                             │
│  ┌──────────────────────────────────────────────────┐       │
│  │ Orbiter Engine (extracted from Claude Code)      │       │
│  │                                                  │       │
│  │  ┌──────────┐  ┌──────────┐  ┌───────────────┐  │       │
│  │  │ API      │  │ Agentic  │  │ Tool System   │  │       │
│  │  │ Client   │──│ Loop     │──│ + Permissions  │  │       │
│  │  │ (SDK)    │  │ (query)  │  │ + Hooks        │  │       │
│  │  └──────────┘  └──────────┘  └───────────────┘  │       │
│  │       │              │              │            │       │
│  │       │              │              ▼            │       │
│  │       │              │        ┌───────────┐      │       │
│  │       │              │        │ MCP Client │      │       │
│  │       │              │        └───────────┘      │       │
│  │       │              │                           │       │
│  └───────│──────────────│───────────────────────────┘       │
│          │              │                                   │
│          │    IPC Events (streaming messages,                │
│          │    tool use, permission requests)                 │
│          │              │                                   │
└──────────│──────────────│───────────────────────────────────┘
           │              │
           ▼              ▼
┌─────────────────────────────────────────────────────────────┐
│ Electron Renderer (Orbiter UI)                              │
│                                                             │
│  Cards render streaming text, tool use, permission dialogs  │
│  User input → IPC → engine.sendMessage()                    │
└─────────────────────────────────────────────────────────────┘
```

**Advantages:**
- No CLI process overhead (no spawn, no JSON stream parsing)
- Direct access to tool results, intermediate state
- Permission dialogs can be native Orbiter UI
- Tighter integration with canvas (show tool execution live)
- Single process = simpler lifecycle management
- Can still support CLI mode alongside (user choice per card)

**Disadvantages:**
- Large upfront refactoring investment
- Must maintain fork as Claude Code evolves
- Tools run in main process (security consideration)

### Option B: Hybrid (Pragmatic Near-Term)

Keep the CLI for full agentic work. Add a lightweight API-direct mode for simple chat.

```
Card Type:       CLI Card (existing)     │  Chat Card (new)
Engine:          Claude CLI process      │  @anthropic-ai/sdk direct
Tools:           Full (40+)             │  None
Permissions:     Full system             │  N/A
MCP:             Full                    │  N/A
Use Case:        Coding, file edits     │  Q&A, planning, explanations
Effort:          Done                    │  1-2 weeks
```

**Advantages:**
- Minimal effort for immediate value
- No maintenance burden (CLI gets updates from Anthropic)
- Chat cards are instant-start (no process spawn)
- Can evolve toward Option A incrementally

### Option C: Incremental Engine Extraction

Start with Option B, then progressively extract CLI components into Orbiter:

1. **Phase 1** (weeks 1-2): Chat Card with direct API (no tools)
2. **Phase 2** (weeks 3-4): Add read-only tools (Read, Glob, Grep) — safe, no permissions needed
3. **Phase 3** (weeks 5-8): Add write tools (Edit, Write, Bash) + permission system
4. **Phase 4** (weeks 9-12): Add MCP, hooks, sub-agents, context compaction

Each phase is independently useful and shippable.

---

## Authentication Strategy

### How Claude CLI Auth Works

The CLI does NOT require an API key for Pro/Max subscribers. It uses **OAuth** — users sign in once via `claude login` and OAuth tokens are stored locally in `~/.claude/`. The tokens are refreshed automatically. Billing goes through the user's Anthropic subscription.

From the source (`services/api/client.ts`):
- Lines 131-132: Check and refresh OAuth tokens
- Lines 135-136: Configure API key headers only if not an OAuth subscriber
- Lines 141-152: Build client options (timeout, headers, User-Agent)
- Lines 153+: Provider-specific initialization (1P, Bedrock, Vertex, Foundry)

### Auth Providers (from source)

| Provider | Auth Method | Billing |
|----------|-------------|---------|
| **Anthropic Direct (1P)** | OAuth tokens OR `ANTHROPIC_API_KEY` | Subscription or pay-per-token |
| **AWS Bedrock** | AWS credentials (`AWS_ACCESS_KEY_ID` + `AWS_SECRET_ACCESS_KEY` + `AWS_REGION`) | AWS account |
| **Google Vertex AI** | GCP credentials + `ANTHROPIC_VERTEX_PROJECT_ID` | GCP account |
| **Azure Foundry** | `ANTHROPIC_FOUNDRY_API_KEY` or Azure AD | Azure account |

All four providers are already implemented in the source and fully portable — they're just SDK initialization with different credentials.

### Orbiter Auth Strategy: Three Tiers

**Tier 1: Reuse CLI OAuth tokens (zero setup for existing CLI users)**
- Read OAuth tokens from `~/.claude/` (same location the CLI uses)
- Pass to `@anthropic-ai/sdk` via custom auth headers
- Token refresh uses the same logic as the CLI
- Billing goes through the user's existing Pro/Max subscription — no additional cost
- Requires: user has run `claude login` at least once
- This is the **default and recommended** path

**Tier 2: Direct API key (standalone, no CLI dependency)**
- User provides `ANTHROPIC_API_KEY` in Orbiter settings
- Stored securely via Electron's `safeStorage` API (encrypted at rest)
- Billing goes to their Anthropic API console account (pay-per-token)
- Works without the CLI installed at all
- Useful for: teams with shared API keys, CI environments, users who prefer API billing

**Tier 3: Cloud provider credentials (enterprise)**
- AWS Bedrock, Google Vertex, or Azure Foundry credentials
- Configured in Orbiter settings (region, project ID, access keys)
- Billing goes through the user's cloud provider account
- Useful for: enterprises with existing cloud agreements, data residency requirements

### Auth Resolution Order

```typescript
// src/main/auth-manager.ts

async function resolveAuth(): Promise<AuthConfig> {
  // 1. Check for provider override in Orbiter settings
  const provider = settingsManager.get('auth.provider')
  
  if (provider === 'bedrock') {
    return buildBedrockAuth(settingsManager.get('auth.bedrock'))
  }
  if (provider === 'vertex') {
    return buildVertexAuth(settingsManager.get('auth.vertex'))
  }
  if (provider === 'foundry') {
    return buildFoundryAuth(settingsManager.get('auth.foundry'))
  }
  if (provider === 'api-key') {
    const key = await safeStorage.decrypt(settingsManager.get('auth.encryptedApiKey'))
    return { type: 'api-key', apiKey: key }
  }

  // 2. Default: try CLI OAuth tokens
  const oauthTokens = await readCliOAuthTokens()  // reads ~/.claude/
  if (oauthTokens) {
    if (isExpired(oauthTokens)) {
      const refreshed = await refreshOAuthToken(oauthTokens)
      if (refreshed) return { type: 'oauth', tokens: refreshed }
    } else {
      return { type: 'oauth', tokens: oauthTokens }
    }
  }

  // 3. Check for API key env var ONLY if user has opted in
  const allowEnvFallback = settingsManager.get('auth.allowEnvVarFallback')
  if (allowEnvFallback && process.env.ANTHROPIC_API_KEY) {
    return { type: 'api-key', apiKey: process.env.ANTHROPIC_API_KEY }
  }

  // 4. No auth found — prompt user, NEVER silently fall back to a paid method
  throw new AuthRequiredError('No authentication configured')
}
```

### Settings Panel: Authentication Section

Add to the Claude section of the settings panel:

```
┌──────────────────────────────────────────────────┐
│ Authentication                                   │
│                                                  │
│ ● Use Claude CLI login                           │
│   ✓ Signed in as user@example.com                │
│   Pro plan — usage included in subscription      │
│                                                  │
│ ○ Use API key                                    │
│   [sk-ant-________________________________] [👁]  │
│   Pay-per-token · console.anthropic.com          │
│                                                  │
│ ○ Use AWS Bedrock                                │
│   Region:     [us-east-1_______________]         │
│   Access Key: [AKIA...__________________] [👁]   │
│   Secret Key: [________________________] [👁]    │
│                                                  │
│ ○ Use Google Vertex AI                           │
│   Project ID: [my-gcp-project__________]         │
│   Region:     [us-central1_____________]         │
│                                                  │
│ ○ Use Azure Foundry                              │
│   API Key:    [________________________] [👁]    │
│                                                  │
│ Status: ✓ Authenticated                          │
│ [Test Connection]                                │
└──────────────────────────────────────────────────┘
```

**UI behaviors:**
- Radio buttons select the active provider
- API keys are masked by default, toggle with eye icon
- "Test Connection" makes a minimal API call to verify credentials
- Status shows auth state: ✓ Authenticated / ⚠ Token expired / ✗ Not configured
- CLI login option auto-detects whether tokens exist and shows account info
- If CLI tokens are not found, show: "Not detected — run `claude login` in a terminal"

### Secret Storage

| Secret | Storage Method |
|--------|---------------|
| CLI OAuth tokens | Read from `~/.claude/` (CLI manages these, Orbiter only reads) |
| API key | Encrypted via `electron.safeStorage.encryptString()`, stored in Orbiter settings |
| AWS credentials | Encrypted via `safeStorage`, or read from `~/.aws/credentials` |
| GCP credentials | Read from standard GCP credential chain (`GOOGLE_APPLICATION_CREDENTIALS`) |
| Azure credentials | Encrypted via `safeStorage` |

**safeStorage** uses the OS keychain (macOS Keychain, Windows DPAPI, Linux libsecret) — keys are encrypted at rest and only accessible to Orbiter's Electron process.

### Per-Card Auth Override (optional, future)

Allow individual cards to use a different auth provider than the global default:

```typescript
interface AgentProfile {
  // ... existing fields
  authOverride?: {
    provider: 'default' | 'cli' | 'api-key' | 'bedrock' | 'vertex' | 'foundry'
    apiKey?: string           // encrypted reference, not plaintext
    bedrockConfig?: { ... }
  }
}
```

Use case: a Planner card uses Opus via direct API (for cost tracking), while an Implementer card uses Sonnet via Bedrock (for enterprise compliance).

### Files to Create

| File | Purpose |
|------|---------|
| `src/main/auth-manager.ts` | Auth resolution, token refresh, provider initialization |
| `src/main/oauth-reader.ts` | Read and refresh CLI OAuth tokens from `~/.claude/` |
| `src/renderer/components/Settings/sections/Authentication.tsx` | Auth settings UI |

### Files to Modify

| File | Change |
|------|--------|
| `src/main/ipc-handlers.ts` | `auth:resolve`, `auth:test-connection`, `auth:get-status` handlers |
| `src/preload/index.ts` | Expose auth API methods |
| `src/shared/types.ts` | `AuthConfig`, `AuthProvider`, `AuthStatus` types |
| `src/shared/settings-types.ts` | Add `auth` section to `AppSettings` |
| Settings panel | "Authentication" section in Claude category |

### Integration with SDK Engine

The `AgentCardEngine` from the custom-agent-cards plan uses auth-manager:

```typescript
class AgentCardEngine {
  static async create(profile: AgentProfile): Promise<AgentCardEngine> {
    const auth = profile.authOverride
      ? await resolveAuthOverride(profile.authOverride)
      : await resolveAuth()  // global default

    const client = buildAnthropicClient(auth)  // returns configured SDK instance
    return new AgentCardEngine(profile, client)
  }
}
```

### Cost Implications

| Auth Method | Cost Model | Cost Dashboard Impact |
|-------------|-----------|----------------------|
| CLI OAuth (Pro/Max) | Included in subscription | Show usage but no dollar amount (or estimate) |
| API key | Per-token pricing | Show exact dollar cost from API response |
| Bedrock | AWS pricing (different rates) | Show token counts, estimate cost from AWS rates |
| Vertex | GCP pricing | Show token counts, estimate cost from GCP rates |

The cost dashboard should handle all four: display token counts always, display dollar cost when available (API key provides `total_cost_usd` equivalent), and show "included in plan" for OAuth subscribers.

---

## Detailed Effort Breakdown for Full Integration (Option A)

**Important:** All code is written from scratch using the `@anthropic-ai/sdk` and standard Node.js APIs. The CLI source analysis above informs *what* each component needs to do (behavior, schemas, edge cases) — we do not copy or adapt CLI code. The "Reference" column below indicates which CLI files were studied to understand the requirements.

### Phase 1: API Client + Basic Loop (2-3 weeks)

| Task | Effort | Reference (behavior only) |
|------|--------|--------------------------|
| Auth manager (OAuth reader + API key + provider init) | 3 days | CLI: `services/api/client.ts` for auth flow understanding |
| Auth settings UI (with opt-in fallback controls) | 2 days | New: Authentication section in settings |
| Agentic loop (SDK streaming + tool_use detection + loop) | 3 days | CLI: `query.ts` for loop structure understanding |
| Wire streaming yields to IPC events | 2 days | New: IPC bridge |
| Basic message send/receive without tools | 2 days | New: integration |
| Session persistence (messages.jsonl append-only) | 2 days | CLI: `sessionStorage.ts` for format understanding |

### Phase 2: Read-Only Tools (1-2 weeks)

| Task | Effort | Reference (behavior only) |
|------|--------|--------------------------|
| Tool registry + definition schema | 2 days | CLI: `tools.ts`, `Tool.ts` for schema understanding |
| Implement FileReadTool (fs.readFile + line offsets) | 1 day | CLI: `FileReadTool.ts` for input/output schema |
| Implement GlobTool + bundle ripgrep binary | 2 days | CLI: `GlobTool.ts` for rg invocation patterns |
| Implement GrepTool + ripgrep integration | 1 day | CLI: `GrepTool.ts` for rg flags and output modes |
| Implement WebFetchTool (fetch + HTML→markdown) | 1 day | CLI: `WebFetchTool.ts` for processing pipeline |
| Wire tool results to card UI | 2 days | New: IPC + renderer |

### Phase 3: Write Tools + Permissions (3-4 weeks)

| Task | Effort | Reference (behavior only) |
|------|--------|--------------------------|
| Implement FileEditTool (find + replace in file) | 1 day | CLI: `FileEditTool.ts` for edit semantics |
| Implement FileWriteTool (atomic write via temp+rename) | 1 day | CLI: `FileWriteTool.ts` for safety patterns |
| Implement BashTool (child_process.spawn + security checks) | 3 days | CLI: `BashTool.tsx` for dangerous pattern list |
| Build permission system (allow/deny per tool + profile) | 5 days | CLI: `permissions/` for rule syntax understanding |
| Build permission dialog UI in Orbiter | 3 days | New: renderer component |
| Implement tool concurrency partitioning (read-only parallel, writes serial) | 1 day | CLI: `toolOrchestration.ts` for partitioning logic |
| Implement streaming tool executor (tools run while model streams) | 2 days | CLI: `query.ts` for parallel execution strategy |
| Claude settings reader (read Claude's settings.json for rules) | 2 days | CLI: `utils/settings/` for file hierarchy |

### Phase 4: Advanced Features (3-4 weeks)

| Task | Effort | Reference (behavior only) |
|------|--------|--------------------------|
| Implement MCP client (using `@modelcontextprotocol/sdk`) | 5 days | CLI: `services/mcp/` for lifecycle patterns |
| Implement hooks system (shell command execution on events) | 4 days | CLI: `utils/hooks/` for event types and semantics |
| Implement AgentTool (recursive sub-agent spawning) | 3 days | CLI: `AgentTool.ts` for isolation requirements |
| Implement context compaction (summarize old messages) | 3 days | CLI: `query.ts` for compaction triggers |
| Implement CLAUDE.md loader (walk directories, parse frontmatter) | 1 day | CLI: `markdownConfigLoader.ts` for discovery logic |
| Implement AskUserQuestion → Orbiter dialog | 2 days | New: IPC + renderer widget |
| Implement NotebookEditTool (Jupyter cell operations) | 2 days | CLI: `NotebookEditTool/` for cell operation types |

### Total: ~10-13 weeks for full parity

---

## Key Technical Challenges

### 1. Ripgrep Dependency
GlobTool and GrepTool shell out to `rg` (ripgrep). Options:
- **Bundle rg binary** per platform (~5MB each) — simplest, what Claude CLI does
- **Use a JS glob/grep library** — slower but no binary dependency
- **Recommended:** Bundle rg. It's MIT licensed, battle-tested, and the performance difference matters for large codebases.

### 2. Permission Dialog UX
The CLI shows permission prompts inline in the terminal. Orbiter needs:
- A modal or inline dialog on the Claude card
- "Allow once" / "Allow always" / "Deny" options
- Rule persistence to Claude's settings files
- This is actually a UX **improvement** over the CLI — visual diffs, better context

### 3. Process Isolation for BashTool
BashTool spawns child processes via `child_process.spawn()`. In Electron's main process this works fine, but:
- Long-running commands block the event loop if not properly async'd
- Need kill/timeout mechanisms per card (already have abort controllers)
- Consider running tools in a worker thread for isolation

### 4. Maintaining Compatibility
If Orbiter uses the same session format (`~/.claude/sessions/`), users can:
- Start a session in CLI, resume in Orbiter (and vice versa)
- Share permission rules across both
- Use the same MCP server configs

This is a strong advantage — no migration needed.

### 5. Keeping Up with Claude Code Updates
Claude Code is actively developed. If we fork the engine:
- Need to track upstream changes (new tools, API changes, security patches)
- Consider extracting as a separate npm package that both CLI and Orbiter consume
- Or: maintain a thin adapter layer that minimizes divergence

---

## What We Get That the CLI Doesn't Provide

Integrating the engine directly enables features impossible with CLI wrapping:

| Feature | CLI Mode | Engine Mode |
|---------|----------|-------------|
| Permission dialogs | Text-only | Rich UI with diffs, file previews |
| Tool execution visibility | JSON stream events | Live progress bars, file tree updates |
| Multi-card tool sharing | Separate processes | Shared file watcher, deduped reads |
| Context pinning | Not possible | Direct message array manipulation |
| Mid-conversation model switch | Kill + resume | Swap SDK client, continue loop |
| Cost tracking | Post-hoc from events | Real-time from API response |
| Abort granularity | Kill process | Cancel specific tool, continue conversation |
| MCP server sharing | Per-process | Shared across cards |

---

## Recommendation

**Start with Option C (Incremental Extraction).**

1. **Now:** Ship Chat Cards with direct API (1-2 weeks). Immediate value, zero risk.
2. **Next:** Add read-only tools to Chat Cards (1-2 weeks). Users get code search without CLI.
3. **Then:** Evaluate whether full extraction is worth the maintenance burden vs. CLI wrapping.

The CLI wrapping approach (current) is actually quite good. The main reasons to move to direct integration would be:
- **Permission UX** — rich dialogs instead of text prompts
- **Tool visibility** — live progress in the UI
- **Startup speed** — no process spawn overhead
- **Resource sharing** — MCP servers, file watchers across cards

If those aren't pressing pain points, keep the CLI and invest in features instead.

---

## Files Summary

### CLI source files studied for behavior reference (NOT for code extraction)

| File | Lines | Layer | Purpose |
|------|-------|-------|---------|
| `services/api/client.ts` | 400 | API | Multi-provider SDK init |
| `services/api/claude.ts` | 3,419 | API | Streaming, message construction |
| `services/api/withRetry.ts` | 500 | API | Retry, backoff, fallback |
| `query.ts` | 1,729 | Loop | Agentic loop, recovery, state machine |
| `tools.ts` | 390 | Tools | Tool registry |
| `Tool.ts` | ~500 | Tools | Tool base class / factory |
| `services/tools/toolExecution.ts` | 1,745 | Tools | Execution pipeline |
| `services/tools/toolOrchestration.ts` | 189 | Tools | Concurrency partitioning |
| `tools/BashTool/BashTool.tsx` | 1,143 | Tools | Shell execution |
| `tools/BashTool/bashPermissions.ts` | ~2,000 | Tools | Command security |
| `tools/FileReadTool/FileReadTool.ts` | ~800 | Tools | File reading |
| `tools/FileEditTool/FileEditTool.ts` | 625 | Tools | File editing |
| `tools/FileWriteTool/FileWriteTool.ts` | 434 | Tools | File writing |
| `tools/GlobTool/GlobTool.ts` | 198 | Tools | File search |
| `tools/GrepTool/GrepTool.ts` | ~500 | Tools | Content search |
| `tools/WebFetchTool/WebFetchTool.ts` | 434 | Tools | HTTP fetch |
| `utils/permissions/permissions.ts` | 1,486 | Permissions | Permission logic |
| `utils/settings/settings.ts` | 1,016 | Config | Settings hierarchy |
| `utils/hooks/hooks.ts` | ~1,000 | Hooks | Hook execution |
| `services/mcp/client.ts` | ~5,500 | MCP | MCP client |
| `utils/sessionStorage.ts` | ~400 | Session | Transcript persistence |

**These files were analyzed to understand behavior, schemas, and edge cases. All Orbiter engine code will be written from scratch using the `@anthropic-ai/sdk` and standard Node.js APIs.**

---

## Risks & Mitigation

### Code Policy

**All SDK engine code must be original.** Do not copy, port, or adapt code from the Claude CLI source. The CLI source analysis in this document is for **understanding architecture and behavior only** — to know what the engine needs to do, not how to do it. All tool implementations, the agentic loop, permission logic, and auth handling must be written from scratch using the official `@anthropic-ai/sdk` and standard Node.js APIs.

Rationale:
- The CLI source is decompiled/extracted, not officially open-sourced — derivative use carries legal risk
- Original implementations are easier to maintain since they don't inherit internal CLI assumptions
- The `@anthropic-ai/sdk` is the stable public contract — building on it insulates us from internal CLI changes

### Risk 1: OAuth Token Format Changes

**Likelihood:** High — tokens in `~/.claude/` are an internal implementation detail, not a public API.

**What could happen:**
- Token storage location changes
- Token format changes (encryption, signing, structure)
- Auth flow changes (new OAuth provider, PKCE changes)

**Impact:** Tier 1 auth (CLI OAuth reuse) breaks. Users get "not authenticated" errors.

**Mitigation:**
- Auth fallback is **opt-in, not automatic.** When OAuth reading fails, prompt the user: "CLI login not detected. Would you like to configure an API key?" Do NOT silently fall back to a paid API key — users must explicitly consent to any auth method that incurs charges.
- Settings UI: "Allow fallback to API key if CLI auth unavailable: [off]" — default OFF
- Show clear auth status in the sidebar footer so users always know which auth method is active and what it costs

### Risk 2: API Schema / Beta Header Changes

**Likelihood:** High for beta features, low for stable API.

**What could happen:**
- Beta headers graduate to GA (header requirements change)
- Streaming event format adds new types
- Tool calling protocol evolves

**Impact:** Streaming or tool execution breaks.

**Mitigation:**
- Use the official `@anthropic-ai/sdk` for ALL API interaction — never raw HTTP calls
- Stay on latest SDK version — Anthropic updates the SDK when the API changes
- Don't rely on beta-specific features unless the SDK exposes them as stable methods

### Risk 3: Claude CLI License / Distribution Changes

**Likelihood:** Medium. This applies to the CLI ecosystem in general, not specific to Orbiter.

**What could happen:**
- CLI becomes closed-source / obfuscated
- License restrictions added to CLI distribution
- CLI becomes a paid product separate from API access

**Impact on Orbiter:**
- CLI cards (existing spawn-based approach) could be affected if CLI distribution changes
- SDK cards are **unaffected** — they use the public API directly, no CLI dependency
- This is actually an argument FOR building SDK cards: they provide a CLI-independent path

**Mitigation:**
- SDK engine provides full independence from the CLI
- CLI cards remain available as long as the user has the CLI installed
- The engine interface abstraction lets users choose: CLI engine when available, SDK engine always

### Risk 4: New Tool Types / Tool Schema Changes

**Likelihood:** Medium — Anthropic adds tools regularly.

**What could happen:**
- New content block types beyond `text`, `tool_use`, `thinking`
- New tool calling conventions
- Server-side tool execution (Anthropic runs tools in their infra)

**Impact:** New features don't work in our SDK engine. Claude might reference tools we haven't implemented.

**Mitigation:**
- Use the SDK's type system — it handles new content block types gracefully
- Unknown tool names return a structured error to Claude: "Tool {name} is not available in this agent card. Available tools: [list]." Claude adapts.
- Unknown content block types are rendered as raw JSON with a "unsupported block type" notice
- Periodically review SDK changelog for new tool-related features

### Risk 5: Official Anthropic Agent SDK

**Likelihood:** Medium-High — the source already contains `bridge/` and `SdkControlTransport` scaffolding.

**What could happen:**
- Anthropic releases an official Node.js agentic runtime SDK
- It includes tool execution, permissions, MCP, and streaming out of the box
- It becomes the recommended way to embed Claude agents

**Impact:** Our custom SDK engine becomes redundant. But this is **good news, not bad.**

**Mitigation:**
- The engine interface abstraction makes this a drop-in replacement:

```typescript
interface AgentEngine {
  sendMessage(message: string): AsyncGenerator<CardEvent>
  abort(): void
  getMessages(): Message[]
  getUsage(): { inputTokens: number; outputTokens: number; costUsd?: number }
  getSessionId(): string
  resume(sessionId: string): Promise<void>
}
```

- Three implementations, swappable per card:

```
┌──────────────────────────────────────────────┐
│ Agent Card UI (templates, canvas, handoff)   │  ← OUR VALUE (always ours)
├──────────────────────────────────────────────┤
│ Engine Interface (abstract)                  │  ← ABSTRACTION LAYER
├────────────────┬─────────────┬───────────────┤
│ CLI Engine     │ SDK Engine  │ Future SDK    │  ← SWAPPABLE
│ (spawn claude) │ (our code)  │ (Anthropic's) │
└────────────────┴─────────────┴───────────────┘
```

- All investment in templates, canvas composition, handoff, and UX remains valuable regardless of which engine runs underneath
- If Anthropic ships an official SDK, we adopt it and delete our engine code — net reduction in maintenance burden
- Design the `AgentEngine` interface now, even before building the SDK engine — CLI cards should implement it too for consistency

### Risk 6: Rate Limit / Pricing Changes

**Likelihood:** Low for structure, medium for specific numbers.

**What could happen:**
- Rate limits per tier change
- Pricing per model changes
- Pro/Max metering changes

**Impact:** Cost dashboard shows wrong estimates. Rate limiting behavior changes.

**Mitigation:**
- Token counts come from the API response `usage` field — always accurate
- Dollar cost: display from API when available, otherwise show "estimate" label
- Rate limits: surfaced as 429 errors, already handled with retry + user notification
- Never commit to showing exact dollar amounts for OAuth/subscription users — show token counts with "included in plan"

### Risk Summary

| Risk | Likelihood | Impact | Our Exposure | Key Mitigation |
|------|-----------|--------|-------------|----------------|
| OAuth token changes | High | Medium | Tier 1 auth only | Opt-in fallback, not automatic |
| API/beta changes | High | Medium | SDK engine | Stay on latest `@anthropic-ai/sdk` |
| CLI license changes | Medium | Low | CLI cards only | SDK engine is independent |
| New tool types | Medium | Low | SDK engine | Graceful "tool not available" |
| Official agent SDK | Medium-High | Positive | Engine layer | Interface abstraction, drop-in swap |
| Pricing changes | Low | Low | Cost display | Show tokens, estimate dollars |

### Defensive Architecture Principle

**Separate what we own from what we depend on:**

| We Own (durable value) | We Depend On (may change) |
|------------------------|--------------------------|
| Agent card UI & templates | Anthropic API contract |
| Canvas composition & handoff | SDK implementation details |
| Settings, themes, accessibility | CLI OAuth token format |
| Engine interface abstraction | Specific tool behaviors |
| Command palette, notifications | Model availability & pricing |

Everything on the left survives regardless of what changes on the right. The engine interface is the firewall.
