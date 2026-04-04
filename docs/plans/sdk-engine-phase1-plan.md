# SDK Engine Phase 1 — Chat Cards via Direct API

## Goal

Build the foundation for direct Anthropic API access: the `AgentEngine` abstraction, auth manager, and a working SDK-powered chat card with no tools. This is the proof-of-concept that validates the architecture before investing in tools (Phase 2+).

---

## What This Phase Delivers

- A new "Chat" card type that connects directly to the Anthropic API via SDK
- Auth as a **primary choice**, not a fallback — CLI Login, API Key, and Cloud Providers are all first-class
- First-launch setup wizard for new users to choose their auth method
- An `AgentEngine` interface that the existing CLI cards also implement (backwards compatible)
- Streaming responses rendered in cards identically to CLI cards
- No tools, no file access — pure conversational AI

## What This Phase Does NOT Deliver

- No tools (Read, Edit, Bash, etc.) — **Phase 2** (`sdk-engine-phase2-plan.md`)
- No AskUserQuestion widget — **Phase 2**
- No write tools or permission system — Phase 3
- No agent templates UI — M8
- No canvas composition or handoff — M10

## How Phase 1 Prepares for Phase 2

The `SdkEngine.sendMessage()` in Phase 1 is a single API call with no tools. Phase 2 expands this into an agentic loop by:
1. Adding a tool registry (`tool-registry.ts`) that maps tool names to implementations
2. Adding a tool executor (`tool-executor.ts`) with concurrency partitioning
3. Wrapping `sendMessage()` in a `while` loop that detects `tool_use` blocks, executes them, appends `tool_result`, and calls the API again

The Phase 1 engine deliberately uses `AsyncGenerator<CardEvent>` as its return type — this same interface carries tool events (start, progress, result) in Phase 2 with no IPC changes.

Both repos we analyzed (Claude Code source + claw-code) document the routing and execution patterns for Phase 2. All tool implementations are original code using the `@anthropic-ai/sdk` types and standard Node.js APIs. The repos serve as **behavioral specifications only** — defining what each tool should do, its input schema, security checks, and concurrency rules.

---

## Architecture

```
┌─────────────────────────────────────────────────────────────┐
│ Renderer                                                    │
│                                                             │
│  Claude Card (existing)     Chat Card (new)                 │
│  ├─ renders streaming text  ├─ renders streaming text       │
│  ├─ tool use blocks         ├─ no tool use (Phase 1)        │
│  └─ IPC: claude:*           └─ IPC: sdk:*                   │
│                                                             │
└───────────────┬──────────────────────┬──────────────────────┘
                │                      │
         IPC bridge              IPC bridge
                │                      │
┌───────────────▼──────────────────────▼──────────────────────┐
│ Main Process                                                │
│                                                             │
│  ┌─────────────────────┐  ┌──────────────────────────────┐  │
│  │ CliEngine           │  │ SdkEngine                    │  │
│  │ (wraps claude-      │  │ (@anthropic-ai/sdk)          │  │
│  │  process.ts)        │  │                              │  │
│  │                     │  │ ┌──────────────────────────┐ │  │
│  │ CLI handles its own │  │ │ AuthManager              │ │  │
│  │ auth internally     │  │ │ ├─ CLI OAuth tokens      │ │  │
│  │                     │  │ │ ├─ API key (safeStorage)  │ │  │
│  │ implements          │  │ │ ├─ AWS Bedrock creds     │ │  │
│  │ AgentEngine         │  │ │ ├─ Google Vertex creds   │ │  │
│  │                     │  │ │ ├─ Azure Foundry creds   │ │  │
│  └─────────────────────┘  │ │ └─ testConnection()       │ │  │
│                           │ └──────────────────────────┘ │  │
│                           └──────────────────────────────┘  │
│                                                             │
│  Both implement AgentEngine interface                       │
└─────────────────────────────────────────────────────────────┘
```

### User Types & Engine Availability

| User Type | Auth Method | CLI Engine | SDK Engine |
|-----------|-------------|-----------|-----------|
| Individual (Pro/Max) | CLI Login | Yes | Yes (reads OAuth tokens) |
| Developer | API Key | No (unless CLI installed) | Yes |
| Enterprise (AWS) | Bedrock credentials | No | Yes |
| Enterprise (GCP) | Vertex credentials | No | Yes |
| Enterprise (Azure) | Foundry credentials | No | Yes |

