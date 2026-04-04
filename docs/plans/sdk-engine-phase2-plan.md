# SDK Engine Phase 2 — Tool Execution Layer

## Goal

Add tool execution to SDK cards. When Claude returns a `tool_use` block, our engine executes the tool locally and returns the result — giving SDK cards the same capabilities as CLI cards for the implemented tools.

Phase 2 covers read-only tools (Read, Glob, Grep, WebFetch, WebSearch) and AskUserQuestion. Phase 3 (separate plan) covers write tools (Edit, Write, Bash) and the permission system.

---

## How Tool Execution Works

The Anthropic API does not execute tools. It declares intent:

```
Claude → API response:
  { type: 'tool_use', id: 'xyz', name: 'Read', input: { file_path: '/src/index.ts' } }
```

Our engine intercepts this, executes the tool locally, and returns the result:

```
Our engine → API request:
  { type: 'tool_result', tool_use_id: 'xyz', content: '1\timport express...\n2\t...' }
```

The API call resumes, Claude sees the result, and continues (possibly requesting more tools).

```
┌─────────────┐     tool_use blocks      ┌──────────────┐
│  Anthropic  │ ───────────────────────▶  │  SDK Engine   │
│    API      │                           │              │
│             │  ◀───────────────────────  │  Tool        │
│             │     tool_result messages   │  Executor    │
│             │                           │     │        │
└─────────────┘                           │     ▼        │
                                          │ ┌──────────┐ │
                                          │ │ Registry │ │
                                          │ │ Read     │ │
                                          │ │ Glob     │ │
                                          │ │ Grep     │ │
                                          │ │ WebFetch │ │
                                          │ │ AskUser  │ │
                                          │ └──────────┘ │
                                          └──────────────┘
```

---

## Architecture: Tool Registry & Execution

### Design Informed By

Both reference codebases document the patterns we need. We write all code from scratch — these are **behavioral references only:**

| Component | Claude Code Source Reference | claw-code Reference |
|-----------|----------------------------|---------------------|
| Tool input/output schemas | `tools/*/` — Zod schemas per tool | `reference_data/tools_snapshot.json` — tool inventory |
| Tool registry pattern | `tools.ts` — `getAllBaseTools()` static list | `execution_registry.py` — name→executor mapping |
| Tool pool assembly | `tools.ts` — `assembleToolPool()` | `tool_pool.py` — filtering by mode/permissions |
| Execution dispatch | `toolExecution.ts` — `checkPermissionsAndCallTool()` | `tools.py` — `execute_tool()` dispatch |
| Concurrency rules | `toolOrchestration.ts` — partition read/write | (not implemented in claw-code) |
| Permission filtering | `permissions/permissions.ts` — deny-by-rule | `permissions.py` — deny-by-name/prefix |
| Result formatting | `Tool.ts` — `mapToolResultToToolResultBlockParam()` | `tools.py` — `ToolExecution` return type |
| Token budgeting | `query.ts` — context compaction triggers | `query_engine.py` — `max_budget_tokens` |

### Tool Definition Interface

```typescript
// src/main/engines/tools/tool-definition.ts

export interface ToolDefinition {
  /** Tool name — must match what Claude sends in tool_use.name */
  name: string

  /** Description sent to the API — tells Claude what this tool does */
  description: string

  /** JSON Schema for the tool's input parameters */
  inputSchema: {
    type: 'object'
    properties: Record<string, unknown>
    required?: string[]
  }

  /** Execute the tool and return a result string or content blocks */
  execute(input: Record<string, unknown>, context: ToolContext): Promise<ToolResult>

  /** Can this tool run concurrently with other tools? (read-only = yes) */
  isConcurrencySafe: boolean

  /** Does this tool only read, never modify? */
  isReadOnly: boolean

  /** Does this tool need UI interaction (AskUserQuestion)? */
  requiresUserInteraction?: boolean

  /** Maximum result size in characters before truncation */
  maxResultChars?: number
}

export interface ToolContext {
  /** Working directory for file operations */
  cwd: string
  /** Abort signal for cancellation */
  signal: AbortSignal
  /** Callback to yield progress events to the card UI */
  onProgress: (event: CardEvent) => void
  /** For AskUserQuestion: callback that waits for user response */
  waitForUserResponse?: (question: UserQuestion) => Promise<string>
}

export interface ToolResult {
  content: string | ContentBlock[]
  isError?: boolean
}

export interface UserQuestion {
  question: string
  options?: string[]
  allowFreeform?: boolean
}
```

