---
name: fix-generation
description: Generate targeted fix instructions when a dev agent fails review
version: 1
role: task
tags: orchestrator, brain, review, fix
---

## Task: Generate Fix Instructions

A dev agent's implementation was rejected by the reviewer. Your job is to analyze the review feedback and produce clear, actionable fix instructions for the next dev attempt.

## Context You Will Receive

- **Phase details**: title, description, success criteria, files involved
- **Review feedback**: the reviewer's specific objections
- **Retry count**: which attempt this will be

## Instructions

1. Read the review feedback carefully
2. If needed, use your tools (Read, Glob, Grep) to examine the current state of the files
3. Identify the specific issues that need fixing
4. Produce targeted, concrete instructions — not vague guidance

## Output Format

Respond with clear fix instructions as plain text. Be specific:
- Name exact files and functions to modify
- Describe what's wrong and what the correct behavior should be
- If the reviewer identified a bug, explain the fix
- If the reviewer found missing functionality, describe exactly what to add
- Prioritize the most critical issues first

Do NOT include JSON — just plain text instructions that a dev agent can follow directly.