Auth is a **primary choice** — every method is first-class, not a fallback. Enterprise users who will never install the CLI just pick their cloud provider and go. CLI Login users can use either engine: CLI Engine for full agentic work, SDK Engine for lightweight chat.

---

## Step 1: Engine Interface Definition

**File:** `src/main/engines/agent-engine.ts`

```typescript
export interface CardEvent {
  type:
    | 'text_delta'           // streaming text chunk
    | 'text_complete'        // full text block finished
    | 'thinking_delta'       // thinking/reasoning chunk
    | 'thinking_complete'    // thinking block finished
    | 'status'               // status change (running, idle, error)
    | 'usage'                // token usage update
    | 'error'                // error event
    | 'tool_use_start'       // tool execution starting (Phase 2+)
    | 'tool_use_result'      // tool execution complete (Phase 2+)
    | 'user_question'        // AskUserQuestion (Phase 2+)

  // Fields vary by type:
  text?: string              // for text_delta, text_complete
  thinking?: string          // for thinking_delta, thinking_complete
  status?: string            // for status events
  error?: string             // for error events
  usage?: {
    inputTokens: number
    outputTokens: number
    cacheReadTokens?: number
    cacheWriteTokens?: number
    costUsd?: number
  }
  toolUseId?: string         // for tool events (Phase 2+)
  toolName?: string          // for tool events (Phase 2+)
  toolInput?: unknown        // for tool events (Phase 2+)
  toolResult?: unknown       // for tool events (Phase 2+)
}

export interface AgentEngine {
  /** Unique engine instance ID */
  readonly id: string

  /** Engine type identifier */
  readonly type: 'cli' | 'sdk'

  /** Send a message and receive streaming events */
  sendMessage(message: string): AsyncGenerator<CardEvent>

  /** Abort the current operation */
  abort(): void

  /** Get conversation history */
  getMessages(): Array<{ role: 'user' | 'assistant'; content: string }>

  /** Get cumulative token usage */
  getUsage(): {
    inputTokens: number
    outputTokens: number
    cacheReadTokens?: number
    cacheWriteTokens?: number
    costUsd?: number
  }

  /** Get session ID (for persistence/resume) */
  getSessionId(): string

  /** Current engine status */
  getStatus(): 'idle' | 'running' | 'error' | 'stopped'

  /** Clean up resources */
  destroy(): void
}
```

**Decisions to discuss:**
- Should `sendMessage` return an `AsyncGenerator` or use an event emitter pattern? Generators align with how the CLI source works (`query.ts` is a generator). Event emitters align with how Orbiter's IPC currently works.
- Should we support `resume(sessionId)` in Phase 1, or defer session resume to later?
- Should `CardEvent` match the existing `CLIEvent` types from `src/shared/types.ts`, or be a new schema? Matching means less renderer work; new schema means cleaner design.

---

## Step 2: CLI Engine Adapter

**File:** `src/main/engines/cli-engine.ts`

Wraps the existing `claude-process.ts` behind the `AgentEngine` interface. Zero behavior change — this is purely an adapter.

```typescript
import type { AgentEngine, CardEvent } from './agent-engine'
import { ClaudeProcess } from '../claude-process'

export class CliEngine implements AgentEngine {
  readonly type = 'cli' as const
  readonly id: string
  private process: ClaudeProcess

  constructor(config: SpawnConfig) {
    this.id = `cli-${Date.now()}`
    this.process = new ClaudeProcess(config)
  }

  async *sendMessage(message: string): AsyncGenerator<CardEvent> {
    // Translate ClaudeProcess events → CardEvent
    // This is where we bridge the existing JSON stream parsing
    // into the new event type system
  }

  abort(): void {
    this.process.abort()
  }

  // ... remaining interface methods delegate to ClaudeProcess
}
```

