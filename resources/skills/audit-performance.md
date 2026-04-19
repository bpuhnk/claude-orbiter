---
name: audit-performance
description: Performance audit scanning instructions for audit agents
version: 1
role: scan-agent
tags: audit, performance, scan
---

## Performance Audit

Analyze the assigned code for performance issues. Check for:

### Algorithmic Complexity
- O(n^2) or worse loops on potentially large datasets
- Unnecessary nested iterations
- Missing early exits or short-circuits
- Redundant computations that could be memoized

### Memory & Resource Leaks
- Event listeners not cleaned up (missing removeEventListener/unsubscribe)
- Intervals/timeouts not cleared on teardown
- Growing Maps/Sets/arrays without bounds
- Large objects retained in closures unnecessarily

### React/UI Performance (if applicable)
- Unnecessary re-renders (missing useMemo/useCallback where expensive)
- Large component trees re-rendering on unrelated state changes
- Missing React.memo on frequently rendered pure components
- Expensive computations in render path (should be in useMemo)
- Missing key props or unstable keys in lists

### I/O & Network
- N+1 query patterns (sequential DB calls in loops)
- Missing pagination on large data fetches
- Synchronous file I/O on the main thread
- Unbatched API calls that could be consolidated
- Missing debounce/throttle on frequent events

### Bundle & Loading
- Large unused imports or dependencies
- Dynamic imports that should be code-split
- Synchronous require() blocking startup
- Unoptimized asset loading

Focus on issues with measurable impact. Provide specific file paths, line numbers, and estimated severity based on how often the hot path is hit.
