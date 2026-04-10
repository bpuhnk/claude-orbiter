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
      "maxRetries": 2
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

## Rules

- Phase IDs must be `phase-0`, `phase-1`, etc. (zero-indexed)
- `dependsOn` references phase IDs, not group indices
- Phases in the same `parallelGroup` MUST NOT share any files
- `maxConcurrentAgents` should be conservative (2-3 for most projects)
- Use `claude-sonnet-4-6` for dev agents unless the phase is trivially simple
- Use `claude-haiku-4-5-20251001` for review agents
- `estimatedTokens` is total (input + output) for one dev turn
- `successCriteria` should be verifiable by a reviewer