**Decisions to discuss:**
- Do we refactor the existing card spawning in `orbiter-store.ts` to use `CliEngine` in this phase, or keep the existing flow and only use the engine interface for new SDK cards? Refactoring now means one code path; deferring means less risk but two code paths.
- The existing `claude-process.ts` emits events that `orbiter-store.ts` handles via `processCliEvents()`. The adapter would need to either: (a) translate those events to `CardEvent` yields, or (b) keep the existing event listener pattern and add generator support later. Option (a) is cleaner but more work.

---

## Step 3: Auth Manager

**File:** `src/main/auth-manager.ts`

### Auth Design Principle

Auth is a **primary, explicit user choice** — not a hidden fallback chain. Every auth method is first-class:

- **CLI Login** — for individuals with Pro/Max subscriptions
- **API Key** — for developers and teams who prefer direct API billing
- **AWS Bedrock** — for enterprises on AWS
- **Google Vertex AI** — for enterprises on GCP
- **Azure Foundry** — for enterprises on Azure

Users who never install the CLI (enterprise, API-key developers) are fully supported. There is no requirement to have the CLI installed.

### Auth Types

```typescript
type AuthProvider = 'cli' | 'api-key' | 'bedrock' | 'vertex' | 'foundry'

interface AuthConfig {
  type: AuthProvider
  // CLI OAuth:
  accessToken?: string
  // API Key:
  apiKey?: string
  // Bedrock:
  awsRegion?: string
  awsAccessKeyId?: string
  awsSecretAccessKey?: string
  // Vertex:
  gcpProjectId?: string
  gcpRegion?: string
  // Foundry:
  foundryApiKey?: string
}
```

### Settings Schema for Auth

```typescript
// Added to AppSettings
interface AuthSettings {
  provider: AuthProvider          // user's explicit choice
  // API key (encrypted via safeStorage, stored as base64)
  encryptedApiKey?: string
  // Bedrock
  bedrock?: {
    region: string
    encryptedAccessKey?: string
    encryptedSecretKey?: string
  }
  // Vertex
  vertex?: {
    projectId: string
    region: string
  }
  // Foundry
  foundry?: {
    encryptedApiKey?: string
  }
  // No config needed for CLI — tokens read from ~/.claude/
}
```

### OAuth Token Reader (CLI Login)

```typescript
interface OAuthTokens {
  accessToken: string
  refreshToken: string
  expiresAt: number
}
```

**Key Questions:**

**Where does the CLI store OAuth tokens?**
We need to determine the exact file path and format. Possibilities:
- `~/.claude/auth.json`
- `~/.claude/credentials`
- A keychain/credential store entry
- XDG-compliant path on Linux

**Action item:** Inspect `~/.claude/` on a machine with the CLI installed to find the token file and its format. This is the #1 unknown for CLI Login support (but NOT a blocker — API Key and cloud providers work without this).

**Token refresh:**
- If tokens have an `expiresAt` field and a `refreshToken`, we call the Anthropic OAuth refresh endpoint
- If the CLI uses a different refresh mechanism (e.g., re-auth via browser), we detect expiry and tell the user to run `claude login` again
- **Never silently switch to a different auth method.** Show: "CLI login expired. Please run `claude login` to refresh."

### Secret Storage

All secrets encrypted at rest via Electron's `safeStorage` (OS keychain):

```typescript
function storeSecret(key: string, value: string): void {
  const encrypted = safeStorage.encryptString(value)
  settingsManager.update({ auth: { [key]: encrypted.toString('base64') } })
}

function readSecret(key: string): string | null {
  const encrypted = settingsManager.get(`auth.${key}`)
  if (!encrypted) return null
  return safeStorage.decryptString(Buffer.from(encrypted, 'base64'))
}
```

### Resolution Logic

