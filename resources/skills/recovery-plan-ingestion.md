---
name: recovery-plan-ingestion
description: Analyze partial workflow state and produce a RecoveryStrategy for completing failed orchestration
version: 1
role: task
tags: orchestrator, brain, recovery, planning
---

## Task: Analyze Failed Workflow and Produce Recovery Strategy

A multi-agent orchestration workflow has partially completed and encountered errors. Your job is to analyze the current state of the codebase (which has been modified by completed phases) and produce a recovery plan.

### Context Files

You will be provided paths to:
- **Recovery context file** — summary of completed phases, error details, original plan
- **`failure-log.md`** — structured history of all failures with review feedback
- **Hash manifests** — `phase-N-baseline.manifest.json` and `phase-N-failure.manifest.json` showing which files changed
- **Content snapshots** — `snapshots/phase-N/` directories with pre-phase file contents

### Critical: Never Read Binary Files

**NEVER use the Read tool on image or binary files.** This includes: `.png`, `.jpg`, `.jpeg`, `.gif`, `.svg`, `.webp`, `.ico`, `.bmp`, `.tiff`, `.pdf`, `.woff`, `.woff2`, `.ttf`, `.eot`, `.mp3`, `.mp4`, `.zip`, `.tar`, `.gz`, `.bin`, `.exe`, `.dll`, `.so`, `.dylib`.

Reading a binary file injects its raw content into your conversation history. Since your session persists across multiple invocations, this corrupts ALL future API calls with an unprocessable content block, causing permanent 400 errors for the rest of the orchestration.

Use Glob and Grep to find and reference these files by path only.

### Steps

1. **Read the recovery context file** to understand what completed, what failed, and the original plan
2. **Read `failure-log.md`** for structured failure history with review feedback
3. **Read hash manifests** to understand which files changed during failed phases (diff baseline vs failure manifests)
4. **Read content snapshots** to see the before-state of key files
5. **Explore the codebase** with Glob, Grep, and Read to see the CURRENT state after partial modifications
6. **Decide per failed/pending phase**:
   - Can we build on partial work? (files are in a reasonable intermediate state)
   - Should we recommend reverting specific files? (partial work is broken/conflicting)
   - Can phases be merged or split for better recovery?
7. **Identify important indicators** — requirements the user should be aware of before approving

### Important Indicators

Flag any of these that apply to recovery phases:
- `database-migration` — schema changes, migration files, ALTER TABLE statements
- `api-key` — external API credentials or secrets needed
- `destructive-operation` — data deletion, table drops, file removal, irreversible changes
- `external-service` — calls to external APIs, webhooks, third-party services
- `breaking-change` — public API modifications, interface changes, removed exports

Severity levels:
- `critical` — blocks execution or risks data loss (e.g., destructive migration without backup)
- `warning` — needs user attention but won't break things (e.g., API key required in env)
- `info` — informational, no action needed (e.g., new external dependency added)

### Output Format

After your analysis and reasoning, output a single JSON block with this exact structure:

```json
{
  "completedPhases": [
    {
      "phaseId": "phase-0",
      "title": "Phase title",
      "status": "done",
      "devCostUsd": 0.15,
      "reviewCostUsd": 0.02
    }
  ],
  "errorContext": [
    {
      "phaseId": "phase-2",
      "title": "Phase that failed",
      "retryCount": 2,
      "maxRetries": 2,
      "lastReviewFeedback": "Brief summary of why it failed",
      "escalationReason": null
    }
  ],
  "recoveryPhases": [
    {
      "id": "recovery-phase-0",
      "index": 0,
      "title": "Recovery phase title",
      "description": "What this recovery phase does, including any file reverts needed",
      "files": ["src/path/to/file.ts"],
      "dependsOn": [],
      "parallelGroup": 0,
      "agentModel": "claude-sonnet-4-6",
      "estimatedTokens": 50000,
      "successCriteria": "Verifiable completion criteria",
      "maxRetries": 2
    }
  ],
  "parallelGroups": [
    {
      "groupIndex": 0,
      "phaseIds": ["recovery-phase-0"],
      "description": "Group description"
    }
  ],
  "agentManifest": {
    "brainModel": "claude-opus-4-6",
    "brainCount": 1,
    "devModel": "claude-sonnet-4-6",
    "devCount": 2,
    "reviewModel": "claude-haiku-4-5-20251001",
    "reviewCount": 2,
    "maxConcurrentAgents": 2
  },
  "importantIndicators": [
    {
      "type": "database-migration",
      "description": "Phase requires running prisma migrate",
      "severity": "warning"
    }
  ],
  "brainReasoning": "Explanation of recovery decisions — what's being kept, what's being redone, why"
}
```

### Rules

- Recovery phase IDs must be `recovery-phase-0`, `recovery-phase-1`, etc.
- `dependsOn` references recovery phase IDs only (not original phase IDs)
- Recovery phases MUST NOT overlap files with completed phases (those are done)
- If the failed phase's partial work is salvageable, say so in the description and build on it
- If files need reverting, include that in the phase description (the dev agent will handle it)
- `importantIndicators` defaults to `[]` if nothing flagged
- Keep recovery minimal — only phases needed to finish the original plan
- `costSpentSoFar` will be calculated by the orchestrator from completed phase costs
