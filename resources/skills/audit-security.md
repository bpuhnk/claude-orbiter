---
name: audit-security
description: Security vulnerability scanning instructions for audit agents
version: 1
role: scan-agent
tags: audit, security, scan
---

## Security Audit

Perform a thorough security audit of the assigned code. Check for:

### Injection Vulnerabilities
- SQL injection (raw queries, string concatenation in SQL)
- Command injection (unsanitized shell commands, exec/spawn with user input)
- XSS (unescaped user input in HTML/JSX, dangerouslySetInnerHTML)
- Path traversal (user-controlled file paths without validation)
- Template injection (user input in template strings)

### Authentication & Authorization
- Hardcoded credentials, API keys, or secrets in source code
- Missing authentication on sensitive endpoints
- Broken access control (privilege escalation, IDOR)
- Insecure session management (predictable tokens, missing expiry)
- Missing CSRF protection on state-changing operations

### Data Exposure
- Sensitive data in logs (passwords, tokens, PII)
- Overly verbose error messages exposing internals
- Unencrypted storage of sensitive data
- Missing input validation at system boundaries

### Dependency & Configuration
- Known vulnerable dependencies (check package.json/requirements.txt versions)
- Insecure default configurations
- Debug mode enabled in production code
- Exposed internal endpoints or admin panels

### Cryptography
- Weak or broken crypto algorithms (MD5, SHA1 for security)
- Hardcoded encryption keys
- Insecure random number generation for security purposes

Focus on real, exploitable vulnerabilities. Avoid flagging theoretical issues with no practical impact. Provide specific file paths, line numbers, and reproduction steps where possible.