```typescript
async function resolveAuth(): Promise<AuthConfig> {
  const provider = settingsManager.get('auth.provider')

  switch (provider) {
    case 'cli': {
      const tokens = await readCliOAuthTokens()
      if (!tokens) throw new AuthRequiredError('CLI login not detected — run `claude login`')
      if (isExpired(tokens)) throw new AuthExpiredError('CLI login expired — run `claude login`')
      return { type: 'cli', accessToken: tokens.accessToken }
    }

    case 'api-key': {
      const key = readSecret('encryptedApiKey')
      if (!key) throw new AuthRequiredError('API key not configured — add it in Settings')
      return { type: 'api-key', apiKey: key }
    }

    case 'bedrock': {
      const config = settingsManager.get('auth.bedrock')
      const accessKey = readSecret('bedrock.encryptedAccessKey')
      const secretKey = readSecret('bedrock.encryptedSecretKey')
      if (!config?.region || !accessKey || !secretKey) {
        throw new AuthRequiredError('Bedrock credentials incomplete — check Settings')
      }
      return { type: 'bedrock', awsRegion: config.region, awsAccessKeyId: accessKey, awsSecretAccessKey: secretKey }
    }

    case 'vertex': {
      const config = settingsManager.get('auth.vertex')
      if (!config?.projectId || !config?.region) {
        throw new AuthRequiredError('Vertex configuration incomplete — check Settings')
      }
      return { type: 'vertex', gcpProjectId: config.projectId, gcpRegion: config.region }
    }

    case 'foundry': {
      const key = readSecret('foundry.encryptedApiKey')
      if (!key) throw new AuthRequiredError('Foundry API key not configured — check Settings')
      return { type: 'foundry', foundryApiKey: key }
    }

    default:
      throw new AuthRequiredError('No authentication configured — open Settings to connect')
  }
}
```

No `'auto'` mode. No silent fallback. The user picks one provider and that's what's used. If it fails, they get a clear error pointing them to Settings.

### Test Connection

```typescript
async function testConnection(auth: AuthConfig): Promise<{
  success: boolean
  error?: string
  model?: string
}> {
  try {
    const client = buildClient(auth)
    // Minimal API call — uses cheapest model, 1 token
    const response = await client.messages.create({
      model: 'claude-haiku-4-5-20251001',
      max_tokens: 1,
      messages: [{ role: 'user', content: 'hi' }],
    })
    return { success: true, model: response.model }
  } catch (err) {
    return { success: false, error: err.message }
  }
}
```

**Decisions to discuss:**
- Which model to use for `testConnection()`? Haiku is cheapest but still costs tokens. Could use a model list endpoint if one exists. Or just catch auth errors on first real message.
- Should we support `ANTHROPIC_API_KEY` env var? The plan says only if `auth.allowEnvVarFallback` is true. But should we check it at all in Phase 1?

---

## Step 4: SDK Engine

**File:** `src/main/engines/sdk-engine.ts`

