---
name: audit-test-coverage
description: Test coverage scanning instructions for audit agents
version: 1
role: scan-agent
tags: audit, test-coverage, scan
---

## Test Coverage Audit

Review the assigned code for testing gaps. Check for:

### Missing Tests
- Public functions/methods with no corresponding test
- Complex business logic without unit tests
- Error paths and edge cases not tested
- API endpoints or event handlers without integration tests

### Test Quality
- Tests that only check the happy path
- Missing assertions (tests that pass without verifying anything)
- Tests tightly coupled to implementation details (will break on refactor)
- Flaky tests relying on timing, ordering, or external state

### Edge Cases
- Boundary conditions not tested (empty arrays, null, 0, negative numbers)
- Error handling paths not exercised
- Concurrent/async race conditions not tested
- Large input sizes not tested for performance-sensitive code

### Test Organization
- Test files that don't match source file structure
- Missing test utilities for common setup/teardown
- Duplicated test setup that should be shared fixtures

### Critical Untested Paths
- Authentication and authorization logic
- Data validation at system boundaries
- State machine transitions
- Cleanup/teardown/dispose logic

For each finding, identify the source file that lacks testing and describe what test cases should be added. Prioritize by risk: code that handles user input, money, or security should have highest coverage.
