---
name: audit-architecture
description: Architecture review scanning instructions for audit agents
version: 1
role: scan-agent
tags: audit, architecture, scan
---

## Architecture Audit

Review the assigned code for architectural issues. Check for:

### Coupling & Cohesion
- Tight coupling between modules that should be independent
- Circular dependencies between files or modules
- God classes/modules with too many responsibilities
- Feature envy (code reaching deep into other modules' internals)

### Layer Violations
- UI code directly accessing data stores or APIs (bypassing service layer)
- Business logic in presentation components
- Data access code mixed with business rules
- Shared types that leak implementation details across boundaries

### Pattern Violations
- Inconsistent patterns within the same codebase area
- State management bypassing established patterns (direct mutations, etc.)
- Error handling inconsistencies (some paths throw, others return null)
- Missing abstractions where patterns repeat 3+ times

### Module Boundaries
- Oversized modules that should be split
- Modules with unclear or overlapping responsibilities
- Missing interfaces/contracts between major subsystems
- Internal implementation details exposed in public APIs

### Scalability Concerns
- Designs that assume small data sizes
- Missing pagination or streaming for growing datasets
- Singleton patterns that prevent horizontal scaling
- Hardcoded limits or magic numbers

Focus on structural issues that affect long-term maintainability, not stylistic preferences. Provide specific file paths and explain the dependency relationship or violation.
