# SDK Engine Phase 4 — Agent Cards UI

## Goal

Build the user-facing template system, agent card creation UI, and prompt library. After Phase 4, users can browse pre-built agent templates, create custom agents with specific tools/models/prompts, and reuse saved prompts across cards.

---

## What This Phase Delivers

- **Agent template picker** — browse and spawn from 10 built-in templates
- **Custom agent editor** — create agents with specific model, tools, system prompt, and persona
- **Template management** — save, edit, delete, duplicate, import/export templates
- **"Save as Template"** — capture a running card's configuration as a reusable template
- **Prompt library** — save, browse, and send reusable prompts to cards
- **Card visual identity** — template icon, tool pills, and engine indicator in card headers
- **AskUserQuestion widget polish** — multiple choice, freeform, yes/no with proper styling
- **Updated +New menu** — "New Chat", "New Agent Card...", and template shortcuts in command palette

## What This Phase Does NOT Deliver

- Canvas composition (handoff, pipelines) — Phase 5
- MCP tools in agent profiles — Phase 6
- Sub-agent spawning (AgentTool) — Phase 6
- Context compaction — Phase 6

## Prerequisites

- Phase 1 complete (engine, auth, SDK cards)
- Phase 2 complete (read-only tools, agentic loop)
- Phase 3 complete (write tools, permission system)

---

## 1. Agent Template Schema

**File:** `src/shared/agent-template-types.ts`

```typescript
export interface AgentTemplate {
  id: string                      // unique identifier (uuid for custom, slug for built-in)
  name: string                    // "Code Reviewer"
  icon: string                    // emoji: "🔍"
  model: string                   // "claude-sonnet-4-6"
  systemPrompt: string            // full system prompt defining persona
  tools: string[]                 // ["Read", "Glob", "Grep", "AskUserQuestion"]
  permissionMode: PermissionMode  // "default" | "acceptEdits" | "bypassPermissions"
  maxTurns?: number               // auto-stop after N turns (optional)
  isBuiltIn: boolean              // shipped vs user-created
  category: string                // "Planning", "Coding", "Analysis", "Research", "General"
  description: string             // one-line: "Analyze code for bugs and security issues"
  createdAt?: number              // user templates only
  lastUsedAt?: number             // usage tracking for "Recent" sorting
  useCount?: number               // popularity tracking
}
```

---

## 2. Built-in Templates

**File:** `resources/agent-templates.json`

### Template Definitions

