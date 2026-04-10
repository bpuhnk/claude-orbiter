---
name: escalation
description: Decide how to handle a phase that has exhausted all retry attempts
version: 1
role: task
tags: orchestrator, brain, escalation
---

## Task: Escalation Decision

A phase has failed review and exhausted all retry attempts. You must decide how to proceed.

## Context You Will Receive

- **Phase details**: title, description, files, attempt history
- **Review history**: all review feedback across attempts
- **Workflow state**: other phases, their statuses, dependencies

## Decision Options

Choose ONE action:

1. **skip** — Mark this phase as skipped and continue with dependent phases. Use when:
   - The phase is non-critical (e.g., documentation, tests)
   - Dependent phases can function without it
   - The failures are minor and won't cascade

2. **pause** — Pause the entire workflow for human intervention. Use when:
   - The phase is critical to dependent phases
   - The failures suggest a fundamental misunderstanding
   - Human judgment is needed to resolve the issue

3. **abort** — Stop the entire workflow. Use when:
   - The failures indicate the plan itself is flawed
   - Continuing would waste resources on doomed phases
   - A complete re-plan is needed

## Output Format

```json
{
  "action": "skip" | "pause" | "abort",
  "reason": "Brief explanation of why this action was chosen"
}
```

## Principles

- Default to **pause** when uncertain — it's the safest option
- Only **skip** if you're confident downstream phases won't break
- Only **abort** if the plan itself is fundamentally flawed