```typescript
import Anthropic from '@anthropic-ai/sdk'
import type { AgentEngine, CardEvent } from './agent-engine'
import type { AuthConfig } from '../auth-manager'

export class SdkEngine implements AgentEngine {
  readonly type = 'sdk' as const
  readonly id: string
  
  private client: Anthropic
  private messages: Anthropic.MessageParam[] = []
  private abortController: AbortController | null = null
  private status: 'idle' | 'running' | 'error' | 'stopped' = 'idle'
  private cumulativeUsage = { inputTokens: 0, outputTokens: 0, costUsd: 0 }
  private model: string
  private systemPrompt?: string

  constructor(config: {
    auth: AuthConfig
    model: string
    systemPrompt?: string
  }) {
    this.id = `sdk-${Date.now()}`
    this.model = config.model
    this.systemPrompt = config.systemPrompt
    this.client = this.buildClient(config.auth)
  }

  private buildClient(auth: AuthConfig): Anthropic {
    if (auth.type === 'api-key') {
      return new Anthropic({ apiKey: auth.apiKey })
    }
    if (auth.type === 'oauth') {
      return new Anthropic({
        apiKey: 'unused',  // SDK requires a key field
        defaultHeaders: {
          'Authorization': `Bearer ${auth.accessToken}`,
        },
      })
    }
    throw new Error(`Unknown auth type: ${auth.type}`)
  }

  async *sendMessage(message: string): AsyncGenerator<CardEvent> {
    this.messages.push({ role: 'user', content: message })
    this.abortController = new AbortController()
    this.status = 'running'

    yield { type: 'status', status: 'running' }

    try {
      const stream = this.client.messages.stream({
        model: this.model,
        max_tokens: 8192,
        system: this.systemPrompt,
        messages: this.messages,
      }, {
        signal: this.abortController.signal,
      })

      let fullText = ''

      for await (const event of stream) {
        if (event.type === 'content_block_delta') {
          if (event.delta.type === 'text_delta') {
            fullText += event.delta.text
            yield { type: 'text_delta', text: event.delta.text }
          }
          if (event.delta.type === 'thinking_delta') {
            yield { type: 'thinking_delta', thinking: event.delta.thinking }
          }
        }
        if (event.type === 'content_block_stop') {
          // Could yield text_complete here
        }
        if (event.type === 'message_delta') {
          // Usage comes with the final event
        }
      }

      const finalMessage = await stream.finalMessage()

      // Update conversation history
      this.messages.push({ role: 'assistant', content: finalMessage.content })

      // Update cumulative usage
      if (finalMessage.usage) {
        this.cumulativeUsage.inputTokens += finalMessage.usage.input_tokens
        this.cumulativeUsage.outputTokens += finalMessage.usage.output_tokens
        // cache tokens if available in response
      }

      yield {
        type: 'usage',
        usage: {
          inputTokens: this.cumulativeUsage.inputTokens,
          outputTokens: this.cumulativeUsage.outputTokens,
          costUsd: this.cumulativeUsage.costUsd,
        },
      }

      this.status = 'idle'
      yield { type: 'status', status: 'idle' }

    } catch (err: any) {
      if (err.name === 'AbortError') {
        this.status = 'idle'
        yield { type: 'status', status: 'idle' }
        return
      }

      this.status = 'error'
      yield { type: 'error', error: err.message }
      yield { type: 'status', status: 'error' }
    } finally {
      this.abortController = null
    }
  }

  abort(): void {
    this.abortController?.abort()
  }

  getMessages() {
    return this.messages.map(m => ({
      role: m.role as 'user' | 'assistant',
      content: typeof m.content === 'string' ? m.content : '[complex content]',
    }))
  }

  getUsage() { return { ...this.cumulativeUsage } }
  getSessionId() { return this.id }
  getStatus() { return this.status }
  destroy() { this.abort() }
}
```

**Decisions to discuss:**
- **Thinking/extended thinking:** The SDK supports `thinking` blocks via beta headers. Do we enable this in Phase 1? It's a major UX feature but adds complexity to the renderer.
- **Max tokens:** Hardcoded 8192 for now. Should this be configurable per card? Per agent template? From settings?
- **Cost calculation:** The SDK response gives `input_tokens` and `output_tokens` but not `costUsd`. Do we calculate cost ourselves (requires pricing table) or just show token counts?
- **Message format:** When the user sends a message, should we also support image attachments (drag image onto chat card)? The SDK supports it natively. Defer or include?
- **Rate limiting:** The SDK handles 429 retries automatically via `maxRetries` option. Do we surface rate limit events to the UI (like the CLI does), or let the SDK handle it silently?

---

## Step 5: IPC Bridge

**File:** Modifications to `src/main/ipc-handlers.ts`, `src/preload/index.ts`, `src/shared/types.ts`

### New IPC Handlers

```typescript
// Main process
const sdkEngines = new Map<string, SdkEngine>()

ipcMain.handle('sdk:create', async (_event, config) => {
  const auth = await resolveAuth()
  const engine = new SdkEngine({ auth, model: config.model, systemPrompt: config.systemPrompt })
  sdkEngines.set(engine.id, engine)
  return { engineId: engine.id }
})

ipcMain.handle('sdk:send-message', async (_event, engineId, message) => {
  const engine = sdkEngines.get(engineId)
  if (!engine) throw new Error(`Engine ${engineId} not found`)

  // Stream events back to renderer via webContents.send
  for await (const event of engine.sendMessage(message)) {
    _event.sender.send(`sdk:event:${engineId}`, event)
  }

  return { success: true }
})

ipcMain.handle('sdk:abort', async (_event, engineId) => {
  sdkEngines.get(engineId)?.abort()
})

ipcMain.handle('sdk:destroy', async (_event, engineId) => {
  sdkEngines.get(engineId)?.destroy()
  sdkEngines.delete(engineId)
})
```

### Preload API