```jsonc
[
  {
    "id": "chat",
    "name": "Chat",
    "icon": "💬",
    "model": "claude-sonnet-4-6",
    "systemPrompt": "You are a helpful assistant. Answer questions clearly and concisely.",
    "tools": [],
    "permissionMode": "default",
    "isBuiltIn": true,
    "category": "General",
    "description": "General Q&A — no file access"
  },
  {
    "id": "planner",
    "name": "Planner",
    "icon": "📋",
    "model": "claude-opus-4-6",
    "systemPrompt": "You are a senior software architect. Your job is to:\n1. Read and understand the codebase thoroughly\n2. Ask clarifying questions about requirements and constraints\n3. Produce detailed, step-by-step implementation plans\n4. Consider edge cases, error handling, and testing\n\nNever modify files directly. Focus on analysis and planning only. When you have questions, use the AskUserQuestion tool to get clarification before proceeding.",
    "tools": ["Read", "Glob", "Grep", "AskUserQuestion", "WebFetch"],
    "permissionMode": "default",
    "isBuiltIn": true,
    "category": "Planning",
    "description": "Analyze codebase and create implementation plans"
  },
  {
    "id": "implementer",
    "name": "Implementer",
    "icon": "🔨",
    "model": "claude-sonnet-4-6",
    "systemPrompt": "You are a senior software developer. Your job is to:\n1. Follow the provided plan or instructions precisely\n2. Implement changes methodically, one file at a time\n3. Run tests after each significant change\n4. Report what you changed and why\n\nWrite clean, well-structured code that follows the project's existing patterns. Don't add unnecessary abstractions or features beyond what was asked.",
    "tools": ["Read", "Edit", "Write", "Bash", "Glob", "Grep"],
    "permissionMode": "acceptEdits",
    "isBuiltIn": true,
    "category": "Coding",
    "description": "Execute plans and implement code changes"
  },
  {
    "id": "reviewer",
    "name": "Reviewer",
    "icon": "🔍",
    "model": "claude-opus-4-6",
    "systemPrompt": "You are a senior code reviewer. Analyze code for:\n1. Bugs and logic errors\n2. Security vulnerabilities (OWASP Top 10)\n3. Performance issues\n4. Code quality and maintainability\n\nFor each issue found, report:\n- File path and line number\n- Severity: critical / warning / info\n- Description of the issue\n- Suggested fix\n\nNever modify files directly. Report findings only.",
    "tools": ["Read", "Glob", "Grep"],
    "permissionMode": "default",
    "isBuiltIn": true,
    "category": "Analysis",
    "description": "Review code for bugs, security, and quality"
  },
  {
    "id": "debugger",
    "name": "Debugger",
    "icon": "🐛",
    "model": "claude-sonnet-4-6",
    "systemPrompt": "You are a debugging specialist. Your job is to:\n1. Understand the reported issue or error\n2. Read relevant code and logs\n3. Form hypotheses about the root cause\n4. Run targeted tests or commands to confirm/deny each hypothesis\n5. Report the root cause with evidence\n\nBe systematic. Don't guess — gather evidence. Report your findings clearly with file:line references.",
    "tools": ["Read", "Glob", "Grep", "Bash"],
    "permissionMode": "default",
    "isBuiltIn": true,
    "category": "Analysis",
    "description": "Diagnose issues and find root causes"
  },
  {
    "id": "documenter",
    "name": "Documenter",
    "icon": "📝",
    "model": "claude-sonnet-4-6",
    "systemPrompt": "You are a technical writer. Your job is to:\n1. Read and understand the codebase\n2. Write clear, accurate documentation\n3. Only create or edit markdown files (.md)\n4. Follow the project's existing documentation style\n\nFocus on: API documentation, architecture overviews, setup guides, and inline code explanations.",
    "tools": ["Read", "Glob", "Grep", "Write"],
    "permissionMode": "acceptEdits",
    "isBuiltIn": true,
    "category": "Coding",
    "description": "Write documentation based on the codebase"
  },
  {
    "id": "researcher",
    "name": "Researcher",
    "icon": "🌐",
    "model": "claude-sonnet-4-6",
    "systemPrompt": "You are a research assistant. Your job is to:\n1. Search the web for relevant information\n2. Fetch and summarize web pages\n3. Compile findings into clear, organized summaries\n4. Cite sources with URLs\n\nFocus on accuracy. If you're unsure about something, say so. Prefer official documentation and reputable sources.",
    "tools": ["WebFetch", "WebSearch"],
    "permissionMode": "default",
    "isBuiltIn": true,
    "category": "Research",
    "description": "Research topics online and summarize findings"
  },
  {
    "id": "security-auditor",
    "name": "Security Auditor",
    "icon": "🛡️",
    "model": "claude-opus-4-6",
    "systemPrompt": "You are a security auditor. Analyze the codebase for:\n1. OWASP Top 10 vulnerabilities\n2. Dependency vulnerabilities (check package files)\n3. Secrets or credentials in code\n4. Authentication and authorization flaws\n5. Input validation gaps\n6. SQL injection, XSS, CSRF risks\n\nFor each finding, report:\n- Severity: critical / high / medium / low\n- File path and line number\n- Description and attack vector\n- Recommended fix\n\nNever modify files. Report findings only.",
    "tools": ["Read", "Glob", "Grep", "WebFetch"],
    "permissionMode": "default",
    "isBuiltIn": true,
    "category": "Analysis",
    "description": "Audit code for security vulnerabilities"
  },
  {
    "id": "test-writer",
    "name": "Test Writer",
    "icon": "🧪",
    "model": "claude-sonnet-4-6",
    "systemPrompt": "You are a test engineer. Your job is to:\n1. Read the code that needs testing\n2. Identify the project's testing framework and patterns\n3. Write comprehensive tests: unit, integration, edge cases\n4. Run the tests to verify they pass\n5. Follow the project's existing test conventions\n\nAim for meaningful coverage, not just line coverage. Test behavior, not implementation details.",
    "tools": ["Read", "Edit", "Write", "Bash", "Glob", "Grep"],
    "permissionMode": "acceptEdits",
    "isBuiltIn": true,
    "category": "Coding",
    "description": "Write and run tests for the codebase"
  },
  {
    "id": "full-agent",
    "name": "Full Agent",
    "icon": "🤖",
    "model": "claude-sonnet-4-6",
    "systemPrompt": "",
    "tools": ["Read", "Edit", "Write", "Bash", "Glob", "Grep", "WebFetch", "WebSearch", "AskUserQuestion"],
    "permissionMode": "default",
    "isBuiltIn": true,
    "category": "General",
    "description": "All tools — standard Claude Code behavior"
  }
]
```

