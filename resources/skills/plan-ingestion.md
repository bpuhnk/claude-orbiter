---
name: plan-ingestion
description: Analyze a technical plan and produce an ExecutionStrategy with parallelism and file ownership
version: 1
role: task
tags: orchestrator, brain, planning
---

## Task: Analyze Plan and Produce Execution Strategy

You are given a technical implementation plan. Your job is to:

1. **Read the plan** carefully and identify all distinct phases/steps
2. **Explore the codebase** using your tools (Glob, Grep, Read) to understand:
   - Which files exist and where
   - Current patterns and conventions
   - Dependencies between the proposed changes
3. **Determine file ownership** — which files each phase will create or modify
4. **Identify parallelism** — phases that touch entirely different files can run concurrently
5. **Assign parallel groups** — group phases that can run at the same time
6. **Estimate effort** — rough token estimates per phase based on complexity

## Output Format

After your analysis and reasoning, output a single JSON block with this exact structure:

```json
{
  "phases": [
    {
      "id": "phase-0",
      "index": 0,
      "title": "Phase title",
      "description": "What this phase implements",
      "files": ["src/path/to/file.ts"],
      "dependsOn": [],
      "parallelGroup": 0,
      "agentModel": "claude-sonnet-4-6",
      "estimatedTokens": 50000,
      "successCriteria": "File exists and exports the expected types",
      "maxRetries": 2,
      "subAgents": [
        {
          "files": ["src/path/to/file-a.ts", "src/path/to/file-b.ts"],
          "description": "Handle the API layer changes"
        },
        {
          "files": ["src/path/to/file-c.ts"],
          "description": "Handle the UI components"
        }
      ]
    }
  ],
  "parallelGroups": [
    {
      "groupIndex": 0,
      "phaseIds": ["phase-0", "phase-1"],
      "description": "Independent foundation work"
    }
  ],
  "agentManifest": {
    "brainModel": "claude-opus-4-6",
    "brainCount": 1,
    "devModel": "claude-sonnet-4-6",
    "devCount": 3,
    "reviewModel": "claude-haiku-4-5-20251001",
    "reviewCount": 3,
    "maxConcurrentAgents": 2
  },
  "brainReasoning": "Brief explanation of your strategy decisions"
}
```

## Critical: Never Read Binary Files

**NEVER use the Read tool on image or binary files.** This includes: `.png`, `.jpg`, `.jpeg`, `.gif`, `.svg`, `.webp`, `.ico`, `.bmp`, `.tiff`, `.pdf`, `.woff`, `.woff2`, `.ttf`, `.eot`, `.mp3`, `.mp4`, `.zip`, `.tar`, `.gz`, `.bin`, `.exe`, `.dll`, `.so`, `.dylib`.

Reading a binary file injects its raw content into your conversation history. Since your session persists across multiple invocations, this corrupts ALL future API calls with an unprocessable content block, causing permanent 400 errors for the rest of the orchestration.

Use Glob and Grep to find and reference these files by path only.

## Rules

- You MUST produce at least 1 phase. If the plan is unclear, create phases for the most reasonable interpretation. Never output an empty phases array.
- Phase IDs must be `phase-0`, `phase-1`, etc. (zero-indexed)
- `dependsOn` references phase IDs, not group indices
- Phases in the same `parallelGroup` MUST NOT share any files
- `maxConcurrentAgents` should be conservative (2-3 for most projects)
- Use `claude-haiku-4-5-20251001` for review agents
- `estimatedTokens` is total (input + output) for one dev turn
- `successCriteria` should be verifiable by a reviewer

## Model Selection Rules

Default to `claude-sonnet-4-6` for all dev agents. Only assign `claude-haiku-4-5-20251001` when a phase meets ALL of the following criteria:

- **Single file** — touches exactly 1 file
- **Mechanical change** — the edit is one of:
  - Adding/removing imports or exports
  - Renaming a symbol (variable, function, type)
  - Adding a field/property to an existing interface, type, or object literal
  - Updating a config value, constant, or string literal
  - Deleting dead/unused code
- **No logic** — no conditionals, loops, error handling, or algorithmic reasoning required
- **No tests** — phase does not involve writing or modifying test files

If uncertain, use Sonnet. A failed Haiku attempt costs more than using Sonnet upfront due to retry overhead.

When assigning Haiku, include the reason in `brainReasoning` (e.g., "phase-2 assigned Haiku: single-file import addition").

## Sub-Agent Rules (Fan-Out Within a Phase)

The `subAgents` field is **optional**. Only include it when:
- A phase touches **6 or more files** with **low coupling** between them
- The files can be cleanly partitioned into independent groups

When using `subAgents`:
- Each sub-agent owns a **disjoint** set of files — NO overlapping files between sub-agents
- The phase's top-level `files` array must equal the union of all sub-agent `files`
- Each sub-agent's `description` should explain what that agent is responsible for
- Aim for 2-4 sub-agents per phase (not more)
- If a phase has tightly coupled files that need coordinated changes, do NOT use sub-agents — keep it as a single dev agent
- Omit `subAgents` entirely (or use an empty array) for single-dev phases