### Tool Registry

```typescript
// src/main/engines/tools/tool-registry.ts

import type { ToolDefinition } from './tool-definition'
import { ReadTool } from './implementations/read-tool'
import { GlobTool } from './implementations/glob-tool'
import { GrepTool } from './implementations/grep-tool'
import { WebFetchTool } from './implementations/web-fetch-tool'
import { WebSearchTool } from './implementations/web-search-tool'
import { AskUserQuestionTool } from './implementations/ask-user-tool'

/** All available tool implementations */
const ALL_TOOLS: ToolDefinition[] = [
  ReadTool,
  GlobTool,
  GrepTool,
  WebFetchTool,
  WebSearchTool,
  AskUserQuestionTool,
  // Phase 3 will add: EditTool, WriteTool, BashTool
  // Phase 4 will add: AgentTool, MCP tools
]

const TOOL_MAP = new Map(ALL_TOOLS.map(t => [t.name, t]))

/** Get a tool by name */
export function getTool(name: string): ToolDefinition | undefined {
  return TOOL_MAP.get(name)
}

/** Assemble tool pool for an agent profile — only includes tools the profile allows */
export function assembleToolPool(allowedTools: string[]): ToolDefinition[] {
  return allowedTools
    .map(name => TOOL_MAP.get(name))
    .filter((t): t is ToolDefinition => t !== undefined)
}

/** Build API tool definitions from a tool pool (sent to Claude) */
export function buildApiToolDefinitions(tools: ToolDefinition[]): Anthropic.Tool[] {
  return tools.map(t => ({
    name: t.name,
    description: t.description,
    input_schema: t.inputSchema,
  }))
}
```

### Tool Executor

Dispatches `tool_use` blocks to the correct tool implementation:

```typescript
// src/main/engines/tools/tool-executor.ts

export interface ExecutionResult {
  toolUseId: string
  toolName: string
  result: ToolResult
  durationMs: number
}

/**
 * Execute a batch of tool_use blocks.
 * Read-only tools run concurrently; mutating tools run serially.
 *
 * Concurrency partitioning pattern from Claude Code's toolOrchestration.ts:
 * group consecutive read-only tools into parallel batches,
 * run each mutating tool as its own serial batch.
 */
export async function* executeTools(
  toolUseBlocks: ToolUseBlock[],
  toolPool: Map<string, ToolDefinition>,
  context: ToolContext
): AsyncGenerator<CardEvent> {

  // Partition into batches: consecutive read-only → parallel, anything else → serial
  const batches = partitionToolCalls(toolUseBlocks, toolPool)

  for (const batch of batches) {
    if (batch.concurrent) {
      // Run all tools in this batch in parallel
      const results = await Promise.all(
        batch.blocks.map(block => executeSingleTool(block, toolPool, context))
      )
      for (const result of results) {
        yield { type: 'tool_use_result', toolUseId: result.toolUseId, toolName: result.toolName, toolResult: result.result }
      }
    } else {
      // Run tools one at a time
      for (const block of batch.blocks) {
        yield { type: 'tool_use_start', toolUseId: block.id, toolName: block.name, toolInput: block.input }
        const result = await executeSingleTool(block, toolPool, context)
        yield { type: 'tool_use_result', toolUseId: result.toolUseId, toolName: result.toolName, toolResult: result.result }
      }
    }
  }
}

async function executeSingleTool(
  block: ToolUseBlock,
  toolPool: Map<string, ToolDefinition>,
  context: ToolContext
): Promise<ExecutionResult> {
  const tool = toolPool.get(block.name)
  const start = Date.now()

  if (!tool) {
    return {
      toolUseId: block.id,
      toolName: block.name,
      result: {
        content: `Tool "${block.name}" is not available. Available tools: ${[...toolPool.keys()].join(', ')}`,
        isError: true,
      },
      durationMs: 0,
    }
  }

  try {
    const result = await tool.execute(block.input, context)

    // Truncate oversized results
    if (tool.maxResultChars && typeof result.content === 'string' && result.content.length > tool.maxResultChars) {
      result.content = result.content.slice(0, tool.maxResultChars) + `\n\n[Output truncated at ${tool.maxResultChars} characters]`
    }

    return { toolUseId: block.id, toolName: block.name, result, durationMs: Date.now() - start }
  } catch (err: any) {
    return {
      toolUseId: block.id,
      toolName: block.name,
      result: { content: `Error executing ${block.name}: ${err.message}`, isError: true },
      durationMs: Date.now() - start,
    }
  }
}

/** Partition tool calls: consecutive read-only → concurrent batch, others → serial */
function partitionToolCalls(
  blocks: ToolUseBlock[],
  toolPool: Map<string, ToolDefinition>
): Array<{ concurrent: boolean; blocks: ToolUseBlock[] }> {
  const batches: Array<{ concurrent: boolean; blocks: ToolUseBlock[] }> = []

  for (const block of blocks) {
    const tool = toolPool.get(block.name)
    const isSafe = tool?.isConcurrencySafe ?? false

    const lastBatch = batches[batches.length - 1]
    if (lastBatch && lastBatch.concurrent && isSafe) {
      // Append to existing concurrent batch
      lastBatch.blocks.push(block)
    } else {
      // Start a new batch
      batches.push({ concurrent: isSafe, blocks: [block] })
    }
  }

  return batches
}
```

---

## Updated SDK Engine Agentic Loop

Phase 1's `sendMessage()` becomes an agentic loop that handles tool execution:

```typescript
// In sdk-engine.ts — replaces the Phase 1 single-pass implementation

async *sendMessage(message: string): AsyncGenerator<CardEvent> {
  this.messages.push({ role: 'user', content: message })
  this.abortController = new AbortController()
  this.status = 'running'
  yield { type: 'status', status: 'running' }

  // Build tool definitions from this card's profile
  const toolPool = assembleToolPool(this.profile.tools)
  const toolMap = new Map(toolPool.map(t => [t.name, t]))
  const apiTools = toolPool.length > 0 ? buildApiToolDefinitions(toolPool) : undefined

  const context: ToolContext = {
    cwd: this.profile.cwd || process.cwd(),
    signal: this.abortController.signal,
    onProgress: (event) => { /* forward to IPC */ },
    waitForUserResponse: this.waitForUserResponse?.bind(this),
  }

  // Agentic loop: call API → execute tools → repeat until done
  let turnCount = 0
  const MAX_TURNS = this.profile.maxTurns || 50

  while (turnCount < MAX_TURNS) {
    turnCount++

    // Call API
    const stream = this.client.messages.stream({
      model: this.model,
      max_tokens: 8192,
      system: this.systemPrompt,
      messages: this.messages,
      tools: apiTools,
    }, { signal: this.abortController.signal })

    // Consume stream, yield text events, collect tool_use blocks
    let fullText = ''
    const toolUseBlocks: ToolUseBlock[] = []

    for await (const event of stream) {
      if (event.type === 'content_block_delta') {
        if (event.delta.type === 'text_delta') {
          fullText += event.delta.text
          yield { type: 'text_delta', text: event.delta.text }
        }
      }
    }

    const finalMessage = await stream.finalMessage()

    // Extract tool_use blocks from the response
    for (const block of finalMessage.content) {
      if (block.type === 'tool_use') {
        toolUseBlocks.push(block)
      }
    }

    // Add assistant message to history
    this.messages.push({ role: 'assistant', content: finalMessage.content })
    this.updateUsage(finalMessage.usage)

    // No tool calls → Claude is done
    if (toolUseBlocks.length === 0) {
      break
    }

    // Execute tools
    const toolResults: Anthropic.ToolResultBlockParam[] = []

    for await (const event of executeTools(toolUseBlocks, toolMap, context)) {
      yield event  // forward tool events to card UI

      if (event.type === 'tool_use_result') {
        toolResults.push({
          type: 'tool_result',
          tool_use_id: event.toolUseId!,
          content: typeof event.toolResult === 'string'
            ? event.toolResult
            : JSON.stringify(event.toolResult),
          is_error: (event.toolResult as ToolResult)?.isError,
        })
      }
    }

    // Add tool results as a user message and loop
    this.messages.push({ role: 'user', content: toolResults })
  }

  // Done
  yield { type: 'usage', usage: this.getUsage() }
  this.status = 'idle'
  yield { type: 'status', status: 'idle' }
}
```