Note: Full Agent has an empty `systemPrompt` — it uses Claude's default behavior. All other templates have specific personas.

---

## 3. Template Store

**File:** `src/renderer/stores/template-store.ts`

```typescript
import { create } from 'zustand'
import type { AgentTemplate } from '../../shared/agent-template-types'

interface TemplateStore {
  templates: AgentTemplate[]          // built-in + custom combined
  initialized: boolean

  // Lifecycle
  initialize: () => Promise<void>     // load built-in + custom from disk

  // CRUD (custom templates only)
  createTemplate: (template: Omit<AgentTemplate, 'id' | 'createdAt' | 'isBuiltIn'>) => Promise<AgentTemplate>
  updateTemplate: (id: string, partial: Partial<AgentTemplate>) => Promise<void>
  deleteTemplate: (id: string) => Promise<void>
  duplicateTemplate: (id: string) => Promise<AgentTemplate>

  // Queries
  getBuiltIn: () => AgentTemplate[]
  getCustom: () => AgentTemplate[]
  getByCategory: (category: string) => AgentTemplate[]
  getRecent: (limit: number) => AgentTemplate[]    // sorted by lastUsedAt
  getById: (id: string) => AgentTemplate | undefined

  // Usage tracking
  recordUse: (id: string) => void     // updates lastUsedAt + useCount

  // Import/export
  exportTemplate: (id: string) => string     // JSON string
  importTemplate: (json: string) => Promise<AgentTemplate>
}
```

**Persistence:** Custom templates stored via IPC to `~/.config/claude-orbiter/agent-templates.json`. Built-in templates loaded from `resources/agent-templates.json` (bundled with app).

---

## 4. Template Picker Dialog

**File:** `src/renderer/components/AgentCards/AgentTemplatePicker.tsx`

Shown when clicking "New Agent Card..." in the +New menu:

```
┌──────────────────────────────────────────────────────┐
│ New Agent Card                                  [X]  │
│                                                      │
│ [Search templates...]                                │
│                                                      │
│ ── Recently Used ──                (if any exist)    │
│                                                      │
│  📋 Planner          🔨 Implementer                  │
│  Used 2 hours ago    Used yesterday                  │
│                                                      │
│ ── General ──                                        │
│                                                      │
│  💬 Chat                  🤖 Full Agent              │
│  General Q&A              All tools                  │
│  No tools                 Standard behavior          │
│                                                      │
│ ── Planning ──                                       │
│                                                      │
│  📋 Planner                                          │
│  Analyze & plan                                      │
│  Read · Glob · Grep · Ask · WebFetch                 │
│                                                      │
│ ── Coding ──                                         │
│                                                      │
│  🔨 Implementer     📝 Documenter     🧪 Test Writer │
│  Execute plans      Write docs        Write tests    │
│  Full write         Read + Write      Full write     │
│                                                      │
│ ── Analysis ──                                       │
│                                                      │
│  🔍 Reviewer        🐛 Debugger       🛡️ Security    │
│  Code review        Find root cause   Audit security │
│  Read-only          Read + Bash       Read-only      │
│                                                      │
│ ── Research ──                                       │
│                                                      │
│  🌐 Researcher                                       │
│  Web research                                        │
│  WebFetch · WebSearch                                │
│                                                      │
│ ── Custom ──                   (if custom exist)     │
│                                                      │
│  (user-created templates appear here)                │
│                                                      │
│           [+ Create Custom]  [Cancel]                │
└──────────────────────────────────────────────────────┘
```

