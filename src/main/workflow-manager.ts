// ─── Workflow Manager ───
// CRUD for workflow files in .orbiter/workflows/{id}/.
// Each workflow gets its own directory containing workflow.json + phase context .md files.

import { createHash } from 'crypto'
import { readFile, writeFile, readdir, mkdir, rm, rename, copyFile, stat } from 'fs/promises'
import { join, relative, basename } from 'path'

function workflowDir(projectPath: string, workflowId: string): string {
  return join(projectPath, '.orbiter', 'workflows', workflowId)
}

export async function saveWorkflow(
  projectPath: string,
  workflowId: string,
  data: object,
): Promise<void> {
  const dir = workflowDir(projectPath, workflowId)
  await mkdir(dir, { recursive: true })

  const filePath = join(dir, 'workflow.json')
  const tmpPath = filePath + '.tmp'

  // Atomic write: write to .tmp then rename
  await writeFile(tmpPath, JSON.stringify(data, null, 2), 'utf-8')
  await rename(tmpPath, filePath)
}

export async function loadWorkflow(
  projectPath: string,
  workflowId: string,
): Promise<object | null> {
  try {
    const raw = await readFile(join(workflowDir(projectPath, workflowId), 'workflow.json'), 'utf-8')
    return JSON.parse(raw)
  } catch (err: unknown) {
    if ((err as NodeJS.ErrnoException).code === 'ENOENT') return null
    throw err
  }
}

export async function listWorkflows(projectPath: string): Promise<string[]> {
  const dir = join(projectPath, '.orbiter', 'workflows')
  try {
    const entries = await readdir(dir, { withFileTypes: true })
    return entries.filter((e) => e.isDirectory()).map((e) => e.name)
  } catch {
    return []
  }
}

export async function deleteWorkflow(
  projectPath: string,
  workflowId: string,
): Promise<void> {
  await rm(workflowDir(projectPath, workflowId), { recursive: true, force: true })
}

export async function writeContextFile(
  projectPath: string,
  workflowId: string,
  filename: string,
  content: string,
): Promise<void> {
  const dir = workflowDir(projectPath, workflowId)
  await mkdir(dir, { recursive: true })
  await writeFile(join(dir, filename), content, 'utf-8')
}

export async function readContextFile(
  projectPath: string,
  workflowId: string,
  filename: string,
): Promise<string | null> {
  try {
    return await readFile(join(workflowDir(projectPath, workflowId), filename), 'utf-8')
  } catch (err: unknown) {
    if ((err as NodeJS.ErrnoException).code === 'ENOENT') return null
    throw err
  }
}

// ─── Phase Snapshot System ───

async function hashFile(filePath: string): Promise<string | null> {
  try {
    const content = await readFile(filePath)
    return 'sha256:' + createHash('sha256').update(content).digest('hex')
  } catch (err: unknown) {
    if ((err as NodeJS.ErrnoException).code === 'ENOENT') return null
    throw err
  }
}

async function walkDir(dir: string, base: string): Promise<string[]> {
  const results: string[] = []
  try {
    const entries = await readdir(dir, { withFileTypes: true })
    for (const entry of entries) {
      const fullPath = join(dir, entry.name)
      if (entry.isDirectory()) {
        if (entry.name === 'node_modules' || entry.name === '.git' || entry.name === '.orbiter') continue
        results.push(...await walkDir(fullPath, base))
      } else {
        results.push(relative(base, fullPath))
      }
    }
  } catch { /* directory doesn't exist */ }
  return results
}