---

## Tool Implementations (Phase 2: Read-Only)

### Read Tool

**Behavioral reference:** Claude Code's `FileReadTool.ts` — reads files with line offsets and limits.

```typescript
// src/main/engines/tools/implementations/read-tool.ts

export const ReadTool: ToolDefinition = {
  name: 'Read',
  description: 'Read a file from the local filesystem. Returns file contents with line numbers.',
  inputSchema: {
    type: 'object',
    properties: {
      file_path: { type: 'string', description: 'Absolute path to the file' },
      offset: { type: 'number', description: 'Line number to start reading from (0-based)' },
      limit: { type: 'number', description: 'Number of lines to read' },
    },
    required: ['file_path'],
  },
  isConcurrencySafe: true,
  isReadOnly: true,
  maxResultChars: 50_000,

  async execute(input, context) {
    const filePath = input.file_path as string
    const offset = (input.offset as number) || 0
    const limit = (input.limit as number) || 2000

    // Security: block device files
    const BLOCKED = ['/dev/zero', '/dev/random', '/dev/urandom', '/dev/stdin', '/dev/stdout', '/dev/stderr']
    if (BLOCKED.some(b => filePath.startsWith(b))) {
      return { content: `Cannot read device file: ${filePath}`, isError: true }
    }

    try {
      const content = await readFile(filePath, 'utf-8')
      const lines = content.split('\n')
      const sliced = lines.slice(offset, offset + limit)
      const numbered = sliced.map((line, i) => `${offset + i + 1}\t${line}`).join('\n')

      const header = lines.length > limit
        ? `[Showing lines ${offset + 1}-${offset + sliced.length} of ${lines.length}]\n`
        : ''

      return { content: header + numbered }
    } catch (err: any) {
      if (err.code === 'ENOENT') return { content: `File not found: ${filePath}`, isError: true }
      if (err.code === 'EISDIR') return { content: `${filePath} is a directory, not a file`, isError: true }
      return { content: `Error reading file: ${err.message}`, isError: true }
    }
  },
}
```

### Glob Tool

**Behavioral reference:** Claude Code's `GlobTool.ts` — file pattern matching via ripgrep.

```typescript
// src/main/engines/tools/implementations/glob-tool.ts

export const GlobTool: ToolDefinition = {
  name: 'Glob',
  description: 'Find files matching a glob pattern. Returns file paths sorted by modification time.',
  inputSchema: {
    type: 'object',
    properties: {
      pattern: { type: 'string', description: 'Glob pattern (e.g. "**/*.ts", "src/**/*.tsx")' },
      path: { type: 'string', description: 'Directory to search in (default: cwd)' },
    },
    required: ['pattern'],
  },
  isConcurrencySafe: true,
  isReadOnly: true,
  maxResultChars: 20_000,

  async execute(input, context) {
    const pattern = input.pattern as string
    const searchPath = (input.path as string) || context.cwd

    try {
      // Use ripgrep for fast glob expansion
      // rg --files --glob 'pattern' searchPath
      const { stdout } = await execFileAsync('rg', [
        '--files',
        '--glob', pattern,
        '--sort', 'modified',
        searchPath,
      ], { timeout: 10_000 })

      const files = stdout.trim().split('\n').filter(Boolean)
      return { content: files.length > 0 ? files.join('\n') : 'No files matched the pattern.' }
    } catch (err: any) {
      // rg exits with 1 when no matches found
      if (err.code === 1) return { content: 'No files matched the pattern.' }
      return { content: `Glob error: ${err.message}`, isError: true }
    }
  },
}
```

