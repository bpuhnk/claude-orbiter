// ─── Auditor Engine — Pure Functions ───

import type { ConversationMessage } from '../../../shared/types'
import type {
  AuditFinding,
  AuditPartition,
  AuditConfig,
  AuditType,
  FindingSeverity,
  FindingsDiff,
} from '../../../shared/auditor-types'
import { AUDIT_TYPE_META } from '../../../shared/auditor-types'

// ─── Partitioning ───

interface FileEntry {
  path: string
  lineCount: number
}

/**
 * Partition a flat list of files into roughly equal groups by directory.
 * Target 4-8 partitions; split large directories if they exceed thresholds.
 */
export function partitionCodebase(
  files: FileEntry[],
  config: AuditConfig,
): Omit<AuditPartition, 'agentCardId' | 'status' | 'findings' | 'costUsd'>[] {
  // Group files by top-level src directory
  const buckets = new Map<string, FileEntry[]>()
  for (const f of files) {
    const parts = f.path.split('/')
    // Use first two segments as key (e.g. 'src/renderer', 'src/main')
    const key = parts.length >= 2 ? parts.slice(0, 2).join('/') : parts[0]
    const bucket = buckets.get(key) || []
    bucket.push(f)
    buckets.set(key, bucket)
  }

  // Split large buckets
  const MAX_FILES_PER_PARTITION = 500
  const MAX_LINES_PER_PARTITION = 50_000
  const rawPartitions: { directories: string[]; files: FileEntry[] }[] = []

  for (const [dir, dirFiles] of buckets) {
    const totalLines = dirFiles.reduce((s, f) => s + f.lineCount, 0)
    if (dirFiles.length <= MAX_FILES_PER_PARTITION && totalLines <= MAX_LINES_PER_PARTITION) {
      rawPartitions.push({ directories: [dir], files: dirFiles })
    } else {
      // Split by subdirectory
      const subBuckets = new Map<string, FileEntry[]>()
      for (const f of dirFiles) {
        const parts = f.path.split('/')
        const subKey = parts.length >= 3 ? parts.slice(0, 3).join('/') : dir
        const bucket = subBuckets.get(subKey) || []
        bucket.push(f)
        subBuckets.set(subKey, bucket)
      }
      for (const [subDir, subFiles] of subBuckets) {
        rawPartitions.push({ directories: [subDir], files: subFiles })
      }
    }
  }

  // Merge very small partitions (< 20 files) with neighbors
  const MIN_FILES_PER_PARTITION = 20
  const merged: typeof rawPartitions = []
  let accumulator: typeof rawPartitions[0] | null = null

  for (const p of rawPartitions) {
    if (p.files.length < MIN_FILES_PER_PARTITION) {
      if (accumulator) {
        accumulator.directories.push(...p.directories)
        accumulator.files.push(...p.files)
      } else {
        accumulator = { directories: [...p.directories], files: [...p.files] }
      }
      if (accumulator.files.length >= MIN_FILES_PER_PARTITION) {
        merged.push(accumulator)
        accumulator = null
      }
    } else {
      if (accumulator) {
        merged.push(accumulator)
        accumulator = null
      }
      merged.push(p)
    }
  }
  if (accumulator) {
    if (merged.length > 0) {
      // Merge remainder into last partition
      const last = merged[merged.length - 1]
      last.directories.push(...accumulator.directories)
      last.files.push(...accumulator.files)
    } else {
      merged.push(accumulator)
    }
  }

  // If still no partitions (empty project), return single empty partition
  if (merged.length === 0) {
    return [{
      id: 'partition-0',
      directories: ['.'],
      fileCount: 0,
      lineCount: 0,
    }]
  }

  // Cap at maxParallelAgents
  const maxPartitions = config.maxParallelAgents
  const final = merged.length > maxPartitions
    ? consolidatePartitions(merged, maxPartitions)
    : merged

  return final.map((p, i) => ({
    id: `partition-${i}`,
    directories: [...new Set(p.directories)],
    fileCount: p.files.length,
    lineCount: p.files.reduce((s, f) => s + f.lineCount, 0),
  }))
}