```typescript
// Additions to window.api
sdkCreate: (config: { model: string; systemPrompt?: string }) =>
  ipcRenderer.invoke('sdk:create', config),

sdkSendMessage: (engineId: string, message: string) =>
  ipcRenderer.invoke('sdk:send-message', engineId, message),

sdkAbort: (engineId: string) =>
  ipcRenderer.invoke('sdk:abort', engineId),

sdkDestroy: (engineId: string) =>
  ipcRenderer.invoke('sdk:destroy', engineId),

onSdkEvent: (engineId: string, callback: (event: CardEvent) => void) => {
  const channel = `sdk:event:${engineId}`
  ipcRenderer.on(channel, (_event, data) => callback(data))
  return () => ipcRenderer.removeAllListeners(channel)
},
```

**Decisions to discuss:**
- **Event streaming pattern:** The `sdk:send-message` handler streams events via `webContents.send`. This is how the CLI process manager works too. Alternative: use a MessagePort for dedicated channel per engine. Simpler to match existing pattern.
- **Engine lifecycle:** When should engines be destroyed? On card close? On session end? Memory leak risk if engines accumulate.
- **Multiple windows:** If we ever support multiple windows, the engine-to-renderer mapping needs to be window-aware. Defer or design for now?

---

## Step 6: Auth Settings UI + First-Launch Wizard

### First-Launch Setup Wizard

**File:** `src/renderer/components/SetupWizard.tsx`

On first launch (no `auth.provider` configured in settings), show a full-screen setup wizard instead of the empty canvas:

```
┌──────────────────────────────────────────────────────┐
│                                                      │
│              Welcome to Claude Orbiter                │
│                                                      │
│         How would you like to connect?               │
│                                                      │
│  ┌────────────────────────────────────────────────┐  │
│  │  🔑  Claude CLI Login                          │  │
│  │  I have a Pro or Max subscription.             │  │
│  │  Usage is included in my plan.                 │  │
│  └────────────────────────────────────────────────┘  │
│                                                      │
│  ┌────────────────────────────────────────────────┐  │
│  │  🔧  Anthropic API Key                         │  │
│  │  I have an API key from console.anthropic.com. │  │
│  │  Pay-per-token billing.                        │  │
│  └────────────────────────────────────────────────┘  │
│                                                      │
│  ┌────────────────────────────────────────────────┐  │
│  │  ☁️  Cloud Provider                             │  │
│  │  I use AWS Bedrock, Google Vertex,             │  │
│  │  or Azure Foundry.                             │  │
│  └────────────────────────────────────────────────┘  │
│                                                      │
│            [Skip — I'll set up later]                │
│                                                      │
│  You can change this anytime in Settings (Ctrl+,)    │
└──────────────────────────────────────────────────────┘
```

**After selecting:**

- **CLI Login** → checks for tokens in `~/.claude/`. If found: "Connected!" → proceed to canvas. If not found: "Run `claude login` in a terminal, then click Retry."
- **API Key** → shows input field, validates, encrypts, saves → proceed to canvas.
- **Cloud Provider** → expands to show Bedrock/Vertex/Foundry sub-options with credential inputs → validates → proceed to canvas.
- **Skip** → proceed to canvas with no auth. SDK cards are unavailable. CLI cards still work if `claude` is installed. A banner at the top reminds them to configure auth.

The wizard only shows once. After any choice (including Skip), `auth.provider` is set in settings and the wizard never appears again. Users can always change auth in Settings.

### Auth Settings Section

**File:** `src/renderer/components/Settings/sections/AuthSection.tsx`

Separate settings section (not a subsection of Claude Defaults) — auth is important enough to have its own category:

```
┌──────────────────────────────────────────────────┐
│ Authentication                                   │
│                                                  │
│ How do you connect to Claude?                    │
│                                                  │
│ ● Claude CLI Login                               │
│   Status: ✓ Signed in                            │
│   Your Pro/Max subscription covers usage.        │
│                                                  │
│ ○ Anthropic API Key                              │
│   [sk-ant-________________________________] [👁]  │
│   Pay-per-token · console.anthropic.com          │
│                                                  │
│ ○ AWS Bedrock                                    │
│   Region:     [us-east-1_______________]         │
│   Access Key: [________________________] [👁]    │
│   Secret Key: [________________________] [👁]    │
│                                                  │
│ ○ Google Vertex AI                               │
│   Project ID: [my-gcp-project__________]         │
│   Region:     [us-central1_____________]         │
│                                                  │
│ ○ Azure Foundry                                  │
│   API Key:    [________________________] [👁]    │
│                                                  │
│ [Test Connection]  ✓ Connected                   │
│                                                  │
│ Note: This controls SDK-powered cards (Chat,     │
│ Agent Cards). CLI cards use their own auth.       │
└──────────────────────────────────────────────────┘
```

**Behaviors:**
- Selecting a provider immediately saves to settings (live apply, like all other settings)
- Credential fields only show for the selected provider
- "Test Connection" validates the active provider's credentials
- Status shows: ✓ Connected / ⚠ Expired / ✗ Failed / ○ Not configured
- API keys and secrets masked by default, toggle with eye icon
- All secrets encrypted via `safeStorage` before persisting

### Files to Create

| File | Purpose |
|------|---------|
| `src/renderer/components/SetupWizard.tsx` | First-launch auth setup wizard |
| `src/renderer/components/Settings/sections/AuthSection.tsx` | Auth settings section |

### Files to Modify

| File | Change |
|------|--------|
| `src/renderer/App.tsx` | Show SetupWizard on first launch (no auth.provider set) |
| `src/renderer/components/Settings/SettingsSidebar.tsx` | Add "Authentication" category |
| `src/renderer/components/Settings/SettingsContent.tsx` | Route to AuthSection |

---

## Step 7: "New Chat" in Sidebar Menu

**File:** Modify `src/renderer/components/Layout/Sidebar.tsx`

Add between "New Claude" and "Open Project":

```typescript
<button
  onClick={handleNewChat}
  className="w-full px-3 py-2.5 text-left text-sm text-white/80 hover:bg-white/10 transition flex items-center gap-2 border-t border-white/5"
>
  <span className="text-xs">💬</span>
  New Chat
</button>
```

`handleNewChat` would:
1. Call `window.api.sdkCreate({ model: defaultModel })`
2. Create a card in the store with `engine: 'sdk'` and the returned `engineId`
3. Set up the event listener via `window.api.onSdkEvent(engineId, handler)`