**Behaviors:**
- Click a template card → spawns an agent card immediately using that template
- Each card shows: icon, name, description, tool pills (short list of tool names)
- Search filters by name, description, category, and tool names
- "Recently Used" section shows last 3 used templates (sorted by `lastUsedAt`)
- "Create Custom" opens the agent editor

### Template Card Component

```
┌─────────────────────────────────┐
│ 📋 Planner                      │
│ Analyze codebase and create     │
│ implementation plans             │
│                                  │
│ Read · Glob · Grep · Ask        │
│ Opus 4.6                        │
└─────────────────────────────────┘
```

Hover shows full description. Click spawns.

---

## 5. Custom Agent Editor

**File:** `src/renderer/components/AgentCards/AgentEditor.tsx`

Opened from "Create Custom" in the picker, or "Edit" on a custom template:

```
┌──────────────────────────────────────────────────────┐
│ Create Agent                                    [X]  │
│                                                      │
│ Name:       [_____________________________]          │
│ Icon:       [💬] (click to pick)                     │
│ Category:   [General              ▼]                 │
│ Description:[_____________________________]          │
│                                                      │
│ ── Model & Permissions ──                            │
│                                                      │
│ Model:      [Claude Sonnet 4.6    ▼]                 │
│ Permissions:[Default              ▼]                 │
│ Max turns:  [50__] (blank = unlimited)               │
│                                                      │
│ ── System Prompt ──                                  │
│                                                      │
│ ┌──────────────────────────────────────────────────┐ │
│ │ You are a...                                     │ │
│ │                                                  │ │
│ │                                                  │ │
│ │                                                  │ │
│ └──────────────────────────────────────────────────┘ │
│ [Load from template ▼]  (pre-fill from built-in)     │
│                                                      │
│ ── Tools ──                                          │
│                                                      │
│ ┌──────────────────────────────────────────────────┐ │
│ │ ── File System ──                                │ │
│ │ ☑ Read       ☑ Glob       ☑ Grep                │ │
│ │ ☐ Edit       ☐ Write                             │ │
│ │                                                  │ │
│ │ ── Execution ──                                  │ │
│ │ ☐ Bash                                           │ │
│ │                                                  │ │
│ │ ── Network ──                                    │ │
│ │ ☑ WebFetch    ☐ WebSearch                        │ │
│ │                                                  │ │
│ │ ── Interaction ──                                │ │
│ │ ☑ AskUserQuestion                                │ │
│ └──────────────────────────────────────────────────┘ │
│                                                      │
│ Quick presets: [Read-only] [Full write] [All tools]  │
│                                                      │
│                    [Cancel]  [Create]                 │
└──────────────────────────────────────────────────────┘
```

**Behaviors:**
- All fields required except description and max turns
- "Load from template" dropdown lets you start from a built-in template and customize
- Quick presets set common tool combinations with one click
- Tool checkboxes grouped by category for easy scanning
- When editing an existing template, button says "Save" instead of "Create"
- Creating also spawns the card immediately (unless user just wanted to save the template)

### Tool Selector Component

**File:** `src/renderer/components/AgentCards/ToolSelector.tsx`

Reusable checkbox grid grouped by category:

```typescript
const TOOL_GROUPS = [
  {
    name: 'File System',
    tools: [
      { name: 'Read', label: 'Read', description: 'Read file contents' },
      { name: 'Glob', label: 'Glob', description: 'Find files by pattern' },
      { name: 'Grep', label: 'Grep', description: 'Search file contents' },
      { name: 'Edit', label: 'Edit', description: 'Edit existing files' },
      { name: 'Write', label: 'Write', description: 'Create/overwrite files' },
    ],
  },
  {
    name: 'Execution',
    tools: [
      { name: 'Bash', label: 'Bash', description: 'Run shell commands' },
    ],
  },
  {
    name: 'Network',
    tools: [
      { name: 'WebFetch', label: 'WebFetch', description: 'Fetch web pages' },
      { name: 'WebSearch', label: 'WebSearch', description: 'Search the web' },
    ],
  },
  {
    name: 'Interaction',
    tools: [
      { name: 'AskUserQuestion', label: 'Ask User', description: 'Ask clarifying questions' },
    ],
  },
]

const QUICK_PRESETS = {
  'Read-only': ['Read', 'Glob', 'Grep'],
  'Full write': ['Read', 'Edit', 'Write', 'Bash', 'Glob', 'Grep'],
  'All tools': ['Read', 'Edit', 'Write', 'Bash', 'Glob', 'Grep', 'WebFetch', 'WebSearch', 'AskUserQuestion'],
}
```