function consolidatePartitions(
  partitions: { directories: string[]; files: FileEntry[] }[],
  maxCount: number,
): typeof partitions {
  // Sort by size ascending, merge smallest pairs until under limit
  const sorted = [...partitions].sort((a, b) => a.files.length - b.files.length)
  while (sorted.length > maxCount) {
    const a = sorted.shift()!
    const b = sorted.shift()!
    const merged = {
      directories: [...a.directories, ...b.directories],
      files: [...a.files, ...b.files],
    }
    // Insert merged back in sorted order
    const insertIdx = sorted.findIndex((p) => p.files.length >= merged.files.length)
    if (insertIdx === -1) sorted.push(merged)
    else sorted.splice(insertIdx, 0, merged)
  }
  return sorted
}

// ─── Structured Output Parsing ───

const VALID_SEVERITIES = new Set<string>(['critical', 'high', 'medium', 'low', 'info'])

/**
 * Extract structured findings from a scan agent's conversation messages.
 * Looks for the last ```json block containing an array of findings.
 */
export function parseScanFindings(
  messages: ConversationMessage[],
  partitionId: string,
): AuditFinding[] {
  // Search backward for the last assistant message with a JSON block
  for (let i = messages.length - 1; i >= 0; i--) {
    const msg = messages[i]
    if (msg.role !== 'assistant') continue

    for (const block of msg.content) {
      if (block.type !== 'text') continue
      const text = (block as { text: string }).text
      const jsonBlocks = [...text.matchAll(/```json\s*([\s\S]*?)```/g)]
      if (jsonBlocks.length === 0) continue

      // Use the last JSON block
      const lastJson = jsonBlocks[jsonBlocks.length - 1][1]
      try {
        const parsed = JSON.parse(lastJson)
        const arr = Array.isArray(parsed) ? parsed : parsed.findings ? parsed.findings : null
        if (!arr || !Array.isArray(arr)) continue

        return arr
          .filter((f: Record<string, unknown>) => f && typeof f.title === 'string')
          .map((f: Record<string, unknown>, idx: number) => normalizeFinding(f, partitionId, idx))
      } catch {
        continue
      }
    }
  }

  return []
}

function normalizeFinding(
  raw: Record<string, unknown>,
  partitionId: string,
  index: number,
): AuditFinding {
  const severity = typeof raw.severity === 'string' && VALID_SEVERITIES.has(raw.severity.toLowerCase())
    ? raw.severity.toLowerCase() as FindingSeverity
    : 'medium'

  return {
    id: `${partitionId}-f${index}`,
    severity,
    category: typeof raw.category === 'string' ? raw.category : 'general',
    title: typeof raw.title === 'string' ? raw.title : 'Untitled finding',
    description: typeof raw.description === 'string' ? raw.description : '',
    file: typeof raw.file === 'string' ? raw.file : '',
    line: typeof raw.line === 'number' ? raw.line : null,
    endLine: typeof raw.endLine === 'number' ? raw.endLine : null,
    recommendation: typeof raw.recommendation === 'string' ? raw.recommendation : '',
    partitionId,
    triageStatus: 'pending',
    remediationCostEstimate: null,
  }
}

// ─── Deduplication ───

/**
 * Deduplicate findings from multiple partitions.
 * Matches on (file, line, category) — merges descriptions, keeps highest severity.
 */
export function deduplicateFindings(findings: AuditFinding[]): AuditFinding[] {
  const seen = new Map<string, AuditFinding>()
  const severityOrder: Record<string, number> = { critical: 4, high: 3, medium: 2, low: 1, info: 0 }

  for (const f of findings) {
    const key = `${f.file}:${f.line ?? 'null'}:${f.category.toLowerCase()}`
    const existing = seen.get(key)
    if (existing) {
      // Keep higher severity
      if ((severityOrder[f.severity] || 0) > (severityOrder[existing.severity] || 0)) {
        const merged = { ...f, deduplicatedFrom: [...(existing.deduplicatedFrom || []), existing.id] }
        seen.set(key, merged)
      } else {
        existing.deduplicatedFrom = [...(existing.deduplicatedFrom || []), f.id]
      }
    } else {
      seen.set(key, { ...f })
    }
  }

  return [...seen.values()]
}