**Dependency:** Requires ripgrep (`rg`) binary bundled with the app. See "Ripgrep Bundling" section below.

### Grep Tool

**Behavioral reference:** Claude Code's `GrepTool.ts` — content search via ripgrep with multiple output modes.

```typescript
// src/main/engines/tools/implementations/grep-tool.ts

export const GrepTool: ToolDefinition = {
  name: 'Grep',
  description: 'Search file contents using regex patterns. Supports context lines and multiple output modes.',
  inputSchema: {
    type: 'object',
    properties: {
      pattern: { type: 'string', description: 'Regex pattern to search for' },
      path: { type: 'string', description: 'File or directory to search (default: cwd)' },
      glob: { type: 'string', description: 'File glob filter (e.g. "*.ts")' },
      output_mode: {
        type: 'string',
        enum: ['content', 'files_with_matches', 'count'],
        description: 'Output format (default: files_with_matches)',
      },
      context: { type: 'number', description: 'Lines of context around matches' },
      '-i': { type: 'boolean', description: 'Case insensitive search' },
      head_limit: { type: 'number', description: 'Limit output lines (default: 250)' },
    },
    required: ['pattern'],
  },
  isConcurrencySafe: true,
  isReadOnly: true,
  maxResultChars: 30_000,

  async execute(input, context) {
    const pattern = input.pattern as string
    const searchPath = (input.path as string) || context.cwd
    const outputMode = (input.output_mode as string) || 'files_with_matches'
    const headLimit = (input.head_limit as number) || 250

    const args: string[] = []

    // Output mode
    if (outputMode === 'files_with_matches') args.push('--files-with-matches')
    else if (outputMode === 'count') args.push('--count')
    else args.push('--line-number')  // content mode

    // Options
    if (input['-i']) args.push('--ignore-case')
    if (input.context) args.push('--context', String(input.context))
    if (input.glob) args.push('--glob', input.glob as string)

    // Exclude common noise
    args.push('--glob', '!node_modules', '--glob', '!.git', '--glob', '!dist', '--glob', '!out')

    args.push(pattern, searchPath)

    try {
      const { stdout } = await execFileAsync('rg', args, { timeout: 15_000 })
      const lines = stdout.trim().split('\n')
      const limited = lines.slice(0, headLimit)
      const truncated = lines.length > headLimit
        ? limited.join('\n') + `\n\n[${lines.length - headLimit} more results truncated]`
        : limited.join('\n')
      return { content: truncated || 'No matches found.' }
    } catch (err: any) {
      if (err.code === 1) return { content: 'No matches found.' }
      return { content: `Grep error: ${err.message}`, isError: true }
    }
  },
}
```

### WebFetch Tool

**Behavioral reference:** Claude Code's `WebFetchTool.ts` — HTTP fetch + HTML→markdown conversion.

