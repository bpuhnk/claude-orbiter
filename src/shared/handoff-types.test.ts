import { describe, it, expect } from 'vitest'
import {
  detectArtifact,
  shouldExitLoop,
  TEMPLATE_TRANSFORMS,
  ARTIFACT_PATTERNS,
  LOOP_EXIT_PATTERNS,
} from './handoff-types'

describe('detectArtifact', () => {
  it('detects a plan artifact', () => {
    expect(detectArtifact('## Implementation Plan\n### Step 1\nDo the thing')).toBe('plan')
  })

  it('detects plan via Phase heading', () => {
    expect(detectArtifact('## Phase 1\nSetup the environment')).toBe('plan')
  })

  it('detects a review artifact', () => {
    expect(detectArtifact('## Code Review\n### Findings\nseverity: critical')).toBe('review')
  })

  it('detects review by severity alone', () => {
    expect(detectArtifact('Found issue with severity: high in auth module')).toBe('review')
  })

  it('detects test-results artifact', () => {
    expect(detectArtifact('Tests passed: 42 passing, 0 failing')).toBe('test-results')
  })

  it('detects test-results with alternate format', () => {
    expect(detectArtifact('12 passing, 3 failing')).toBe('test-results')
  })

  it('detects error-analysis artifact', () => {
    expect(detectArtifact('## Root Cause\nThe database connection pool was exhausted')).toBe('error-analysis')
  })

  it('detects error-analysis via Diagnosis', () => {
    expect(detectArtifact('### Diagnosis\nMemory leak in event handler')).toBe('error-analysis')
  })

  it('detects documentation artifact', () => {
    expect(detectArtifact('# API Reference\n\n## Endpoints')).toBe('documentation')
  })

  it('returns null for plain text', () => {
    expect(detectArtifact('Just a normal message with no special format')).toBeNull()
  })

  it('returns null for empty string', () => {
    expect(detectArtifact('')).toBeNull()
  })

  it('returns first match when multiple patterns match', () => {
    // A message with both plan and review patterns — plan should win (checked first)
    const text = '## Implementation Plan\n### Findings\nseverity: high'
    const result = detectArtifact(text)
    expect(result).toBe('plan')
  })
})

describe('shouldExitLoop', () => {
  it('exits on REVIEW APPROVED', () => {
    expect(shouldExitLoop('REVIEW APPROVED - all changes look good')).toBe(true)
  })

  it('exits on all issues resolved', () => {
    expect(shouldExitLoop('Great news: all issues have been resolved.')).toBe(true)
  })

  it('exits on no remaining issues', () => {
    expect(shouldExitLoop('There are no remaining issues to address.')).toBe(true)
  })

  it('exits on no outstanding issues', () => {
    expect(shouldExitLoop('No outstanding issues found.')).toBe(true)
  })

  it('exits on LGTM', () => {
    expect(shouldExitLoop('LGTM - ship it!')).toBe(true)
  })

  it('is case insensitive', () => {
    expect(shouldExitLoop('lgtm')).toBe(true)
    expect(shouldExitLoop('review approved')).toBe(true)
  })

  it('does not exit on normal text', () => {
    expect(shouldExitLoop('I found 3 issues that need fixing')).toBe(false)
  })

  it('does not exit on empty string', () => {
    expect(shouldExitLoop('')).toBe(false)
  })

  it('does not exit on partial matches', () => {
    expect(shouldExitLoop('The review is not yet approved')).toBe(false)
  })
})

describe('TEMPLATE_TRANSFORMS', () => {
  it('passes planner content through unchanged', () => {
    const transform = TEMPLATE_TRANSFORMS['planner']
    expect(transform.replace('{content}', 'my plan')).toBe('my plan')
  })

  it('wraps reviewer content with context', () => {
    const transform = TEMPLATE_TRANSFORMS['reviewer']
    expect(transform.replace('{content}', 'found a bug')).toContain('review findings')
    expect(transform.replace('{content}', 'found a bug')).toContain('found a bug')
  })

  it('wraps security-auditor content', () => {
    const transform = TEMPLATE_TRANSFORMS['security-auditor']
    expect(transform.replace('{content}', 'XSS found')).toContain('security audit')
    expect(transform.replace('{content}', 'XSS found')).toContain('XSS found')
  })

  it('wraps debugger content', () => {
    const transform = TEMPLATE_TRANSFORMS['debugger']
    expect(transform.replace('{content}', 'root cause')).toContain('diagnosis')
    expect(transform.replace('{content}', 'root cause')).toContain('root cause')
  })

  it('has transforms for all expected templates', () => {
    const expected = ['planner', 'cli-planner', 'reviewer', 'security-auditor', 'debugger', 'test-writer', 'researcher', 'documenter']
    for (const key of expected) {
      expect(TEMPLATE_TRANSFORMS).toHaveProperty(key)
    }
  })
})

describe('ARTIFACT_PATTERNS', () => {
  it('has patterns for all artifact types', () => {
    const types = ['plan', 'review', 'test-results', 'error-analysis', 'documentation']
    for (const type of types) {
      expect(ARTIFACT_PATTERNS).toHaveProperty(type)
      expect(ARTIFACT_PATTERNS[type as keyof typeof ARTIFACT_PATTERNS].length).toBeGreaterThan(0)
    }
  })
})