---

## 6. Save as Template

Right-click any agent card header → "Save as Template":

1. Pre-fills all fields from the card's current profile (model, tools, system prompt)
2. User names it, picks icon and category
3. Saves to custom templates
4. Appears in the "Custom" section of the template picker

Also accessible via command palette: `Agent: Save Active Card as Template`

---

## 7. Prompt Library

### Prompt Schema

**File:** `src/shared/prompt-types.ts`

```typescript
export interface SavedPrompt {
  id: string
  name: string                    // "Security Review"
  prompt: string                  // the actual prompt text
  category: string                // "Review", "Setup", "Debug", "Custom"
  tags: string[]                  // ["security", "review"]
  model?: string                  // optional model override
  createdAt: number
  lastUsedAt: number
  useCount: number
  isBuiltIn: boolean
}
```

### Built-in Prompts

**File:** `resources/built-in-prompts.json`

```jsonc
[
  {
    "id": "security-review",
    "name": "Security Review",
    "prompt": "Review this codebase for security vulnerabilities. Focus on OWASP Top 10, secrets exposure, input validation, and authentication flaws. Report findings with file:line references and severity ratings.",
    "category": "Review",
    "tags": ["security", "audit", "owasp"],
    "isBuiltIn": true
  },
  {
    "id": "write-tests",
    "name": "Write Tests",
    "prompt": "Write comprehensive tests for the code I'm about to describe. Include unit tests, edge cases, and error scenarios. Follow the project's existing test framework and patterns.",
    "category": "Coding",
    "tags": ["testing", "unit-tests"],
    "isBuiltIn": true
  },
  {
    "id": "code-review",
    "name": "Code Review",
    "prompt": "Review the recent changes in this project. Check for bugs, performance issues, code quality, and maintainability. Suggest improvements where appropriate.",
    "category": "Review",
    "tags": ["review", "quality"],
    "isBuiltIn": true
  },
  {
    "id": "explain-code",
    "name": "Explain This Code",
    "prompt": "Read and explain the codebase structure. What does it do? How is it organized? What are the key components and their responsibilities?",
    "category": "Analysis",
    "tags": ["explain", "understand"],
    "isBuiltIn": true
  },
  {
    "id": "refactor",
    "name": "Refactor for Readability",
    "prompt": "Review the code I'm about to describe and suggest refactoring opportunities. Focus on readability, reducing complexity, and following SOLID principles. Don't over-engineer — keep changes practical.",
    "category": "Coding",
    "tags": ["refactor", "clean-code"],
    "isBuiltIn": true
  },
  {
    "id": "setup-cicd",
    "name": "Set Up CI/CD",
    "prompt": "Set up a CI/CD pipeline for this project. Detect the project type and recommend appropriate tools. Include: linting, type-checking, tests, and build steps. Use GitHub Actions unless I specify otherwise.",
    "category": "Setup",
    "tags": ["ci", "cd", "pipeline", "github-actions"],
    "isBuiltIn": true
  },
  {
    "id": "debug-error",
    "name": "Debug This Error",
    "prompt": "I'm encountering an error. I'll describe it below. Help me find the root cause by reading the relevant code and suggesting targeted debugging steps. Don't guess — gather evidence first.",
    "category": "Debug",
    "tags": ["debug", "error", "troubleshoot"],
    "isBuiltIn": true
  },
  {
    "id": "document-code",
    "name": "Document This Code",
    "prompt": "Write documentation for this project. Include: architecture overview, setup instructions, API documentation (if applicable), and key concepts. Follow the project's existing documentation style.",
    "category": "Coding",
    "tags": ["docs", "documentation", "readme"],
    "isBuiltIn": true
  },
  {
    "id": "performance-review",
    "name": "Performance Review",
    "prompt": "Analyze this codebase for performance issues. Look for: N+1 queries, unnecessary re-renders, memory leaks, large bundle sizes, slow algorithms, and missing caching opportunities.",
    "category": "Review",
    "tags": ["performance", "optimization"],
    "isBuiltIn": true
  },
  {
    "id": "accessibility-audit",
    "name": "Accessibility Audit",
    "prompt": "Audit the UI code for accessibility issues. Check for: missing ARIA labels, keyboard navigation gaps, color contrast violations, missing alt text, focus management issues, and screen reader compatibility.",
    "category": "Review",
    "tags": ["accessibility", "a11y", "wcag"],
    "isBuiltIn": true
  }
]
```