```typescript
// src/main/engines/tools/implementations/web-fetch-tool.ts

export const WebFetchTool: ToolDefinition = {
  name: 'WebFetch',
  description: 'Fetch a URL and return its content as markdown.',
  inputSchema: {
    type: 'object',
    properties: {
      url: { type: 'string', description: 'URL to fetch' },
    },
    required: ['url'],
  },
  isConcurrencySafe: true,
  isReadOnly: true,
  maxResultChars: 50_000,

  async execute(input, context) {
    const url = input.url as string

    try {
      const response = await fetch(url, {
        signal: context.signal,
        headers: { 'User-Agent': 'Claude-Orbiter/1.0' },
      })

      if (!response.ok) {
        return { content: `HTTP ${response.status}: ${response.statusText}`, isError: true }
      }

      const contentType = response.headers.get('content-type') || ''
      const body = await response.text()

      if (contentType.includes('text/html')) {
        // Convert HTML to readable text (strip tags, extract content)
        const readable = htmlToReadableText(body)
        return { content: readable }
      }

      // JSON, plain text, etc. — return as-is
      return { content: body }
    } catch (err: any) {
      return { content: `Fetch error: ${err.message}`, isError: true }
    }
  },
}

function htmlToReadableText(html: string): string {
  // Strip script/style tags and their contents
  let text = html.replace(/<script[^>]*>[\s\S]*?<\/script>/gi, '')
  text = text.replace(/<style[^>]*>[\s\S]*?<\/style>/gi, '')
  // Convert common block elements to newlines
  text = text.replace(/<\/?(p|div|br|h[1-6]|li|tr)[^>]*>/gi, '\n')
  // Strip remaining tags
  text = text.replace(/<[^>]+>/g, '')
  // Decode entities
  text = text.replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>')
  text = text.replace(/&nbsp;/g, ' ').replace(/&quot;/g, '"')
  // Collapse whitespace
  text = text.replace(/\n{3,}/g, '\n\n').trim()
  return text
}
```

**Future enhancement:** Use a proper HTML→markdown library (e.g. `turndown`) for better fidelity. The simple stripper works for Phase 2.

### WebSearch Tool

**Behavioral reference:** Claude Code's `WebSearchTool.ts` — web search via external API.

```typescript
// src/main/engines/tools/implementations/web-search-tool.ts

export const WebSearchTool: ToolDefinition = {
  name: 'WebSearch',
  description: 'Search the web and return relevant results.',
  inputSchema: {
    type: 'object',
    properties: {
      query: { type: 'string', description: 'Search query' },
    },
    required: ['query'],
  },
  isConcurrencySafe: true,
  isReadOnly: true,
  maxResultChars: 20_000,

  async execute(input, context) {
    const query = input.query as string

    // Use Anthropic's built-in web search if available via tool_use,
    // or fall back to a search API (Brave Search, Tavily, etc.)
    // For Phase 2: simple implementation using fetch to a search API

    // TODO: Determine which search backend to use
    // Options:
    // 1. Brave Search API (requires BRAVE_API_KEY)
    // 2. Tavily API (what Claude CLI uses, requires TAVILY_API_KEY)
    // 3. SearXNG (self-hosted, no key needed)
    // 4. Defer WebSearch to Phase 3 if no good free option exists

    return {
      content: 'WebSearch is not yet configured. Please set up a search API key in Settings.',
      isError: true,
    }
  },
}
```

**Decision needed:** Which search backend? Claude CLI uses Tavily (paid API). We could support multiple backends configurable in Settings.

### AskUserQuestion Tool

**Behavioral reference:** Claude Code's `AskUserQuestionTool` — prompts the user for input.

```typescript
// src/main/engines/tools/implementations/ask-user-tool.ts

export const AskUserQuestionTool: ToolDefinition = {
  name: 'AskUserQuestion',
  description: 'Ask the user a question and wait for their response.',
  inputSchema: {
    type: 'object',
    properties: {
      question: { type: 'string', description: 'The question to ask' },
      options: {
        type: 'array',
        items: { type: 'string' },
        description: 'Multiple choice options (optional)',
      },
      allow_freeform: {
        type: 'boolean',
        description: 'Allow free-form text response in addition to options',
      },
    },
    required: ['question'],
  },
  isConcurrencySafe: false,  // blocks on user input
  isReadOnly: true,
  requiresUserInteraction: true,

  async execute(input, context) {
    if (!context.waitForUserResponse) {
      return { content: 'User interaction not available in this context.', isError: true }
    }

    const response = await context.waitForUserResponse({
      question: input.question as string,
      options: input.options as string[] | undefined,
      allowFreeform: input.allow_freeform as boolean | undefined,
    })

    return { content: response }
  },
}
```

