---
name: workflow-summary
description: Generate a summary of a completed workflow
version: 1
role: task
tags: orchestrator, brain, summary
---

## Task: Workflow Summary

All phases of the workflow have completed. Generate a concise summary for the user.

## Context You Will Receive

- List of all phases with their final statuses
- Which phases passed, failed, were skipped, or errored
- Total cost and time

## Output Format

Respond with a plain text summary that includes:

1. **Overall result** — success, partial success, or completion with issues
2. **Phase outcomes** — one line per phase with status
3. **Key changes** — what was built/modified (files, features)
4. **Issues** — any skipped or errored phases and why
5. **Recommendations** — any follow-up work the user should consider

Keep it concise — aim for 10-20 lines. The user can drill into individual phase details if they need more.
