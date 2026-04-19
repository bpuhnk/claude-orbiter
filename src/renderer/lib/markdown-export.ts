// ─── Markdown Export Engine ───
// Exports agent card data as structured markdown files with YAML frontmatter
// for use with Obsidian, Dataview, or any markdown-based knowledge base.

import type { CardState, ConversationMessage, MessageContent } from '../../shared/types'
import type { OrchestratorEntry, PhaseDefinition } from '../../shared/orchestrator-types'
import type { AuditFinding, AuditorEntry } from '../../shared/auditor-types'

// ─── Workspace / Path Helpers ───

export type WorkspaceBucket = 'plans' | 'audits' | 'agents'

/** Slugified project folder name. Falls back to an id slice on empty/duplicate-after-slug. */
export function getProjectFolderName(projectName: string, projectId: string): string {
  const slug = slugify(projectName, 60)
  if (slug) return slug
  return `project-${projectId.slice(-6)}`
}

/** Vault → project base path: `{vault}/{project-slug}`. */
export function getProjectBasePath(exportPath: string, projectName: string, projectId: string): string {
  return `${exportPath}/${getProjectFolderName(projectName, projectId)}`
}

/** Derive the workspace bucket for an orchestrator. Audit-linked orchestrators → 'audits'. */
export function classifyOrchestrator(orchId: string, auditOrchIds: Set<string>): WorkspaceBucket {
  return auditOrchIds.has(orchId) ? 'audits' : 'plans'
}

// ─── Types ───

export type OrbiterNodeType = 'agent-run' | 'orchestrator' | 'phase' | 'team-lead' | 'review' | 'plan'

export interface ExportContext {
  card: CardState
  projectId: string
  projectName: string
  projectPath: string
  exportPath: string
  orchestrator?: OrchestratorEntry | null
  parentCardId?: string | null
  parentFileName?: string        // structured filename (without .md) for wiki-link resolution
  siblingCardIds?: string[]
  siblingFileNames?: string[]    // structured filenames for wiki-links
  ownedFiles?: string[]
  depth?: number
  orchCtx?: CardOrchContext       // orchestrator context for structured filename generation
  overrideFileName?: string       // pre-computed filename (for deduplication)
}

/** Context linking a card to its orchestrator, phase, and role. */
interface CardOrchContext {
  orch: OrchestratorEntry
  phase?: PhaseDefinition
  role: 'orchestrator' | 'brain' | 'dev' | 'review' | 'sub-agent'
  subAgentIndex?: number   // 1-based, for fan-out
}

export interface ExecutionHistoryEntry {
  timestamp: number
  type: 'tool-use' | 'file-edit' | 'file-create' | 'file-read' | 'bash-command' | 'test-run' | 'error' | 'sub-agent' | 'completion'
  summary: string
  detail?: string
}

interface FileDiffResult {
  filePath: string
  diff: string
  source: 'git' | 'snapshot' | 'unavailable'
}

// ─── Execution History Derivation ───

export function deriveExecutionHistory(messages: ConversationMessage[]): ExecutionHistoryEntry[] {
  const history: ExecutionHistoryEntry[] = []

  for (const msg of messages) {
    if (msg.role !== 'assistant') continue

    for (const block of msg.content) {
      if (block.type === 'tool_use') {
        const entry = toolUseToHistoryEntry(block, msg.timestamp)
        if (entry) history.push(entry)
      }
    }
  }

  // Add error entries from tool results
  for (const msg of messages) {
    for (const block of msg.content) {
      if (block.type === 'tool_result' && block.isError) {
        history.push({
          timestamp: msg.timestamp,
          type: 'error',
          summary: `Tool error`,
          detail: typeof block.content === 'string' ? block.content.slice(0, 500) : undefined,
        })
      }
    }
  }

  return history.sort((a, b) => a.timestamp - b.timestamp)
}

function toolUseToHistoryEntry(
  block: Extract<MessageContent, { type: 'tool_use' }>,
  timestamp: number,
): ExecutionHistoryEntry | null {
  const input = block.input as Record<string, unknown>

  switch (block.name) {
    case 'Write':
    case 'write':
      return {
        timestamp,
        type: 'file-create',
        summary: `Created ${input.file_path || input.path || 'file'}`,
      }
    case 'Edit':
    case 'edit':
      return {
        timestamp,
        type: 'file-edit',
        summary: `Edited ${input.file_path || input.path || 'file'}`,
      }
    case 'Read':
    case 'read':
      return {
        timestamp,
        type: 'file-read',
        summary: `Read ${input.file_path || input.path || 'file'}`,
      }
    case 'Bash':
    case 'bash': {
      const cmd = (input.command as string) || ''
      const short = cmd.length > 80 ? cmd.slice(0, 77) + '...' : cmd
      const isTest = /\b(test|jest|vitest|pytest|mocha|cargo test)\b/i.test(cmd)
      return {
        timestamp,
        type: isTest ? 'test-run' : 'bash-command',
        summary: isTest ? `Ran tests: ${short}` : `Ran: ${short}`,
      }
    }
    case 'Agent':
    case 'agent':
      return {
        timestamp,
        type: 'sub-agent',
        summary: `Spawned sub-agent: ${input.description || input.prompt || 'task'}`,
      }
    default:
      // Skip common read-only tools that aren't interesting for history
      if (['Glob', 'Grep', 'glob', 'grep'].includes(block.name)) return null
      return {
        timestamp,
        type: 'tool-use',
        summary: `Used ${block.name}`,
      }
  }
}

// ─── File Extraction ───

export function extractFilesTouched(messages: ConversationMessage[]): string[] {
  const files = new Set<string>()
  for (const msg of messages) {
    for (const block of msg.content) {
      if (block.type !== 'tool_use') continue
      const input = block.input as Record<string, unknown>
      const name = block.name.toLowerCase()
      if (name === 'write' || name === 'edit' || name === 'notebookedit') {
        const path = (input.file_path || input.path) as string | undefined
        if (path) files.add(path)
      }
    }
  }
  return [...files].sort()
}

// ─── Task/Prompt Extraction ───

function extractOriginalTask(messages: ConversationMessage[]): string {
  for (const msg of messages) {
    if (msg.role === 'user') {
      const texts: string[] = []
      for (const block of msg.content) {
        if (block.type === 'text') texts.push(block.text)
      }
      if (texts.length > 0) return texts.join('\n')
    }
  }
  return '(no task provided)'
}

// ─── Diff Engine ───

async function getGitDiffs(filePaths: string[]): Promise<FileDiffResult[]> {
  const results: FileDiffResult[] = []
  for (const filePath of filePaths) {
    try {
      const result = await window.api.gitDiffFile(filePath)
      if (result.success && result.diff) {
        results.push({ filePath, diff: result.diff, source: 'git' })
      } else {
        results.push({ filePath, diff: '', source: 'git' })
      }
    } catch {
      results.push({ filePath, diff: '', source: 'unavailable' })
    }
  }
  return results
}