**IPC flow for AskUserQuestion:**

```
SdkEngine (main) → IPC event 'sdk:event:{id}' { type: 'user_question', ... }
    ↓
Renderer shows AskUserWidget in card UI
    ↓
User clicks option or types response
    ↓
Renderer → IPC 'sdk:respond-question' { engineId, toolUseId, response }
    ↓
SdkEngine resolves the waitForUserResponse promise → tool result sent to API
```

---

## Ripgrep Bundling

Glob and Grep tools delegate to the `rg` binary. We need to bundle it per platform.

**Approach:** Include pre-built ripgrep binaries in the Electron app's `resources/` directory.

```
resources/
  bin/
    rg-linux-x64        # ~5MB
    rg-darwin-x64        # ~5MB
    rg-darwin-arm64      # ~5MB
    rg-win32-x64.exe     # ~5MB
```

**Resolution at runtime:**

```typescript
function getRipgrepPath(): string {
  const platform = process.platform          // 'linux', 'darwin', 'win32'
  const arch = process.arch                  // 'x64', 'arm64'
  const ext = platform === 'win32' ? '.exe' : ''
  const name = `rg-${platform}-${arch}${ext}`

  // In development: resources/bin/
  // In production: process.resourcesPath + /bin/
  const devPath = path.join(__dirname, '../../resources/bin', name)
  const prodPath = path.join(process.resourcesPath, 'bin', name)

  return existsSync(prodPath) ? prodPath : devPath
}
```

**Source:** ripgrep releases at https://github.com/BurntSushi/ripgrep/releases — MIT licensed, pre-built for all platforms.

**App size impact:** ~5MB per platform, ~15MB total if bundling all three.

---

## AskUserQuestion UI Widget

When a card's tool execution yields a `user_question` event, the card body renders an interactive widget:

### Multiple Choice

```
┌─────────────────────────────────────┐
│ Which testing framework does this   │
│ project use?                        │
│                                     │
│ ○ Jest                              │
│ ● Vitest                            │
│ ○ Mocha                             │
│ ○ Other: [_______________]          │
│                                     │
│                           [Submit]  │
└─────────────────────────────────────┘
```

### Yes/No

```
┌─────────────────────────────────────┐
│ Should I create a configuration     │
│ file for this project?              │
│                                     │
│       [Yes]         [No]            │
└─────────────────────────────────────┘
```

### Freeform

```
┌─────────────────────────────────────┐
│ What API endpoints should this      │
│ service expose?                     │
│                                     │
│ ┌─────────────────────────────────┐ │
│ │                                 │ │
│ └─────────────────────────────────┘ │
│                           [Submit]  │
└─────────────────────────────────────┘
```

After submission, the widget collapses to a summary:
```
Q: Which testing framework? → Vitest
```

**File:** `src/renderer/components/Card/AskUserWidget.tsx`

---

## Files to Create

| File | Purpose |
|------|---------|
| `src/main/engines/tools/tool-definition.ts` | ToolDefinition interface and types |
| `src/main/engines/tools/tool-registry.ts` | Tool lookup, pool assembly, API schema builder |
| `src/main/engines/tools/tool-executor.ts` | Execution dispatch with concurrency partitioning |
| `src/main/engines/tools/implementations/read-tool.ts` | FileRead implementation |
| `src/main/engines/tools/implementations/glob-tool.ts` | Glob implementation (ripgrep) |
| `src/main/engines/tools/implementations/grep-tool.ts` | Grep implementation (ripgrep) |
| `src/main/engines/tools/implementations/web-fetch-tool.ts` | HTTP fetch + HTML conversion |
| `src/main/engines/tools/implementations/web-search-tool.ts` | Web search (backend TBD) |
| `src/main/engines/tools/implementations/ask-user-tool.ts` | Interactive user question |
| `src/renderer/components/Card/AskUserWidget.tsx` | UI widget for AskUserQuestion |

