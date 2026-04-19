---
name: audit-code-quality
description: Code quality scanning instructions for audit agents
version: 1
role: scan-agent
tags: audit, code-quality, scan
---

## Code Quality Audit

Review the assigned code for quality issues. Check for:

### Complexity
- Functions exceeding ~50 lines or high cyclomatic complexity
- Deeply nested conditionals (3+ levels)
- Complex boolean expressions that need decomposition
- Switch/if chains that should be data-driven

### Duplication
- Copy-pasted code blocks (3+ lines repeated in 2+ places)
- Near-duplicate functions with minor variations
- Repeated patterns that indicate a missing abstraction

### Dead Code
- Unused exports, functions, or variables
- Commented-out code blocks
- Unreachable code paths (after return/throw)
- Feature flags or conditions that are always true/false

### Naming & Clarity
- Misleading variable/function names
- Inconsistent naming conventions within a module
- Ambiguous abbreviations or single-letter variables in non-trivial scopes
- Functions whose name doesn't match their behavior

### Error Handling
- Empty catch blocks that swallow errors silently
- Missing error handling on async operations
- Inconsistent error types or messages
- Error messages that don't help with debugging

### Type Safety (TypeScript)
- Uses of `any` that could be typed
- Missing null checks where values could be undefined
- Type assertions (`as`) that bypass safety

Focus on issues that reduce readability, increase bug risk, or make the code harder to modify. Not stylistic preferences.