async function getSnapshotDiffs(
  projectPath: string,
  workflowId: string,
  phases: PhaseDefinition[],
  filePaths: string[],
): Promise<FileDiffResult[]> {
  const results: FileDiffResult[] = []

  for (const filePath of filePaths) {
    // Find the snapshot for this file across phases
    let snapshotContent: string | null = null
    const fileName = filePath.split('/').pop() || ''

    for (const phase of phases) {
      const snapshotPath = `${projectPath}/.orbiter/workflows/${workflowId}/snapshots/phase-${phase.index}/${fileName}`
      try {
        const result = await window.api.readFile(snapshotPath)
        if (result.success && result.content !== undefined) {
          snapshotContent = result.content
          break
        }
      } catch { /* continue */ }
    }

    // Read current file
    let currentContent: string | null = null
    try {
      const result = await window.api.readFile(filePath)
      if (result.success && result.content !== undefined) {
        currentContent = result.content
      }
    } catch { /* file doesn't exist anymore */ }

    if (snapshotContent !== null && currentContent !== null) {
      const diff = generateSimpleDiff(snapshotContent, currentContent, filePath)
      results.push({ filePath, diff, source: 'snapshot' })
    } else if (currentContent !== null && snapshotContent === null) {
      // New file — show all as additions
      const lines = currentContent.split('\n')
      const diff = lines.map((l) => `+ ${l}`).join('\n')
      results.push({ filePath, diff: `--- /dev/null\n+++ ${filePath}\n${diff}`, source: 'snapshot' })
    } else {
      results.push({ filePath, diff: '', source: 'snapshot' })
    }
  }

  return results
}

function generateSimpleDiff(before: string, after: string, filePath: string): string {
  const oldLines = before.split('\n')
  const newLines = after.split('\n')

  if (before === after) return ''

  // Simple line-by-line diff using LCS
  const lines: string[] = [`--- a/${filePath}`, `+++ b/${filePath}`]

  // Find changed regions
  let i = 0, j = 0
  while (i < oldLines.length || j < newLines.length) {
    if (i < oldLines.length && j < newLines.length && oldLines[i] === newLines[j]) {
      i++; j++
      continue
    }

    // Find the extent of the change
    const startI = i, startJ = j

    // Look ahead for the next matching line
    let matchFound = false
    for (let lookAhead = 1; lookAhead < 10 && !matchFound; lookAhead++) {
      // Check if old line matches a future new line
      if (i + lookAhead < oldLines.length) {
        const idx = newLines.indexOf(oldLines[i + lookAhead], j)
        if (idx !== -1 && idx - j < 10) {
          // Output removed and added lines
          lines.push(`@@ -${startI + 1},${i + lookAhead - startI} +${startJ + 1},${idx - startJ} @@`)
          for (let k = startI; k < i + lookAhead; k++) lines.push(`- ${oldLines[k]}`)
          for (let k = startJ; k < idx; k++) lines.push(`+ ${newLines[k]}`)
          i = i + lookAhead; j = idx
          matchFound = true
        }
      }
    }

    if (!matchFound) {
      // Fall back: output remaining as a single hunk
      lines.push(`@@ -${startI + 1},${oldLines.length - startI} +${startJ + 1},${newLines.length - startJ} @@`)
      for (let k = startI; k < oldLines.length; k++) lines.push(`- ${oldLines[k]}`)
      for (let k = startJ; k < newLines.length; k++) lines.push(`+ ${newLines[k]}`)
      i = oldLines.length; j = newLines.length
    }
  }

  return lines.join('\n')
}

// ─── Frontmatter Serializer ───