## Files to Modify

| File | Change |
|------|--------|
| `src/main/engines/sdk-engine.ts` | Add agentic loop with tool execution (replaces Phase 1 single-pass) |
| `src/main/ipc-handlers.ts` | Add `sdk:respond-question` handler for AskUserQuestion responses |
| `src/preload/index.ts` | Add `sdkRespondQuestion()` method |
| `src/renderer/components/Card/CardBody.tsx` | Render AskUserWidget for `user_question` events |
| `src/shared/types.ts` | Add tool-related event types to `CardEvent` |

---

## Agent Templates Enabled by Phase 2

With read-only tools + AskUserQuestion, these templates become fully functional:

| Template | Tools Used | Status After Phase 2 |
|----------|-----------|---------------------|
| Chat | (none) | Already works (Phase 1) |
| **Planner** | Read, Glob, Grep, AskUserQuestion | **Fully functional** |
| **Reviewer** | Read, Glob, Grep | **Fully functional** |
| **Researcher** | WebFetch, WebSearch | **Functional** (search backend TBD) |
| **Security Auditor** | Read, Glob, Grep, WebFetch | **Fully functional** |
| Documenter | Read, Glob, Grep, Write | Partial (read-only mode) |
| Debugger | Read, Glob, Grep, Bash | Partial (read-only mode) |
| Implementer | Read, Edit, Write, Bash, Glob, Grep | Not yet (Phase 3) |
| Test Writer | Read, Edit, Write, Bash, Glob, Grep | Not yet (Phase 3) |
| Full Agent | All | Not yet (Phase 3+4) |

**Phase 2 unlocks the planning/review/research workflow** — the highest-value use case where users compose a Planner card that reads the codebase and asks clarifying questions.

---

## Estimated Effort

| Task | Effort |
|------|--------|
| ToolDefinition interface + types | 0.5 day |
| Tool registry + pool assembly | 0.5 day |
| Tool executor + concurrency partitioning | 1 day |
| ReadTool implementation | 0.5 day |
| GlobTool implementation + ripgrep bundling | 1.5 days |
| GrepTool implementation | 0.5 day |
| WebFetchTool implementation | 1 day |
| WebSearchTool (stub or basic impl) | 0.5 day |
| AskUserQuestionTool + IPC flow | 1 day |
| AskUserWidget (renderer component) | 1 day |
| Update SdkEngine with agentic loop | 1.5 days |
| Testing (each tool + agentic loop + concurrency) | 2 days |
| **Total** | **~11 days** |

---

## Testing Plan

| Test | Type | What It Validates |
|------|------|-------------------|
| ReadTool reads file with offset/limit | Unit | Basic file reading |
| ReadTool blocks device files | Unit | Security check |
| ReadTool handles ENOENT/EISDIR | Unit | Error handling |
| GlobTool finds files by pattern | Integration | Ripgrep integration |
| GrepTool searches content with modes | Integration | Ripgrep flags |
| WebFetchTool fetches HTML and strips tags | Unit | HTML conversion |
| WebFetchTool handles HTTP errors | Unit | Error handling |
| AskUserQuestionTool waits for response | Integration | IPC round-trip |
| Tool executor partitions read/write batches | Unit | Concurrency logic |
| Tool executor runs read-only tools in parallel | Integration | Parallel execution |
| Agentic loop: tool_use → execute → tool_result → continue | Integration | Full loop |
| Agentic loop: unknown tool returns error gracefully | Unit | Graceful degradation |
| Agentic loop: abort mid-tool-execution | Integration | Cancellation |
| AskUserWidget renders options correctly | E2E | UI rendering |
| AskUserWidget submits response | E2E | User interaction flow |