**Decisions to discuss:**
- Should "New Chat" be a top-level menu item, or nested under "New Agent Card..." (which doesn't exist yet)?
- Does it use the default model from settings, or prompt for model selection?
- Should the chat card visually differ from CLI cards? (Different icon? "SDK" badge? Subtle indicator?)
- Can a chat card be attached to a project (scoped to a directory for future tool access), or is it always standalone?

---

## Step 8: Renderer Integration

### Store Changes

The `orbiter-store.ts` needs to handle SDK cards. Two approaches:

**Option A: Extend existing CardState**
```typescript
interface CardState {
  // ... existing fields
  engineType: 'cli' | 'sdk'
  engineId?: string        // for SDK cards
}
```
- Pro: one code path for rendering, minimal changes
- Con: many CardState fields are CLI-specific (processId, sessionId, etc.)

**Option B: Separate SdkCardState**
```typescript
interface SdkCardState {
  id: string
  engineId: string
  model: string
  status: 'idle' | 'running' | 'error'
  messages: ConversationMessage[]
  costUsd: number
  tokenUsage: { input: number; output: number }
}
```
- Pro: clean separation, no unused fields
- Con: two card types, more renderer branching

**Decisions to discuss:**
- Option A or B? Option A is less code but messier. Option B is cleaner but more work.
- Do SDK card messages use the same `ConversationMessage` type as CLI cards, or a simpler type?
- How does the card body renderer know to skip tool-use rendering for SDK cards?

---

## Dependencies to Add

```bash
npm install @anthropic-ai/sdk
```

This is the only new dependency for Phase 1. It's the official Anthropic SDK, MIT licensed, ~200KB.

---

## Open Questions Summary

### Resolved

| # | Question | Decision | Rationale |
|---|----------|----------|-----------|
| 1 | Auth: fallback or primary choice? | **Primary choice** | Enterprise users without CLI need first-class support. No silent fallback. |
| 2 | Cloud providers in Phase 1? | **Yes — Bedrock, Vertex, Foundry** | Enterprise users are a key audience. SDK supports all providers natively. |
| 3 | Auth section placement | **Own section** | Auth is important enough for its own settings category. |
| 4 | First-launch experience | **Setup wizard** | New users need guided auth setup, not an empty canvas with errors. |

### Resolved (Session 2 — 2026-04-02)

| # | Question | Decision | Rationale |
|---|----------|----------|-----------|
| 5 | AsyncGenerator vs EventEmitter for engine | **AsyncGenerator** | Matches CLI source pattern, cleaner for streaming |
| 6 | Refactor existing CLI cards to use CliEngine now? | **Later** | Validate SDK engine first, less risk. CliEngine adapter deferred. |
| 7 | Where are CLI OAuth tokens stored? | **`~/.claude/.credentials.json`** | Contains `claudeAiOauth.accessToken` (sk-ant-oat01-*), `refreshToken`, `expiresAt` (ms timestamp), `subscriptionType`, `scopes`. File permissions 600. |
| 8 | Enable extended thinking in Phase 1? | **No** | Defer to Phase 6, simplifies renderer scope |
| 9 | Max tokens configurable? | **Fixed 8192** | Configurable per-card in Phase 2 |
| 10 | Cost calculation | **Token counts only** | No pricing table maintenance burden |
| 11 | Image attachments in chat? | **Defer** | Phase 2+ feature |
| 12 | Surface rate limit events? | **Let SDK handle** | SDK retries automatically via maxRetries |
| 13 | CardState: extend or separate type? | **Option A (extend)** | Add `engineType` field to existing CardState, less code, existing rendering works |
| 14 | "New Chat" standalone or project-scoped? | **Standalone** | Project-scoped in Phase 2 when tools need a cwd |

---

## Testing Plan

| Test | Type | What It Validates |
|------|------|-------------------|
| Auth manager reads API key from settings | Unit | API key flow works |
| Auth manager detects missing auth | Unit | Error handling |
| SdkEngine streams a response | Integration | SDK + streaming + event yielding |
| SdkEngine handles abort mid-stream | Integration | AbortController works |
| SdkEngine handles API errors (401, 429, 500) | Integration | Error events yielded correctly |
| IPC bridge creates and destroys engines | Integration | Engine lifecycle |
| IPC bridge streams events to renderer | E2E | Full pipeline works |
| Chat card renders streaming text | E2E | User sees response |
| Chat card sends follow-up messages | E2E | Conversation continuity |
| Auth settings UI saves and loads API key | E2E | Settings persistence |

### Mock Strategy

For tests that don't need a real API:
```typescript
// Mock the Anthropic SDK
const mockStream = {
  async *[Symbol.asyncIterator]() {
    yield { type: 'content_block_delta', delta: { type: 'text_delta', text: 'Hello' } }
    yield { type: 'content_block_delta', delta: { type: 'text_delta', text: ' world' } }
    yield { type: 'message_delta', delta: { stop_reason: 'end_turn' }, usage: { output_tokens: 5 } }
  },
  finalMessage: async () => ({ usage: { input_tokens: 10, output_tokens: 5 }, content: [{ type: 'text', text: 'Hello world' }] })
}
```

---

## Estimated Effort

| Step | Task | Effort |
|------|------|--------|
| 1 | Engine interface definition | 0.5 day |
| 2 | CLI engine adapter | 1 day |
| 3 | Auth manager (all 5 providers + secret storage) | 3 days |
| 4 | SDK engine (streaming, abort, usage tracking) | 2 days |
| 5 | IPC bridge (handlers + preload + types) | 1 day |
| 6a | First-launch setup wizard | 1.5 days |
| 6b | Auth settings section | 1.5 days |
| 7 | "New Chat" menu + store integration | 1 day |
| 8 | Type-check + testing | 1.5 days |
| **Total** | | **~13 days** |

OAuth token investigation is no longer a blocker — API Key and cloud providers work independently. CLI OAuth support can be added/refined after the initial build if the token format is hard to discover.