// ─── Re-audit Diff ───

/**
 * Compare two sets of findings to produce fixed/new/unchanged.
 * Uses fuzzy matching by (file, category, title similarity) since line numbers shift.
 */
export function diffFindings(
  previousFindings: AuditFinding[],
  currentFindings: AuditFinding[],
): FindingsDiff {
  const matchedPrevious = new Set<string>()
  const matchedCurrent = new Set<string>()

  // Match by (file, category, normalized title)
  for (const curr of currentFindings) {
    for (const prev of previousFindings) {
      if (matchedPrevious.has(prev.id)) continue
      if (
        curr.file === prev.file &&
        curr.category.toLowerCase() === prev.category.toLowerCase() &&
        similarTitles(curr.title, prev.title)
      ) {
        matchedPrevious.add(prev.id)
        matchedCurrent.add(curr.id)
        break
      }
    }
  }

  return {
    fixed: previousFindings.filter((f) => !matchedPrevious.has(f.id)),
    new: currentFindings.filter((f) => !matchedCurrent.has(f.id)),
    unchanged: currentFindings.filter((f) => matchedCurrent.has(f.id)),
  }
}

function similarTitles(a: string, b: string): boolean {
  const normalize = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, '')
  const na = normalize(a)
  const nb = normalize(b)
  if (na === nb) return true
  // Check if one contains the other (handles minor wording changes)
  if (na.length > 5 && nb.length > 5) {
    return na.includes(nb) || nb.includes(na)
  }
  return false
}

// ─── Plan Generation ───

/**
 * Build orchestrator-compatible plan markdown from selected findings.
 * Groups findings by file to minimize phase count.
 */
export function buildRemediationPlan(
  findings: AuditFinding[],
  auditType: AuditType,
  projectPath: string,
): string {
  const meta = AUDIT_TYPE_META[auditType]
  const lines: string[] = [
    `# Fix: ${meta.label} Audit Findings`,
    '',
    `Project: ${projectPath}`,
    `Findings to address: ${findings.length}`,
    '',
  ]

  // Group findings by file for efficient phases
  const byFile = new Map<string, AuditFinding[]>()
  for (const f of findings) {
    const key = f.file || 'misc'
    const group = byFile.get(key) || []
    group.push(f)
    byFile.set(key, group)
  }

  // Sort groups: critical/high findings first
  const sortedGroups = [...byFile.entries()].sort((a, b) => {
    const maxSev = (fs: AuditFinding[]) => Math.max(...fs.map((f) => severityWeight(f.severity)))
    return maxSev(b[1]) - maxSev(a[1])
  })

  let phaseIdx = 1
  for (const [file, fileFindings] of sortedGroups) {
    const sevCounts = fileFindings.reduce((acc, f) => {
      acc[f.severity] = (acc[f.severity] || 0) + 1
      return acc
    }, {} as Record<string, number>)
    const sevSummary = Object.entries(sevCounts).map(([s, c]) => `${c} ${s}`).join(', ')

    lines.push(`## Phase ${phaseIdx}: Fix ${meta.label.toLowerCase()} issues in ${file}`)
    lines.push('')
    lines.push(`**Files:** \`${file}\``)
    lines.push(`**Findings:** ${sevSummary}`)
    lines.push('')

    for (const f of fileFindings) {
      lines.push(`### [${f.severity.toUpperCase()}] ${f.title}`)
      if (f.line) lines.push(`Line: ${f.line}${f.endLine ? `-${f.endLine}` : ''}`)
      lines.push('')
      lines.push(f.description)
      lines.push('')
      if (f.recommendation) {
        lines.push(`**Fix:** ${f.recommendation}`)
        lines.push('')
      }
    }

    phaseIdx++
  }

  return lines.join('\n')
}

function severityWeight(severity: FindingSeverity): number {
  const weights: Record<string, number> = { critical: 4, high: 3, medium: 2, low: 1, info: 0 }
  return weights[severity] ?? 0
}