function quoteYaml(value: string): string {
  if (/[:\[\]{}#&*!|>'"%@`,?]/.test(value) || value.trim() !== value || value === '') {
    return `"${value.replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`
  }
  return value
}

function formatDate(ts: number): string {
  return new Date(ts).toISOString()
}

interface FrontmatterData {
  source: 'orbiter'
  'orbiter-project': string
  'orbiter-parent': string
  'orbiter-node-type': OrbiterNodeType
  'orbiter-run-id': string
  'orbiter-depth': number
  created: string
  model: string
  'cost-estimate'?: { min: number; max: number }
  'cost-actual': number | null
  'input-tokens': number
  'output-tokens': number
  'cache-read-tokens': number
  'cache-creation-tokens': number
  completed?: string | null
  status: string
  'files-touched'?: string[]
  'diff-source'?: 'git' | 'snapshot' | 'unavailable'
  'orbiter-owns'?: string[]
  'orbiter-siblings'?: string[]
  'children-count'?: number
  'total-cost'?: number
}

function serializeFrontmatter(data: FrontmatterData): string {
  const lines: string[] = ['---']

  // Required fields
  lines.push(`source: ${data.source}`)
  lines.push(`orbiter-project: ${quoteYaml(data['orbiter-project'])}`)
  lines.push(`orbiter-parent: ${quoteYaml(data['orbiter-parent'])}`)
  lines.push(`orbiter-node-type: ${data['orbiter-node-type']}`)
  lines.push(`orbiter-run-id: ${quoteYaml(data['orbiter-run-id'])}`)
  lines.push(`orbiter-depth: ${data['orbiter-depth']}`)
  lines.push(`created: ${data.created}`)
  lines.push(`model: ${quoteYaml(data.model)}`)

  // Cost
  if (data['cost-estimate']) {
    lines.push(`cost-estimate:`)
    lines.push(`  min: ${data['cost-estimate'].min}`)
    lines.push(`  max: ${data['cost-estimate'].max}`)
  }
  lines.push(`cost-actual: ${data['cost-actual'] ?? 'null'}`)
  lines.push(`input-tokens: ${data['input-tokens']}`)
  lines.push(`output-tokens: ${data['output-tokens']}`)
  lines.push(`cache-read-tokens: ${data['cache-read-tokens']}`)
  lines.push(`cache-creation-tokens: ${data['cache-creation-tokens']}`)

  // Completion
  lines.push(`completed: ${data.completed || 'null'}`)
  lines.push(`status: ${data.status}`)

  // Optional fields
  if (data['files-touched'] && data['files-touched'].length > 0) {
    lines.push(`files-touched:`)
    for (const f of data['files-touched']) {
      lines.push(`  - ${quoteYaml(f)}`)
    }
  }

  if (data['diff-source']) {
    lines.push(`diff-source: ${data['diff-source']}`)
  }

  if (data['orbiter-owns'] && data['orbiter-owns'].length > 0) {
    lines.push(`orbiter-owns:`)
    for (const f of data['orbiter-owns']) {
      lines.push(`  - ${quoteYaml(f)}`)
    }
  }

  if (data['orbiter-siblings'] && data['orbiter-siblings'].length > 0) {
    lines.push(`orbiter-siblings:`)
    for (const s of data['orbiter-siblings']) {
      lines.push(`  - ${quoteYaml(s)}`)
    }
  }

  if (data['children-count'] !== undefined) {
    lines.push(`children-count: ${data['children-count']}`)
  }

  if (data['total-cost'] !== undefined) {
    lines.push(`total-cost: ${data['total-cost']}`)
  }

  lines.push('---')
  return lines.join('\n')
}

// ─── Node Type Detection ───

function detectNodeType(card: CardState, orchestrator?: OrchestratorEntry | null): OrbiterNodeType {
  if (orchestrator) {
    if (orchestrator.subPlans.length > 0) return 'team-lead'
    return 'orchestrator'
  }
  if (card.planMode) return 'plan'
  if (card.label.toLowerCase().includes('review')) return 'review'
  return 'agent-run'
}

// ─── File Name Generation ───

function slugify(text: string, maxLen = 50): string {
  return text
    .replace(/[^a-zA-Z0-9-_\s]/g, '')
    .replace(/\s+/g, '-')
    .toLowerCase()
    .slice(0, maxLen)
    .replace(/-+$/, '')
}

function generateOrchestratorFolderName(orch: OrchestratorEntry): string {
  const date = new Date(orch.createdAt).toISOString().split('T')[0]
  const label = slugify(orch.label || 'orchestrator', 40)
  return `${date}-${label}`
}

/**
 * Stable folder name for an auditor run. Derived from auditor properties (not orchestrator)
 * so that conversations persisted BEFORE the orchestrator exists can land in the same folder
 * that the orchestrator will later be exported to.
 */
export function generateAuditorFolderName(auditor: AuditorEntry): string {
  const date = new Date(auditor.createdAt).toISOString().split('T')[0]
  const type = slugify(auditor.auditType, 24)
  return `${date}-${type}-${auditor.id.slice(-4)}`
}

function generateFindingFileName(finding: AuditFinding): string {
  const severity = finding.severity
  const category = slugify(finding.category || 'general', 24)
  const title = slugify(finding.title || 'finding', 50)
  return `${severity}-${category}-${title}.md`
}

/**
 * Write one markdown file per finding under `{auditFolder}/findings/`.
 * Intended for enterprise triage: each finding is an addressable, linkable unit
 * with severity/category metadata surfaced in frontmatter for Dataview queries.
 */
export async function exportFindingsForAuditor(
  auditor: AuditorEntry,
  auditFolder: string,        // {vault}/{project}/audits/{run}
  projectName: string,
  parentAuditorLink: string,   // e.g. "{run}/_auditor" — used for backlinks
): Promise<{ exported: number; errors: string[] }> {
  const errors: string[] = []
  let exported = 0
  if (!auditor.allFindings.length) return { exported, errors }

  const dir = `${auditFolder}/findings`
  const used = new Set<string>()

  for (const finding of auditor.allFindings) {
    let base = generateFindingFileName(finding).replace(/\.md$/, '')
    let name = base
    let n = 2
    while (used.has(name)) { name = `${base}-${n}`; n++ }
    used.add(name)

    const fmLines: string[] = ['---']
    fmLines.push(`source: orbiter`)
    fmLines.push(`orbiter-project: ${quoteYaml(`[[${projectName}]]`)}`)
    fmLines.push(`orbiter-parent: ${quoteYaml(`[[${parentAuditorLink}]]`)}`)
    fmLines.push(`orbiter-node-type: finding`)
    fmLines.push(`orbiter-finding-id: ${quoteYaml(finding.id)}`)
    fmLines.push(`severity: ${finding.severity}`)
    fmLines.push(`category: ${quoteYaml(finding.category)}`)
    fmLines.push(`audit-type: ${auditor.auditType}`)
    fmLines.push(`file: ${quoteYaml(finding.file)}`)
    if (finding.line != null) fmLines.push(`line: ${finding.line}`)
    if (finding.endLine != null) fmLines.push(`end-line: ${finding.endLine}`)
    fmLines.push(`partition: ${quoteYaml(finding.partitionId)}`)
    fmLines.push(`triage-status: ${finding.triageStatus}`)
    if (finding.remediationCostEstimate) {
      fmLines.push(`remediation-cost-min: ${finding.remediationCostEstimate.low}`)
      fmLines.push(`remediation-cost-max: ${finding.remediationCostEstimate.high}`)
    }
    fmLines.push(`created: ${formatDate(auditor.createdAt)}`)
    fmLines.push('---')
    const fm = fmLines.join('\n')

    const body: string[] = []
    body.push(`# ${finding.title}`)
    body.push('')
    body.push('## Description')
    body.push('')
    body.push(finding.description || '_(no description)_')
    body.push('')
    body.push('## Location')
    body.push('')
    const loc = finding.line != null ? `\`${finding.file}:${finding.line}\`` : `\`${finding.file}\``
    body.push(loc)
    body.push('')
    if (finding.recommendation) {
      body.push('## Recommendation')
      body.push('')
      body.push(finding.recommendation)
      body.push('')
    }

    const content = fm + '\n\n' + body.join('\n')
    const filePath = `${dir}/${name}.md`
    try {
      const res = await window.api.writeFile(filePath, content)
      if (res.success) exported++
      else errors.push(`${filePath}: ${res.error}`)
    } catch (err) {
      errors.push(`${filePath}: ${err instanceof Error ? err.message : String(err)}`)
    }
  }

  return { exported, errors }
}

/**
 * Generate a filename for an exported card.
 * Orchestrated cards get structured names based on role/phase.
 * Standalone cards get date + label.
 */
function generateFileName(card: CardState, projectName: string, orchCtx?: CardOrchContext): string {
  if (orchCtx) {
    const { role, phase, subAgentIndex } = orchCtx
    switch (role) {
      case 'orchestrator':
        return '_orchestrator.md'
      case 'brain':
        return '_brain.md'
      case 'dev': {
        const base = `p${phase!.index}-${slugify(phase!.title, 40)}-dev`
        if (phase!.retryCount > 0) return `${base}-retry${phase!.retryCount}.md`
        return `${base}.md`
      }
      case 'review':
        return `p${phase!.index}-${slugify(phase!.title, 40)}-review.md`
      case 'sub-agent':
        return `p${phase!.index}-${slugify(phase!.title, 40)}-dev-a${subAgentIndex}.md`
    }
  }

  // Standalone card — date + label, no cryptic ID suffix
  const date = new Date(card.startedAt).toISOString().split('T')[0]
  const safeName = slugify(card.label || projectName || 'untitled')
  return `${date}-${safeName}.md`
}

/** Build a lookup map: cardId → orchestrator context (role, phase, etc.) */
function buildCardOrchLookup(orchestrators: Record<string, OrchestratorEntry>): Map<string, CardOrchContext> {
  const map = new Map<string, CardOrchContext>()

  for (const orch of Object.values(orchestrators)) {
    // Planner card = orchestrator role
    if (orch.plannerCardId) {
      map.set(orch.plannerCardId, { orch, role: 'orchestrator' })
    }
    // Brain card
    if (orch.brainCardId) {
      map.set(orch.brainCardId, { orch, role: 'brain' })
    }
    // Phase cards
    for (const phase of orch.phases) {
      if (phase.devCardId) {
        map.set(phase.devCardId, { orch, phase, role: 'dev' })
      }
      if (phase.reviewerCardId) {
        map.set(phase.reviewerCardId, { orch, phase, role: 'review' })
      }
      // Sub-agents (fan-out)
      for (let i = 0; i < (phase.subAgents || []).length; i++) {
        const sa = phase.subAgents![i]
        if (sa.devCardId) {
          map.set(sa.devCardId, { orch, phase, role: 'sub-agent', subAgentIndex: i + 1 })
        }
      }
    }
  }

  return map
}

// ─── Body Builder ───

function buildBody(
  ctx: ExportContext,
  history: ExecutionHistoryEntry[],
  diffs: FileDiffResult[],
): string {
  const lines: string[] = []

  // Title
  lines.push(`# ${ctx.card.label || 'Agent Run'}`)
  lines.push('')

  // Task
  lines.push('## Task')
  lines.push('')
  const task = extractOriginalTask(ctx.card.messages)
  lines.push(task)
  lines.push('')

  // Execution History
  if (history.length > 0) {
    lines.push('## Execution History')
    lines.push('')
    for (const entry of history) {
      const time = new Date(entry.timestamp).toISOString().split('T')[1].split('.')[0]
      const icon = historyIcon(entry.type)
      lines.push(`- \`${time}\` ${icon} ${entry.summary}`)
      if (entry.detail) {
        // Truncate long details
        const detail = entry.detail.length > 300 ? entry.detail.slice(0, 297) + '...' : entry.detail
        lines.push(`  > ${detail.replace(/\n/g, '\n  > ')}`)
      }
    }
    lines.push('')
  }

  // File Diffs
  const nonEmptyDiffs = diffs.filter((d) => d.diff.trim().length > 0)
  if (nonEmptyDiffs.length > 0) {
    lines.push('## File Changes')
    lines.push('')
    for (const d of nonEmptyDiffs) {
      const shortPath = d.filePath.split('/').slice(-3).join('/')
      lines.push(`### ${shortPath}`)
      lines.push('')
      lines.push('```diff')
      // Cap diff length to prevent enormous files
      if (d.diff.length > 5000) {
        lines.push(d.diff.slice(0, 5000))
        lines.push('... (truncated)')
      } else {
        lines.push(d.diff)
      }
      lines.push('```')
      lines.push('')
    }
  } else {
    const filesTouched = ctx.card.filesTouched ?? extractFilesTouched(ctx.card.messages)
    if (filesTouched.length > 0) {
      lines.push('## Files Touched')
      lines.push('')
      for (const f of filesTouched) {
        lines.push(`- \`${f}\``)
      }
      lines.push('')
    }
  }

  // Result Summary
  lines.push('## Result')
  lines.push('')
  const lastAssistant = getLastAssistantText(ctx.card.messages)
  if (lastAssistant) {
    // Cap the summary length
    if (lastAssistant.length > 2000) {
      lines.push(lastAssistant.slice(0, 2000))
      lines.push('\n...(truncated)')
    } else {
      lines.push(lastAssistant)
    }
  } else {
    lines.push(`Status: ${ctx.card.status}`)
  }
  lines.push('')

  // Recovery section (for error/failed cards)
  if (ctx.card.status === 'error') {
    lines.push('## Recovery')
    lines.push('')
    const errors = extractErrors(ctx.card.messages)
    if (errors.length > 0) {
      for (const err of errors) {
        lines.push('```')
        lines.push(err.length > 1000 ? err.slice(0, 1000) + '\n...(truncated)' : err)
        lines.push('```')
        lines.push('')
      }
    }
  }

  // Cost Summary
  lines.push('## Cost')
  lines.push('')
  lines.push(`| Metric | Value |`)
  lines.push(`|--------|-------|`)
  lines.push(`| Cost | $${ctx.card.costUsd.toFixed(4)} |`)
  lines.push(`| Input Tokens | ${ctx.card.tokenUsage.input.toLocaleString()} |`)
  lines.push(`| Output Tokens | ${ctx.card.tokenUsage.output.toLocaleString()} |`)
  lines.push(`| Cache Read | ${ctx.card.tokenUsage.cacheRead.toLocaleString()} |`)
  lines.push(`| Cache Write | ${ctx.card.tokenUsage.cacheWrite.toLocaleString()} |`)
  lines.push('')

  return lines.join('\n')
}

function historyIcon(type: ExecutionHistoryEntry['type']): string {
  switch (type) {
    case 'file-edit': return '[edit]'
    case 'file-create': return '[new]'
    case 'file-read': return '[read]'
    case 'bash-command': return '[bash]'
    case 'test-run': return '[test]'
    case 'error': return '[ERROR]'
    case 'sub-agent': return '[agent]'
    case 'tool-use': return '[tool]'
    case 'completion': return '[done]'
    default: return '[-]'
  }
}

function getLastAssistantText(messages: ConversationMessage[]): string | null {
  for (let i = messages.length - 1; i >= 0; i--) {
    if (messages[i].role === 'assistant') {
      const texts: string[] = []
      for (const block of messages[i].content) {
        if (block.type === 'text') texts.push(block.text)
      }
      if (texts.length > 0) return texts.join('\n')
    }
  }
  return null
}

function extractErrors(messages: ConversationMessage[]): string[] {
  const errors: string[] = []
  for (const msg of messages) {
    for (const block of msg.content) {
      if (block.type === 'tool_result' && block.isError && typeof block.content === 'string') {
        errors.push(block.content)
      }
    }
  }
  return errors.slice(-3) // Keep last 3 errors max
}

// ─── Orchestrator Body Builder ───

function renderMessageTrace(messages: ConversationMessage[]): string[] {
  const lines: string[] = []
  if (!messages.length) return lines

  lines.push('## Conversation Trace')
  lines.push('')
  lines.push('_Message-by-message transcript for audit purposes._')
  lines.push('')

  for (const msg of messages) {
    const time = new Date(msg.timestamp).toISOString().split('T')[1].split('.')[0]
    lines.push(`### \`${time}\` ${msg.role}`)
    lines.push('')

    for (const block of msg.content) {
      if (block.type === 'text') {
        const text = block.text.length > 4000 ? block.text.slice(0, 4000) + '\n...(truncated)' : block.text
        lines.push(text)
        lines.push('')
      } else if (block.type === 'tool_use') {
        const input = block.input as Record<string, unknown>
        // Concise input preview — key args only
        const preview = Object.entries(input)
          .slice(0, 4)
          .map(([k, v]) => {
            const s = typeof v === 'string' ? v : JSON.stringify(v)
            const clipped = s.length > 120 ? s.slice(0, 120) + '…' : s
            return `${k}: ${clipped}`
          })
          .join(', ')
        lines.push(`**Tool:** \`${block.name}\` — ${preview}`)
        lines.push('')
      } else if (block.type === 'tool_result') {
        const content = typeof block.content === 'string' ? block.content : String(block.content ?? '')
        const short = content.length > 1500 ? content.slice(0, 1500) + '\n...(truncated)' : content
        lines.push(block.isError ? '**Tool Result (error):**' : '**Tool Result:**')
        lines.push('```')
        lines.push(short)
        lines.push('```')
        lines.push('')
      }
    }
  }

  return lines
}

function buildOrchestratorBody(
  ctx: ExportContext,
  orchestrator: OrchestratorEntry,
): string {
  const lines: string[] = []

  lines.push(`# ${orchestrator.label || 'Orchestrator Run'}`)
  lines.push('')

  // Initial prompt — what kicked the run off
  const initialPrompt = extractOriginalTask(ctx.card.messages)
  if (initialPrompt && initialPrompt !== '(no task provided)') {
    lines.push('## Initial Prompt')
    lines.push('')
    lines.push(initialPrompt)
    lines.push('')
  }

  // Plan
  if (orchestrator.rawPlan) {
    lines.push('## Plan')
    lines.push('')
    if (orchestrator.rawPlan.length > 3000) {
      lines.push(orchestrator.rawPlan.slice(0, 3000))
      lines.push('\n...(truncated)')
    } else {
      lines.push(orchestrator.rawPlan)
    }
    lines.push('')
  }

  // Phase Summary
  if (orchestrator.phases.length > 0) {
    lines.push('## Phases')
    lines.push('')
    lines.push('| # | Title | Status | Dev Cost | Review Cost |')
    lines.push('|---|-------|--------|----------|-------------|')
    for (const phase of orchestrator.phases) {
      lines.push(`| ${phase.index} | ${phase.title} | ${phase.status} | $${phase.devCostUsd.toFixed(4)} | $${phase.reviewCostUsd.toFixed(4)} |`)
    }
    lines.push('')
  }

  // Activity Log (condensed)
  if (orchestrator.activityLog.length > 0) {
    lines.push('## Activity Log')
    lines.push('')
    const condensed = orchestrator.activityLog.slice(-50) // Last 50 entries
    for (const entry of condensed) {
      const time = new Date(entry.timestamp).toISOString().split('T')[1].split('.')[0]
      lines.push(`- \`${time}\` [${entry.type}] ${entry.message}`)
    }
    lines.push('')
  }

  // Strategy reasoning
  if (orchestrator.strategy?.brainReasoning) {
    lines.push('## Brain Reasoning')
    lines.push('')
    lines.push(orchestrator.strategy.brainReasoning)
    lines.push('')
  }

  // Message-by-message trace of the planner conversation — enables full audit
  const trace = renderMessageTrace(ctx.card.messages)
  if (trace.length > 0) {
    lines.push(...trace)
  }

  // Consolidated run summary — last assistant output + phase outcomes
  lines.push('## Run Summary')
  lines.push('')
  const finalAssistant = getLastAssistantText(ctx.card.messages)
  if (finalAssistant) {
    const capped = finalAssistant.length > 4000
      ? finalAssistant.slice(0, 4000) + '\n...(truncated)'
      : finalAssistant
    lines.push(capped)
    lines.push('')
  }

  if (orchestrator.phases.length > 0) {
    const done = orchestrator.phases.filter((p) => p.status === 'done').length
    const errored = orchestrator.phases.filter((p) => p.status === 'error').length
    const skipped = orchestrator.phases.filter((p) => p.status === 'skipped').length
    lines.push(`**Outcome:** ${done} done, ${errored} errored, ${skipped} skipped (of ${orchestrator.phases.length} phases).`)
    lines.push('')
  }

  // Cost rollup
  const totalDevCost = orchestrator.phases.reduce((sum, p) => sum + p.devCostUsd, 0)
  const totalReviewCost = orchestrator.phases.reduce((sum, p) => sum + p.reviewCostUsd, 0)
  const totalCost = totalDevCost + totalReviewCost + orchestrator.brainCostUsd

  lines.push('## Cost Summary')
  lines.push('')
  lines.push(`| Category | Cost |`)
  lines.push(`|----------|------|`)
  lines.push(`| Brain | $${orchestrator.brainCostUsd.toFixed(4)} |`)
  lines.push(`| Dev | $${totalDevCost.toFixed(4)} |`)
  lines.push(`| Review | $${totalReviewCost.toFixed(4)} |`)
  lines.push(`| **Total** | **$${totalCost.toFixed(4)}** |`)
  lines.push('')

  return lines.join('\n')
}

// ─── Main Export Function ───

export async function exportCardToVault(ctx: ExportContext): Promise<{ success: boolean; filePath?: string; error?: string }> {
  try {
    // Parent directory is created recursively by writeFile (fs:write-file handler) — no pre-check needed

    const filesTouched = ctx.card.filesTouched ?? extractFilesTouched(ctx.card.messages)
    const history = deriveExecutionHistory(ctx.card.messages)
    const nodeType = detectNodeType(ctx.card, ctx.orchestrator)

    // Determine diff source and get diffs
    let diffs: FileDiffResult[] = []
    let diffSource: 'git' | 'snapshot' | 'unavailable' = 'unavailable'

    if (filesTouched.length > 0) {
      // Try git first
      const gitCheck = await window.api.stat(`${ctx.projectPath}/.git`)
      if (gitCheck.exists) {
        diffs = await getGitDiffs(filesTouched)
        diffSource = 'git'
      } else if (ctx.orchestrator) {
        // Try snapshot diffs
        diffs = await getSnapshotDiffs(
          ctx.projectPath,
          ctx.orchestrator.workflowId,
          ctx.orchestrator.phases,
          filesTouched,
        )
        diffSource = 'snapshot'
      } else {
        diffSource = 'unavailable'
      }
    }

    // Build frontmatter — use structured filenames for wiki-links when available
    const projectLink = `[[${ctx.projectName}]]`
    const parentLink = ctx.parentFileName
      ? `[[${ctx.parentFileName}]]`
      : ctx.parentCardId ? `[[${ctx.parentCardId}]]` : projectLink

    // Cost estimate from orchestrator strategy if available
    let costEstimate: { min: number; max: number } | undefined
    if (ctx.orchestrator?.strategy?.costEstimate?.totalCostRange) {
      const range = ctx.orchestrator.strategy.costEstimate.totalCostRange
      costEstimate = { min: range.low, max: range.high }
    }

    // Children count for orchestrators
    let childrenCount: number | undefined
    let totalCost: number | undefined
    if (ctx.orchestrator) {
      childrenCount = ctx.orchestrator.phases.length
      const totalDevCost = ctx.orchestrator.phases.reduce((s, p) => s + p.devCostUsd, 0)
      const totalReviewCost = ctx.orchestrator.phases.reduce((s, p) => s + p.reviewCostUsd, 0)
      totalCost = totalDevCost + totalReviewCost + ctx.orchestrator.brainCostUsd
    }

    const frontmatter = serializeFrontmatter({
      source: 'orbiter',
      'orbiter-project': projectLink,
      'orbiter-parent': parentLink,
      'orbiter-node-type': nodeType,
      'orbiter-run-id': ctx.card.id,
      'orbiter-depth': ctx.depth ?? 0,
      created: formatDate(ctx.card.startedAt),
      model: ctx.card.model,
      'cost-estimate': costEstimate,
      'cost-actual': ctx.card.costUsd > 0 ? ctx.card.costUsd : null,
      'input-tokens': ctx.card.tokenUsage.input,
      'output-tokens': ctx.card.tokenUsage.output,
      'cache-read-tokens': ctx.card.tokenUsage.cacheRead,
      'cache-creation-tokens': ctx.card.tokenUsage.cacheWrite,
      completed: ctx.card.completedAt ? formatDate(ctx.card.completedAt) : null,
      status: ctx.card.status,
      'files-touched': filesTouched.length > 0 ? filesTouched : undefined,
      'diff-source': filesTouched.length > 0 ? diffSource : undefined,
      'orbiter-owns': ctx.ownedFiles,
      'orbiter-siblings': ctx.siblingFileNames
        ? ctx.siblingFileNames.map((name) => `[[${name}]]`)
        : ctx.siblingCardIds?.map((id) => `[[${id}]]`),
      'children-count': childrenCount,
      'total-cost': totalCost,
    })

    // Build body
    const body = ctx.orchestrator
      ? buildOrchestratorBody(ctx, ctx.orchestrator)
      : buildBody(ctx, history, diffs)

    const content = frontmatter + '\n\n' + body

    // Write file
    const fileName = ctx.overrideFileName || generateFileName(ctx.card, ctx.projectName, ctx.orchCtx)
    const filePath = `${ctx.exportPath}/${fileName}`

    const writeResult = await window.api.writeFile(filePath, content)
    if (!writeResult.success) {
      return { success: false, error: `Failed to write export file: ${writeResult.error}` }
    }

    return { success: true, filePath }
  } catch (err) {
    return { success: false, error: `Export failed: ${err instanceof Error ? err.message : String(err)}` }
  }
}

// ─── Conversation Serialization (for vault-gated prune persistence) ───

export interface ConversationMeta {
  role: string                   // e.g., 'scan', 'brain-analysis', 'phase-dev', 'phase-review', 'sub-agent'
  label: string                  // human-readable scope (partition id, phase title, etc.)
  model: string
  costUsd: number
  tokenUsage: { input: number; output: number; cacheRead: number; cacheWrite: number }
  startedAt: number
  completedAt?: number | null
  status?: string                // 'completed' | 'error' | etc.
  scope?: Record<string, string | number | string[]>  // caller-specific context (directories, auditType, phaseIndex, phaseTitle...)
}

/**
 * Serialize a card's conversation into readable markdown for vault persistence.
 * Intended to be called right before pruning — captures execution history, files touched,
 * original task, and final assistant output so the ephemeral message buffer can be released.
 */
export function serializeConversation(messages: ConversationMessage[], meta: ConversationMeta): string {
  const lines: string[] = []

  // Frontmatter
  lines.push('---')
  lines.push(`source: orbiter`)
  lines.push(`role: ${quoteYaml(meta.role)}`)
  lines.push(`label: ${quoteYaml(meta.label)}`)
  lines.push(`model: ${quoteYaml(meta.model)}`)
  lines.push(`cost-actual: ${meta.costUsd}`)
  lines.push(`input-tokens: ${meta.tokenUsage.input}`)
  lines.push(`output-tokens: ${meta.tokenUsage.output}`)
  lines.push(`cache-read-tokens: ${meta.tokenUsage.cacheRead}`)
  lines.push(`cache-creation-tokens: ${meta.tokenUsage.cacheWrite}`)
  lines.push(`started: ${formatDate(meta.startedAt)}`)
  if (meta.completedAt) lines.push(`completed: ${formatDate(meta.completedAt)}`)
  if (meta.status) lines.push(`status: ${meta.status}`)
  if (meta.scope) {
    for (const [k, v] of Object.entries(meta.scope)) {
      if (Array.isArray(v)) {
        lines.push(`${k}:`)
        for (const item of v) lines.push(`  - ${quoteYaml(String(item))}`)
      } else {
        lines.push(`${k}: ${quoteYaml(String(v))}`)
      }
    }
  }
  lines.push('---')
  lines.push('')

  // Title
  lines.push(`# ${meta.label || meta.role}`)
  lines.push('')

  // Original task
  lines.push('## Task')
  lines.push('')
  lines.push(extractOriginalTask(messages))
  lines.push('')

  // Execution history
  const history = deriveExecutionHistory(messages)
  if (history.length > 0) {
    lines.push('## Execution History')
    lines.push('')
    for (const entry of history) {
      const time = new Date(entry.timestamp).toISOString().split('T')[1].split('.')[0]
      const icon = historyIcon(entry.type)
      lines.push(`- \`${time}\` ${icon} ${entry.summary}`)
      if (entry.detail) {
        const detail = entry.detail.length > 300 ? entry.detail.slice(0, 297) + '...' : entry.detail
        lines.push(`  > ${detail.replace(/\n/g, '\n  > ')}`)
      }
    }
    lines.push('')
  }

  // Files touched
  const filesTouched = extractFilesTouched(messages)
  if (filesTouched.length > 0) {
    lines.push('## Files Touched')
    lines.push('')
    for (const f of filesTouched) lines.push(`- \`${f}\``)
    lines.push('')
  }

  // Final assistant output
  const lastAssistant = getLastAssistantText(messages)
  if (lastAssistant) {
    lines.push('## Result')
    lines.push('')
    if (lastAssistant.length > 4000) {
      lines.push(lastAssistant.slice(0, 4000))
      lines.push('\n...(truncated)')
    } else {
      lines.push(lastAssistant)
    }
    lines.push('')
  }

  // Errors (if any)
  const errors = extractErrors(messages)
  if (errors.length > 0) {
    lines.push('## Errors')
    lines.push('')
    for (const err of errors) {
      lines.push('```')
      lines.push(err.length > 1000 ? err.slice(0, 1000) + '\n...(truncated)' : err)
      lines.push('```')
      lines.push('')
    }
  }

  // Cost summary
  lines.push('## Cost')
  lines.push('')
  lines.push(`| Metric | Value |`)
  lines.push(`|--------|-------|`)
  lines.push(`| Cost | $${meta.costUsd.toFixed(4)} |`)
  lines.push(`| Input Tokens | ${meta.tokenUsage.input.toLocaleString()} |`)
  lines.push(`| Output Tokens | ${meta.tokenUsage.output.toLocaleString()} |`)
  lines.push(`| Cache Read | ${meta.tokenUsage.cacheRead.toLocaleString()} |`)
  lines.push(`| Cache Write | ${meta.tokenUsage.cacheWrite.toLocaleString()} |`)
  lines.push('')

  return lines.join('\n')
}

/** Slugify a path/phrase for use in conversation filenames. Exported for auditor/orchestrator slice callers. */
export function slugifyForConversation(text: string, maxLen = 60): string {
  return slugify(text, maxLen)
}

// ─── Batch Export (for cleanup) ───

export async function exportCardsForProject(
  projectId: string,
  projectName: string,
  projectPath: string,
  exportPath: string,
  cards: Record<string, CardState>,
  cardIds: Set<string>,
  orchestrators: Record<string, OrchestratorEntry>,
  orchIds: Set<string>,
  connections: { source: string; target: string }[],
  auditors: Record<string, AuditorEntry> = {},
): Promise<{ exported: number; errors: string[] }> {
  const errors: string[] = []
  let exported = 0

  // Project base: {vault}/{project-slug}
  const projectBase = getProjectBasePath(exportPath, projectName, projectId)

  // Build lookup: cardId → orchestrator context (role, phase, etc.)
  const orchLookup = buildCardOrchLookup(orchestrators)

  // Which orchestrator IDs are audit-linked? Used to route to plans/ vs audits/
  const auditOrchIds = new Set<string>()
  const auditorByOrchId = new Map<string, AuditorEntry>()
  for (const a of Object.values(auditors)) {
    if (a.orchestratorId) {
      auditOrchIds.add(a.orchestratorId)
      auditorByOrchId.set(a.orchestratorId, a)
    }
  }

  // Build orchestrator folder paths (relative to projectBase). Structure:
  //   {projectBase}/plans/{date-slug}       for orchestrator runs
  //   {projectBase}/audits/{auditor-slug}   for audit-linked orchestrators (shared with conversation persistence)
  const orchFolders = new Map<string, string>()   // orchId → "plans/{date-slug}" or "audits/{auditor-slug}"
  const usedFolders = new Set<string>()
  for (const orchId of orchIds) {
    const orch = orchestrators[orchId]
    if (!orch) continue
    const bucket = classifyOrchestrator(orchId, auditOrchIds)
    const linkedAuditor = auditorByOrchId.get(orchId)
    let leaf = linkedAuditor
      ? generateAuditorFolderName(linkedAuditor)
      : generateOrchestratorFolderName(orch)
    let rel = `${bucket}/${leaf}`
    if (usedFolders.has(rel)) {
      leaf = `${leaf}-${orchId.slice(-4)}`
      rel = `${bucket}/${leaf}`
    }
    usedFolders.add(rel)
    orchFolders.set(orchId, rel)
  }

  // Track exported filenames for parent/sibling wiki-links: cardId → "folder/basename" (no .md)
  const exportedNames = new Map<string, string>()

  // Pre-compute all filenames so we can resolve sibling links and handle collisions
  const usedFileNames = new Set<string>()
  const cardFileNames = new Map<string, string>()  // cardId → actual filename (with .md)
  for (const cardId of cardIds) {
    const card = cards[cardId]
    if (!card) continue
    const ctx = orchLookup.get(cardId)
    let fileName = generateFileName(card, projectName, ctx)

    // Deduplicate standalone card filenames (e.g., two "CLI Planner" cards same day)
    if (!ctx) {
      const origBase = fileName.replace(/\.md$/, '')
      let baseName = origBase
      let n = 2
      while (usedFileNames.has(baseName)) {
        baseName = `${origBase}-${n}`
        n++
      }
      usedFileNames.add(baseName)
      fileName = baseName + '.md'
      exportedNames.set(cardId, baseName)
    } else {
      const folder = orchFolders.get(ctx.orch.id) || ''
      const baseName = fileName.replace(/\.md$/, '')
      exportedNames.set(cardId, folder ? `${folder}/${baseName}` : baseName)
    }
    cardFileNames.set(cardId, fileName)
  }
  // Also register planner cards under their orchestrator role
  for (const orchId of orchIds) {
    const orch = orchestrators[orchId]
    if (orch?.plannerCardId && !exportedNames.has(orch.plannerCardId)) {
      const folder = orchFolders.get(orchId) || ''
      exportedNames.set(orch.plannerCardId, folder ? `${folder}/_orchestrator` : '_orchestrator')
    }
  }

  // Export orchestrator cards first (they're the parents)
  for (const orchId of orchIds) {
    const orch = orchestrators[orchId]
    if (!orch) continue

    const plannerCard = orch.plannerCardId ? cards[orch.plannerCardId] : null
    if (!plannerCard) continue

    const orchFolder = orchFolders.get(orchId)!
    const orchExportPath = `${projectBase}/${orchFolder}`

    const result = await exportCardToVault({
      card: plannerCard,
      projectId,
      projectName,
      projectPath,
      exportPath: orchExportPath,
      orchestrator: orch,
      parentCardId: null,
      parentFileName: projectName,
      depth: 0,
      orchCtx: { orch, role: 'orchestrator' },
    })

    if (result.success) {
      exported++
    } else if (result.error) {
      errors.push(result.error)
    }
  }

  // Export individual agent cards
  for (const cardId of cardIds) {
    const card = cards[cardId]
    if (!card) continue

    // Skip planner cards (already exported with orchestrator)
    let isPlanner = false
    for (const orchId of orchIds) {
      if (orchestrators[orchId]?.plannerCardId === cardId) {
        isPlanner = true
        break
      }
    }
    if (isPlanner) continue

    // Look up orchestrator context
    const orchCtx = orchLookup.get(cardId)

    // Determine export path:
    //   orchestrated → {projectBase}/{plans|audits}/{runFolder}
    //   standalone   → {projectBase}/agents
    let cardExportPath: string
    if (orchCtx) {
      const orchFolder = orchFolders.get(orchCtx.orch.id)
      cardExportPath = orchFolder ? `${projectBase}/${orchFolder}` : `${projectBase}/agents`
    } else {
      cardExportPath = `${projectBase}/agents`
    }

    // Determine parent link
    const parentConn = connections.find((c) => c.target === cardId)
    const parentId = parentConn?.source || null
    const parentFileName = parentId ? exportedNames.get(parentId) : undefined

    // Find siblings (other cards from same parent)
    const siblings = parentId
      ? connections
          .filter((c) => c.source === parentId && c.target !== cardId && cardIds.has(c.target))
          .map((c) => c.target)
      : []
    const siblingFileNames = siblings.map((id) => exportedNames.get(id)).filter(Boolean) as string[]

    // Find owned files and depth from orchestrator context
    let ownedFiles: string[] | undefined
    let depth = 1
    if (orchCtx?.phase) {
      ownedFiles = orchCtx.role === 'sub-agent' && orchCtx.subAgentIndex
        ? orchCtx.phase.subAgents?.[orchCtx.subAgentIndex - 1]?.files
        : orchCtx.phase.files
      depth = orchCtx.role === 'sub-agent' ? 2 : 1
    }

    const result = await exportCardToVault({
      card,
      projectId,
      projectName,
      projectPath,
      exportPath: cardExportPath,
      parentCardId: parentId,
      parentFileName: parentFileName || undefined,
      siblingCardIds: siblings.length > 0 ? siblings : undefined,
      siblingFileNames: siblingFileNames.length > 0 ? siblingFileNames : undefined,
      ownedFiles,
      depth,
      orchCtx: orchCtx || undefined,
      overrideFileName: cardFileNames.get(cardId),
    })

    if (result.success) {
      exported++
    } else if (result.error) {
      errors.push(result.error)
    }
  }

  // Emit per-finding files for any audit-linked orchestrator in this batch
  for (const orchId of orchIds) {
    const auditor = auditorByOrchId.get(orchId)
    if (!auditor) continue
    const orchFolder = orchFolders.get(orchId)
    if (!orchFolder) continue
    const auditFolder = `${projectBase}/${orchFolder}`
    const parentLink = `${orchFolder}/_orchestrator`
    const res = await exportFindingsForAuditor(auditor, auditFolder, projectName, parentLink)
    exported += res.exported
    errors.push(...res.errors)
  }

  // Generate schema doc (per-project) if this is the first export
  await ensureSchemaDoc(projectBase)

  return { exported, errors }
}

// ─── Schema Document Generation ───

const SCHEMA_DOC_CONTENT = `---
source: orbiter
orbiter-node-type: schema
---

# Orbiter Export Schema

Reference for all frontmatter fields used in Orbiter-generated markdown files.

## Required Fields (all agent types)

| Field | Type | Description |
|-------|------|-------------|
| \`source\` | string | Always \`"orbiter"\` — identifies Orbiter-generated files |
| \`orbiter-project\` | wikilink | Link to the project this run belongs to |
| \`orbiter-parent\` | wikilink | Link to parent (orchestrator, project, or team-lead) |
| \`orbiter-node-type\` | enum | \`agent-run\` \\| \`orchestrator\` \\| \`phase\` \\| \`team-lead\` \\| \`review\` \\| \`plan\` |
| \`orbiter-run-id\` | string | Unique ID for this agent run |
| \`orbiter-depth\` | number | Depth in agent hierarchy (0 = top-level) |
| \`created\` | datetime | When the agent started |
| \`model\` | string | Claude model used (e.g., \`claude-sonnet-4-6\`) |

## Cost Fields (filled on completion)

| Field | Type | Description |
|-------|------|-------------|
| \`cost-estimate\` | object | Pre-run estimate: \`{ min, max }\` in USD |
| \`cost-actual\` | number \\| null | Actual cost in USD |
| \`input-tokens\` | number | Total input tokens consumed |
| \`output-tokens\` | number | Total output tokens produced |
| \`cache-read-tokens\` | number | Tokens read from cache |
| \`cache-creation-tokens\` | number | Tokens written to cache |

## Completion Fields

| Field | Type | Description |
|-------|------|-------------|
| \`completed\` | datetime \\| null | When the agent finished |
| \`status\` | enum | \`completed\` \\| \`error\` \\| \`stopped\` |

## Optional Fields

| Field | Type | When Present | Description |
|-------|------|-------------|-------------|
| \`files-touched\` | string[] | Agents that edit files | List of file paths modified |
| \`diff-source\` | enum | When files-touched exists | \`git\` \\| \`snapshot\` \\| \`unavailable\` |
| \`orbiter-owns\` | string[] | Parallel agents with file ownership | Files this agent is responsible for |
| \`orbiter-siblings\` | wikilink[] | Parallel agents | Links to sibling agents in same fan-out |
| \`children-count\` | number | Orchestrators/team-leads | Number of phases or sub-agents |
| \`total-cost\` | number | Orchestrators/team-leads | Aggregate cost including all children |

## Example Dataview Queries

### All runs for a project
\`\`\`dataview
TABLE status, model, cost-actual, completed
FROM ""
WHERE source = "orbiter" AND orbiter-project = [[MyProject]]
SORT created DESC
\`\`\`

### Total spend by model
\`\`\`dataview
TABLE sum(cost-actual) as "Total Cost", count(rows) as "Runs"
FROM ""
WHERE source = "orbiter"
GROUP BY model
\`\`\`

### Failed runs with errors
\`\`\`dataview
TABLE orbiter-project, model, cost-actual
FROM ""
WHERE source = "orbiter" AND status = "error"
SORT created DESC
\`\`\`
`

async function ensureSchemaDoc(projectBasePath: string): Promise<void> {
  const schemaPath = `${projectBasePath}/orbiter-schema.md`
  const stat = await window.api.stat(schemaPath)
  if (!stat.exists) {
    await window.api.writeFile(schemaPath, SCHEMA_DOC_CONTENT)
  }
}

// ─── Manage Exports ───

export async function listExportedFiles(exportPath: string): Promise<{ name: string; path: string; created: string; status: string; model: string; cost: number }[]> {
  // Scan recursively (depth 6) to cover {project}/{workspace}/{run}/findings/{file}
  const tree = await window.api.listDirectory(exportPath, 6, false)

  // Flatten the tree into a list of file entries
  function flatten(entries: typeof tree): typeof tree {
    const result: typeof tree = []
    for (const entry of entries) {
      if (entry.isDirectory) {
        if (entry.children) result.push(...flatten(entry.children))
      } else {
        result.push(entry)
      }
    }
    return result
  }
  const entries = flatten(tree)

  const results: { name: string; path: string; created: string; status: string; model: string; cost: number }[] = []

  for (const entry of entries) {
    if (!entry.name.endsWith('.md')) continue
    if (entry.name === 'orbiter-schema.md') continue

    try {
      const file = await window.api.readFile(entry.path)
      if (!file.success || !file.content) continue

      // Check for source: orbiter in frontmatter
      if (!file.content.startsWith('---')) continue
      const endIdx = file.content.indexOf('---', 3)
      if (endIdx === -1) continue
      const frontmatter = file.content.slice(3, endIdx)
      if (!frontmatter.includes('source: orbiter')) continue

      // Parse basic fields
      const created = frontmatter.match(/created:\s*(.+)/)?.[1]?.trim() || ''
      const status = frontmatter.match(/status:\s*(.+)/)?.[1]?.trim() || ''
      const model = frontmatter.match(/model:\s*"?([^"\n]+)"?/)?.[1]?.trim() || ''
      const costMatch = frontmatter.match(/cost-actual:\s*(\d+\.?\d*)/)
      const cost = costMatch ? parseFloat(costMatch[1]) : 0

      // Show relative path from export root for files in subfolders
      const relativeName = entry.path.startsWith(exportPath)
        ? entry.path.slice(exportPath.length + 1)
        : entry.name

      results.push({ name: relativeName, path: entry.path, created, status, model, cost })
    } catch { /* skip unreadable files */ }
  }

  return results.sort((a, b) => b.created.localeCompare(a.created))
}

