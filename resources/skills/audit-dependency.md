---
name: audit-dependency
description: Dependency audit scanning instructions for audit agents
version: 1
role: scan-agent
tags: audit, dependency, scan
---

## Dependency Audit

Review the assigned code's dependencies. Check for:

### Outdated Dependencies
- Dependencies with major version updates available
- Dependencies with known security vulnerabilities
- Dependencies no longer maintained (archived repos, no recent commits)
- Dependencies with deprecation notices

### Unused Dependencies
- Packages listed in package.json/requirements.txt but never imported
- DevDependencies used in production code or vice versa
- Packages imported but only used in dead code paths

### Duplicate Dependencies
- Multiple packages providing the same functionality
- Different versions of the same package in the dependency tree
- Polyfills for features natively available in the target runtime

### License Compliance
- Dependencies with restrictive licenses (GPL, AGPL) in proprietary projects
- Missing license information
- License incompatibilities in the dependency chain

### Supply Chain Risk
- Dependencies with very few maintainers
- Dependencies pulling from non-standard registries
- Post-install scripts that could execute arbitrary code
- Unpinned dependency versions allowing unexpected updates

Read package.json, lock files, and import statements to cross-reference what's declared versus what's actually used. For each finding, specify the package name, current version, and recommended action.