### Prompt Library Panel

**File:** `src/renderer/components/PromptLibrary/PromptLibrary.tsx`

```
┌──────────────────────────────────────────────┐
│ Prompt Library                          [X]  │
│ [Search prompts...]                          │
│                                              │
│ ── Recently Used ──                          │
│                                              │
│  🔍 Security Review              [Send ▶]   │
│  Used 1 hour ago                             │
│                                              │
│ ── Review ──                                 │
│                                              │
│  Security Review                 [Send ▶]   │
│  Code Review                     [Send ▶]   │
│  Performance Review              [Send ▶]   │
│  Accessibility Audit             [Send ▶]   │
│                                              │
│ ── Coding ──                                 │
│                                              │
│  Write Tests                     [Send ▶]   │
│  Refactor for Readability        [Send ▶]   │
│  Document This Code              [Send ▶]   │
│  Set Up CI/CD                    [Send ▶]   │
│                                              │
│ ── Analysis ──                               │
│                                              │
│  Explain This Code               [Send ▶]   │
│                                              │
│ ── Debug ──                                  │
│                                              │
│  Debug This Error                [Send ▶]   │
│                                              │
│ ── Custom ──                                 │
│                                              │
│  (user-saved prompts appear here)            │
│                                              │
│           [+ New Prompt]                     │
└──────────────────────────────────────────────┘
```

**Behaviors:**
- "Send" sends the prompt to the currently selected/active card
- Click prompt name to expand and see the full prompt text
- Right-click → "Edit", "Duplicate", "Delete" (custom only)
- "New Prompt" opens a simple editor (name, prompt text, category, tags)
- Accessible from: command palette (`Prompt: Open Library`), sidebar, keyboard shortcut

### Save from Conversation

Right-click any user message in a card → "Save as Prompt":
- Pre-fills the prompt text from the message
- User names it and categorizes it
- Saves to custom prompts

---

## 8. Card Visual Identity

### Card Header Updates

Agent cards show their template identity in the header:

```
┌─────────────────────────────────────────┐
│ 📋 Planner         opus 4.6    ⚙  ✕    │  ← template icon + name
│ Read · Glob · Grep · Ask · WebFetch    │  ← tool pills
│─────────────────────────────────────────│
```

**Tool pills** — small rounded badges showing which tools this card has:
- Read-only tools: subtle style (muted text)
- Write tools: accent style (slightly highlighted)
- No tools (Chat): "No tools" label

**Engine indicator** — NOT shown in the header (per user preference). Visible in Settings only.

### Card Context Menu

Right-click card header adds new options:
- "Save as Template" → captures profile as custom template
- "Edit Agent Profile" → opens agent editor with current settings
- "Change Model" → model dropdown (existing)
- "View System Prompt" → expandable text view

---

## 9. Updated +New Menu

```
┌────────────────────────────┐
│ ● New Claude               │  ← CLI Engine (existing, unchanged)
│ 💬 New Chat                │  ← SDK Engine, zero tools
│ ● New Agent Card...        │  ← opens template picker
│ ─────────────────────────  │
│ 📁 Open Project            │
│ ✚ Create Project           │
│ >_ Quick Commands          │
└────────────────────────────┘
```

"New Claude" remains as the CLI-powered card for users who want the full CLI experience. "New Chat" is a shortcut for the Chat template. "New Agent Card..." opens the full template picker.

---

## 10. Command Palette Integration

