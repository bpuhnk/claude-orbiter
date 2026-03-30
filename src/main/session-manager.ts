import { app } from 'electron'
import { readFile, writeFile, mkdir, readdir, unlink } from 'fs/promises'
import { join } from 'path'
import type { SessionData } from '../shared/types'

const SESSIONS_DIR = join(app.getPath('userData'), 'sessions')
const DEFAULT_SESSION = 'default'

async function ensureDir(): Promise<void> {
  await mkdir(SESSIONS_DIR, { recursive: true })
}

function sessionPath(name: string): string {
  // Sanitize name for filesystem
  const safe = name.replace(/[^a-zA-Z0-9_-]/g, '_')
  return join(SESSIONS_DIR, `${safe}.json`)
}

export async function saveSession(data: SessionData): Promise<{ success: boolean; path?: string; error?: string }> {
  try {
    await ensureDir()
    const filePath = sessionPath(data.name || DEFAULT_SESSION)
    const json = JSON.stringify(data, null, 2)
    await writeFile(filePath, json, 'utf-8')
    return { success: true, path: filePath }
  } catch (err) {
    return { success: false, error: (err as Error).message }
  }
}

export async function loadSession(name?: string): Promise<{ success: boolean; data?: SessionData; error?: string }> {
  try {
    await ensureDir()
    const filePath = sessionPath(name || DEFAULT_SESSION)
    const json = await readFile(filePath, 'utf-8')
    const data = JSON.parse(json) as SessionData
    return { success: true, data }
  } catch (err) {
    const code = (err as NodeJS.ErrnoException).code
    if (code === 'ENOENT') {
      return { success: false, error: 'No saved session found' }
    }
    return { success: false, error: (err as Error).message }
  }
}

export async function listSessions(): Promise<{ name: string; savedAt: number; path: string }[]> {
  try {
    await ensureDir()
    const files = await readdir(SESSIONS_DIR)
    const sessions: { name: string; savedAt: number; path: string }[] = []

    for (const file of files) {
      if (!file.endsWith('.json')) continue
      try {
        const filePath = join(SESSIONS_DIR, file)
        const json = await readFile(filePath, 'utf-8')
        const data = JSON.parse(json) as SessionData
        sessions.push({
          name: data.name || file.replace('.json', ''),
          savedAt: data.savedAt || 0,
          path: filePath,
        })
      } catch {
        // Skip corrupted files
      }
    }

    return sessions.sort((a, b) => b.savedAt - a.savedAt)
  } catch {
    return []
  }
}

export async function deleteSession(name: string): Promise<{ success: boolean; error?: string }> {
  try {
    const filePath = sessionPath(name)
    await unlink(filePath)
    return { success: true }
  } catch (err) {
    return { success: false, error: (err as Error).message }
  }
}