export async function capturePhaseBaseline(
  projectPath: string,
  workflowId: string,
  phaseIndex: number,
  phaseFiles: string[],
): Promise<void> {
  const dir = workflowDir(projectPath, workflowId)
  await mkdir(dir, { recursive: true })

  // 1. Hash manifest of src tree
  const srcDir = join(projectPath, 'src')
  const allFiles = await walkDir(srcDir, projectPath)
  const manifest: Record<string, string> = {}
  for (const relPath of allFiles) {
    const hash = await hashFile(join(projectPath, relPath))
    if (hash) manifest[relPath] = hash
  }
  await writeFile(
    join(dir, `phase-${phaseIndex}-baseline.manifest.json`),
    JSON.stringify(manifest, null, 2),
    'utf-8',
  )

  // 2. Content snapshots of phase-assigned files
  const snapshotDir = join(dir, 'snapshots', `phase-${phaseIndex}`)
  await mkdir(snapshotDir, { recursive: true })
  for (const file of phaseFiles) {
    const srcPath = join(projectPath, file)
    try {
      await stat(srcPath)
      const destPath = join(snapshotDir, basename(file))
      await copyFile(srcPath, destPath)
    } catch { /* file doesn't exist yet — that's fine for new files */ }
  }
}

export async function capturePhaseFailure(
  projectPath: string,
  workflowId: string,
  phaseIndex: number,
): Promise<void> {
  const dir = workflowDir(projectPath, workflowId)

  // Hash manifest of current src tree state after failure
  const srcDir = join(projectPath, 'src')
  const allFiles = await walkDir(srcDir, projectPath)
  const manifest: Record<string, string> = {}
  for (const relPath of allFiles) {
    const hash = await hashFile(join(projectPath, relPath))
    if (hash) manifest[relPath] = hash
  }
  await writeFile(
    join(dir, `phase-${phaseIndex}-failure.manifest.json`),
    JSON.stringify(manifest, null, 2),
    'utf-8',
  )
}

// ─── Workflow Archive ───

const KEEP_FILES = new Set(['workflow.json', 'failure-log.md', 'plan.md'])

export async function archiveWorkflow(
  projectPath: string,
  workflowId: string,
): Promise<void> {
  const dir = workflowDir(projectPath, workflowId)
  try {
    const entries = await readdir(dir, { withFileTypes: true })
    for (const entry of entries) {
      const fullPath = join(dir, entry.name)
      if (entry.isDirectory()) {
        // Remove all subdirectories (snapshots/, etc.)
        await rm(fullPath, { recursive: true, force: true })
      } else if (!KEEP_FILES.has(entry.name)) {
        await rm(fullPath, { force: true })
      }
    }
  } catch { /* directory doesn't exist — nothing to archive */ }
}

// ─── Workflow Index ───

export interface WorkflowIndexEntry {
  id: string
  label: string
  status: string
  date: string
  costUsd: number
  phaseCount: number
}

function indexPath(projectPath: string): string {
  return join(projectPath, '.orbiter', 'workflows', 'index.json')
}

export async function readWorkflowIndex(
  projectPath: string,
): Promise<WorkflowIndexEntry[]> {
  try {
    const raw = await readFile(indexPath(projectPath), 'utf-8')
    return JSON.parse(raw)
  } catch {
    return []
  }
}

export async function updateWorkflowIndex(
  projectPath: string,
  entry: WorkflowIndexEntry,
): Promise<void> {
  const index = await readWorkflowIndex(projectPath)
  const existing = index.findIndex((e) => e.id === entry.id)
  if (existing >= 0) {
    index[existing] = entry
  } else {
    index.push(entry)
  }
  const dir = join(projectPath, '.orbiter', 'workflows')
  await mkdir(dir, { recursive: true })
  await writeFile(indexPath(projectPath), JSON.stringify(index, null, 2), 'utf-8')
}

export async function removeFromWorkflowIndex(
  projectPath: string,
  workflowId: string,
): Promise<void> {
  const index = await readWorkflowIndex(projectPath)
  const filtered = index.filter((e) => e.id !== workflowId)
  if (filtered.length !== index.length) {
    await writeFile(indexPath(projectPath), JSON.stringify(filtered, null, 2), 'utf-8')
  }
}