export async function deleteExportedFiles(filePaths: string[]): Promise<{ deleted: number; errors: string[] }> {
  let deleted = 0
  const errors: string[] = []

  for (const filePath of filePaths) {
    // Safety check: verify it's an Orbiter file before deleting
    try {
      const file = await window.api.readFile(filePath)
      if (!file.success || !file.content?.includes('source: orbiter')) {
        errors.push(`${filePath}: not an Orbiter export file, skipping`)
        continue
      }
      const result = await window.api.deleteEntry(filePath, false)
      if (result.success) {
        deleted++
      } else {
        errors.push(`${filePath}: ${result.error}`)
      }
    } catch (err) {
      errors.push(`${filePath}: ${err instanceof Error ? err.message : String(err)}`)
    }
  }

  // Clean up empty folders up the chain: file → findings/conversations → run → workspace
  // Stops at the first non-empty ancestor. Capped at 4 levels so we never touch the project root.
  const parentDirs = new Set(filePaths.map((p) => p.substring(0, p.lastIndexOf('/'))))
  for (const startDir of parentDirs) {
    let dir = startDir
    for (let i = 0; i < 4; i++) {
      try {
        const entries = await window.api.listDirectory(dir, 1, false)
        if (entries.length > 0) break
        await window.api.deleteEntry(dir, false)
      } catch { break }
      const parent = dir.substring(0, dir.lastIndexOf('/'))
      if (!parent || parent === dir) break
      dir = parent
    }
  }

  return { deleted, errors }
}
