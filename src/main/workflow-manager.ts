// ─── Workflow Manager ───
// CRUD for workflow files in .orbiter/workflows/{id}/.
// Each workflow gets its own directory containing workflow.json + phase context .md files.

import { readFile, writeFile, readdir, mkdir, rm, rename } from 'fs/promises'
import { join } from 'path'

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
