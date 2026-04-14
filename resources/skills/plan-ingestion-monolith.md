---
name: plan-ingestion-monolith
description: Analyze a large plan and decompose into independent sub-plans for hierarchical orchestration
version: 1
role: task
tags: orchestrator, brain, planning, monolith
---

## Task: Analyze Plan and Produce Hierarchical Execution Strategy

You are given a large technical implementation plan. Monolith Mode is enabled, meaning you should decompose this plan into **independent sub-plans** that can be orchestrated by separate child orchestrators.

Your job is to:

1. **Read the plan** carefully and identify distinct workstreams or sub-projects
2. **Explore the codebase** using your tools (Glob, Grep, Read) to understand dependencies
3. **Group related phases** into sub-plans — each sub-plan should be a coherent unit of work
4. **Identify dependencies between sub-plans** — which sub-plans must complete before others can start
5. **Within each sub-plan**, produce the standard phase breakdown (same as normal plan-ingestion)

## Output Format

After your analysis, output a single JSON block with this structure:

```json
{
  "subPlans": [
    {
      "id": "subplan-0",
      "title": "Auth System Rebuild",
      "description": "Complete auth system overhaul including middleware, tokens, and session management",
      "dependsOn": [],
      "phases": [
        {
          "id": "phase-0",
          "index": 0,
          "title": "Auth types and interfaces",
          "description": "Define new auth types",
          "files": ["src/auth/types.ts"],
          "dependsOn": [],
          "parallelGroup": 0,
          "agentModel": "claude-sonnet-4-6",
          "estimatedTokens": 30000,
          "successCriteria": "Types exported correctly",
          "maxRetries": 2
        }
      ],
      "parallelGroups": [
        {
          "groupIndex": 0,
          "phaseIds": ["phase-0"],
          "description": "Foundation types"
        }
      ]
    }
  ],
  "phases": [],
  "parallelGroups": [],
  "agentManifest": {
    "brainModel": "claude-opus-4-6",
    "brainCount": 1,
    "devModel": "claude-sonnet-4-6",
    "devCount": 6,
    "reviewModel": "claude-haiku-4-5-20251001",
    "reviewCount": 6,
    "maxConcurrentAgents": 4
  },
  "brainReasoning": "Brief explanation of how you decomposed the plan into sub-plans"
}
```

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

## Critical: Never Read Binary Files

**NEVER use the Read tool on image or binary files.** This includes: `.png`, `.jpg`, `.jpeg`, `.gif`, `.svg`, `.webp`, `.ico`, `.bmp`, `.tiff`, `.pdf`, `.woff`, `.woff2`, `.ttf`, `.eot`, `.mp3`, `.mp4`, `.zip`, `.tar`, `.gz`, `.bin`, `.exe`, `.dll`, `.so`, `.dylib`.

Reading a binary file injects its raw content into your conversation history. Since your session persists across multiple invocations, this corrupts ALL future API calls with an unprocessable content block, causing permanent 400 errors for the rest of the orchestration.

Use Glob and Grep to find and reference these files by path only.

## Rules

- You MUST produce at least 1 sub-plan with at least 1 phase each. If the plan is unclear, create sub-plans for the most reasonable interpretation. Never output empty arrays.
- Sub-plan IDs must be `subplan-0`, `subplan-1`, etc. (zero-indexed)
- Phase IDs within each sub-plan are scoped: `phase-0`, `phase-1`, etc. (reset per sub-plan)
- `dependsOn` at the sub-plan level references other sub-plan IDs
- Sub-plans that touch entirely different areas of the codebase should have no dependencies
- Each sub-plan should be 2-6 phases (not too granular, not too large)
- Aim for 2-5 sub-plans total — if the plan only has one workstream, just use 1 sub-plan
- The top-level `phases` array should be empty (all phases live inside sub-plans)
- File ownership rules apply ACROSS sub-plans — no two sub-plans should modify the same file
- If two workstreams share files, merge them into one sub-plan or establish a dependency
- The `subAgents` field can also be used within sub-plan phases (same rules as normal)