```typescript
// ─── Agent Cards ───
commands.push({
  id: 'agent-picker',
  label: 'Agent: New Card...',
  category: 'Agent',
  keywords: 'create spawn template custom',
  action: () => state.openAgentTemplatePicker(),
})

// Shortcut per built-in template
for (const template of templateStore.getState().getBuiltIn()) {
  commands.push({
    id: `agent:quick:${template.id}`,
    label: `Agent: New ${template.name}`,
    category: 'Agent',
    keywords: `${template.description} ${template.tools.join(' ')} ${template.category}`,
    action: () => state.spawnAgentCard(template),
  })
}

// Custom templates
for (const template of templateStore.getState().getCustom()) {
  commands.push({
    id: `agent:custom:${template.id}`,
    label: `Agent: New "${template.name}"`,
    category: 'Agent',
    keywords: `custom ${template.description} ${template.tools.join(' ')}`,
    action: () => state.spawnAgentCard(template),
  })
}

commands.push({
  id: 'agent-create-template',
  label: 'Agent: Create Custom Template...',
  category: 'Agent',
  keywords: 'new template custom define',
  action: () => state.openAgentEditor(),
})

commands.push({
  id: 'agent-save-as-template',
  label: 'Agent: Save Active Card as Template',
  category: 'Agent',
  keywords: 'save template reuse capture',
  action: () => {
    if (state.selectedCardId) state.saveCardAsTemplate(state.selectedCardId)
  },
})

// ─── Prompt Library ───
commands.push({
  id: 'prompt-library',
  label: 'Prompt: Open Library',
  category: 'Prompt',
  keywords: 'saved templates reuse collection',
  action: () => state.openPromptLibrary(),
})

commands.push({
  id: 'prompt-new',
  label: 'Prompt: New Prompt...',
  category: 'Prompt',
  keywords: 'create save template',
  action: () => state.openPromptEditor(),
})

// Dynamic: one command per saved prompt
for (const prompt of promptStore.getState().prompts) {
  commands.push({
    id: `prompt:send:${prompt.id}`,
    label: `Prompt: Send "${prompt.name}"`,
    category: 'Prompt',
    keywords: `${prompt.category} ${prompt.tags.join(' ')}`,
    action: () => {
      const cardId = state.selectedCardId
      if (cardId) state.sendPromptToCard(cardId, prompt.prompt)
    },
  })
}
```

---

## 11. Spawning an Agent Card

When a user selects a template (from picker, command palette, or +New menu), the spawn flow:

```typescript
// In orbiter-store.ts

spawnAgentCard: async (template: AgentTemplate) => {
  // 1. Record usage
  templateStore.getState().recordUse(template.id)

  // 2. Resolve auth
  // (may throw AuthRequiredError → show setup prompt)

  // 3. Create SDK engine via IPC
  const { engineId } = await window.api.sdkCreate({
    model: template.model,
    systemPrompt: template.systemPrompt,
    tools: template.tools,
    permissionMode: template.permissionMode,
    maxTurns: template.maxTurns,
  })

  // 4. Create card in store
  const cardId = `card-${++cardCounter}`
  const card: CardState = {
    id: cardId,
    engineType: 'sdk',
    engineId,
    label: template.name,
    icon: template.icon,
    model: template.model,
    status: 'idle',
    tools: template.tools,
    permissionMode: template.permissionMode,
    templateId: template.id,
    // ... position, etc.
  }

  // 5. Set up event listener
  window.api.onSdkEvent(engineId, (event) => {
    get().handleSdkEvent(cardId, event)
  })

  // 6. Add to store
  set((state) => ({ cards: { ...state.cards, [cardId]: card } }))
}
```

---

## Files to Create

| File | Purpose |
|------|---------|
| `src/shared/agent-template-types.ts` | AgentTemplate interface |
| `src/shared/prompt-types.ts` | SavedPrompt interface |
| `src/renderer/stores/template-store.ts` | Template CRUD + persistence |
| `src/renderer/stores/prompt-store.ts` | Prompt CRUD + persistence |
| `src/renderer/components/AgentCards/AgentTemplatePicker.tsx` | Template browser dialog |
| `src/renderer/components/AgentCards/AgentEditor.tsx` | Custom template create/edit form |
| `src/renderer/components/AgentCards/ToolSelector.tsx` | Categorized tool checkbox grid |
| `src/renderer/components/AgentCards/TemplateCard.tsx` | Individual template display card |
| `src/renderer/components/PromptLibrary/PromptLibrary.tsx` | Prompt browser panel |
| `src/renderer/components/PromptLibrary/PromptEditor.tsx` | Prompt create/edit form |
| `resources/agent-templates.json` | 10 built-in template definitions |
| `resources/built-in-prompts.json` | 10 built-in prompt definitions |

