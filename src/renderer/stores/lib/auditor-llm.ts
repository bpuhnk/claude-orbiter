// ─── Auditor Brain ───
// Brain abstraction for the auditor card. Uses shared brain-factory.

import type { OrbiterStore } from '../orbiter-store-types'
import type {
  AuditConfig,
  AuditType,
  AuditPartition,
  AuditFinding,
} from '../../../shared/auditor-types'
import { AUDIT_TYPE_META } from '../../../shared/auditor-types'
import { createBrain as createGenericBrain, type Brain } from './brain-factory'
import { buildRemediationPlan } from './auditor-engine'

// ─── Auditor Brain Factory ───

export async function createAuditorBrain(
  get: () => OrbiterStore,
  config: AuditConfig,
  auditorId: string,
  projectId: string,
  position?: { x: number; y: number },
): Promise<Brain> {
  return createGenericBrain(get, {
    model: config.brainModel,
    engineType: config.engineType,
    skillName: 'auditor-system',
    tools: ['Read', 'Glob', 'Grep'],
    brainLabel: 'Brain: Auditor',
    brainDescription: 'Auditor brain — partitions codebase and aggregates findings',
    position,
  }, auditorId, projectId)
}

// ─── Partition Analysis ───

/**
 * Ask the brain to analyze the project and produce a partitioning plan.
 * Returns a list of directories with file and line counts.
 */
export async function analyzeAndPartition(
  brain: Brain,
  projectPath: string,
  config: AuditConfig,
  onActivity?: (text: string) => void,
): Promise<{ directories: string[]; fileCount: number; lineCount: number }[]> {
  const includeStr = config.includePatterns.join(', ')
  const excludeStr = config.excludePatterns.join(', ')

  const prompt = [
    `Analyze the codebase at "${projectPath}" and partition it for a ${config.auditType} audit.`,
    '',
    `Include patterns: ${includeStr}`,
    `Exclude patterns: ${excludeStr}`,
    '',
    `Steps:`,
    `1. Use Glob to discover all source files matching the include patterns`,
    `2. Exclude files matching the exclude patterns`,
    `3. Group files by top-level directory (e.g. src/renderer, src/main, src/shared)`,
    `4. For each group, count the files and estimate total line count`,
    '',
    `Respond with a JSON array in a \`\`\`json block:`,
    `[{ "directories": ["src/renderer"], "fileCount": 45, "lineCount": 12000 }, ...]`,
    '',
    `Target 4-8 partitions of roughly equal size. Merge very small directories together.`,
  ].join('\n')

  onActivity?.('Brain analyzing project structure...')
  const response = await brain.invoke(prompt, onActivity)
  onActivity?.('Brain produced partition plan')

  return parsePartitionResponse(response)
}

function parsePartitionResponse(response: string): { directories: string[]; fileCount: number; lineCount: number }[] {
  const jsonMatch = response.match(/```json\s*([\s\S]*?)```/)
  if (!jsonMatch) {
    throw new Error('Brain did not produce a JSON partition plan')
  }

  const parsed = JSON.parse(jsonMatch[1])
  if (!Array.isArray(parsed) || parsed.length === 0) {
    throw new Error('Brain partition plan is empty')
  }

  return parsed.map((p: Record<string, unknown>) => ({
    directories: Array.isArray(p.directories) ? p.directories as string[] : [String(p.directories || '.')],
    fileCount: typeof p.fileCount === 'number' ? p.fileCount : 0,
    lineCount: typeof p.lineCount === 'number' ? p.lineCount : 0,
  }))
}

// ─── Scan Agent Prompt ───

/**
 * Build the prompt sent to each scan agent for a specific partition.
 */
export function buildScanAgentPrompt(
  partition: AuditPartition,
  auditType: AuditType,
  skillBody: string,
  projectPath: string,
): string {
  const meta = AUDIT_TYPE_META[auditType]
  const dirList = partition.directories.map((d) => `  - ${d}`).join('\n')

  return [
    `You are performing a ${meta.label} audit on the following directories:`,
    dirList,
    '',
    `Project root: ${projectPath}`,
    `Approximate files: ${partition.fileCount}, lines: ${partition.lineCount}`,
    '',
    `## Audit Instructions`,
    '',
    skillBody,
    '',
    `## Output Format`,
    '',
    `After your analysis, you MUST output your findings as a JSON array inside a \`\`\`json code block.`,
    `Each finding must have these fields:`,
    `{`,
    `  "id": "unique-id",`,
    `  "severity": "critical" | "high" | "medium" | "low" | "info",`,
    `  "category": "sub-category name (e.g. sql-injection, xss, n-plus-one)",`,
    `  "title": "Short descriptive title",`,
    `  "description": "Detailed explanation of the issue",`,
    `  "file": "relative/path/to/file.ts",`,
    `  "line": 42,`,
    `  "recommendation": "How to fix this issue"`,
    `}`,
    '',
    `Use Read, Glob, and Grep to thoroughly examine the code.`,
    `Be precise about file paths and line numbers.`,
    `Only report genuine issues — avoid false positives.`,
    `If you find no issues, return an empty array: \`[]\``,
  ].join('\n')
}

// ─── Remediation Plan Generation ───

/**
 * Ask the brain to generate a remediation plan from selected findings.
 */
export async function generateRemediationPlan(
  brain: Brain,
  findings: AuditFinding[],
  auditType: AuditType,
  projectPath: string,
  onActivity?: (text: string) => void,
): Promise<string> {
  // First generate a basic plan from the pure function
  const basePlan = buildRemediationPlan(findings, auditType, projectPath)

  const prompt = [
    `Review this remediation plan generated from audit findings and refine it.`,
    `Ensure phases are ordered by dependency (shared utilities before consumers).`,
    `Merge phases that touch the same file if the fixes are related.`,
    `Add any missing context about why fixes should be done in a specific order.`,
    '',
    `Here is the initial plan:`,
    '',
    basePlan,
    '',
    `Output the refined plan as markdown. Keep the same Phase N heading format.`,
    `The plan will be passed directly to an orchestrator for execution.`,
  ].join('\n')

  onActivity?.('Brain generating remediation plan...')
  const response = await brain.invoke(prompt, onActivity)
  onActivity?.('Brain produced remediation plan')

  // If the brain returned a plan, use it; otherwise fall back to the base plan
  if (response.includes('## Phase') || response.includes('# Fix:')) {
    return response
  }
  return basePlan
}