## Files to Modify

| File | Change |
|------|--------|
| `src/renderer/components/Layout/Sidebar.tsx` | "New Chat" + "New Agent Card..." in +New menu |
| `src/renderer/components/Card/CardHeader.tsx` | Template icon, tool pills, context menu additions |
| `src/renderer/components/Card/CardBody.tsx` | "Save as Prompt" context menu on user messages |
| `src/renderer/components/CommandPalette/commands.ts` | Agent + Prompt commands |
| `src/renderer/stores/orbiter-store.ts` | `spawnAgentCard()`, `handleSdkEvent()`, `sendPromptToCard()` |
| `src/main/ipc-handlers.ts` | Template + prompt persistence handlers |
| `src/preload/index.ts` | Template + prompt API methods |
| `src/shared/types.ts` | Add `engineType`, `engineId`, `icon`, `tools`, `templateId` to CardState |

---

## Resolved Questions

| # | Question | Decision |
|---|----------|----------|
| 1 | Can built-in templates be edited? | **Creates custom copy.** "Customize" button opens editor pre-filled with built-in's config. Original stays untouched — safe for app updates. |
| 2 | Project-scoped agent cards? | **Can attach to project.** Template picker has optional "Project" dropdown. If selected: `cwd` = project path, card appears as project child on canvas. If none: standalone with `cwd` = home. |
| 3 | System prompt visibility | **Toggle — collapsed by default.** Small disclosure button below tool pills. Expand to read. Custom agents get an "Edit" link that opens agent editor. |
| 4 | Prompt library access point | **Both.** Bookmark icon in sidebar footer (next to gear + tutorial) + command palette `Prompt: Open Library`. |
| 5 | Template categories | **Fixed for built-in, freeform for custom.** Built-in: General, Planning, Coding, Analysis, Research. Custom templates: free text input for category. Picker groups automatically. |
| 6 | Icon picker implementation | **Curated fixed set of ~50 development-relevant emoji.** Click to pick. Consistent across platforms, fast, no OS emoji picker needed. Users can paste any emoji into the name field as a workaround. |

---

## Estimated Effort

| Task | Effort |
|------|--------|
| Agent template types + built-in JSON | 0.5 day |
| Template store (CRUD, persistence, usage tracking) | 1 day |
| Template picker dialog | 2 days |
| Agent editor (create/edit form + tool selector) | 2 days |
| Prompt types + built-in JSON | 0.5 day |
| Prompt store (CRUD, persistence) | 0.5 day |
| Prompt library panel + editor | 1.5 days |
| Card header updates (icon, tool pills, context menu) | 1 day |
| "Save as Template" + "Save as Prompt" flows | 0.5 day |
| +New menu updates + command palette | 0.5 day |
| `spawnAgentCard()` store action + IPC | 1 day |
| Testing (templates, prompts, spawn flow, UI) | 1.5 days |
| **Total** | **~12 days** |

---

## Testing Plan

| Test | Type | What It Validates |
|------|------|-------------------|
| Built-in templates load correctly | Unit | JSON parsing, all 10 present |
| Custom template CRUD | Unit | Create, read, update, delete, duplicate |
| Template persistence roundtrip | Integration | Save to disk, reload, data intact |
| Template picker renders all categories | E2E | UI rendering |
| Template picker search filters correctly | E2E | Fuzzy search |
| Spawn from template creates card with correct profile | E2E | Spawn flow |
| Agent editor creates valid template | E2E | Form validation |
| Agent editor "Load from template" pre-fills | E2E | Template loading |
| Tool selector quick presets work | E2E | Preset button |
| "Save as Template" captures card config | E2E | Capture flow |
| Prompt library loads built-in prompts | Unit | JSON parsing |
| Prompt "Send" delivers to active card | E2E | Prompt delivery |
| "Save as Prompt" from conversation | E2E | Context menu flow |
| Command palette shows template shortcuts | Unit | Dynamic commands |
| Command palette shows saved prompts | Unit | Dynamic commands |
