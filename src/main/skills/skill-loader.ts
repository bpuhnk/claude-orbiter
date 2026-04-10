// ─── Skill Loader ───
// Loads composable prompt fragments from resources/skills/ (global) and .orbiter/skills/ (project overrides).
// Same-name file in project directory overrides the global version.

import { readdir, readFile } from 'fs/promises'
import { join } from 'path'
import type { SkillFile } from '../../shared/orchestrator-types'

// Reuses the same frontmatter parsing pattern as claude-md-loader.ts
function parseFrontmatter(content: string): { frontmatter: Record<string, unknown>; body: string } {
  const match = content.match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n([\s\S]*)$/)
  if (!match) {
    return { frontmatter: {}, body: content }
  }

  const yamlText = match[1]
  const body = match[2]

  const frontmatter: Record<string, unknown> = {}
  for (const line of yamlText.split('\n')) {
    const colonIdx = line.indexOf(':')
    if (colonIdx === -1) continue
    const key = line.slice(0, colonIdx).trim()
    const value = line.slice(colonIdx + 1).trim()
    if (key) {
      if (value === 'true') frontmatter[key] = true
      else if (value === 'false') frontmatter[key] = false
      else if (/^\d+$/.test(value)) frontmatter[key] = parseInt(value)
      else frontmatter[key] = value.replace(/^['"]|['"]$/g, '')
    }
  }

  return { frontmatter, body }
}

function parseTags(raw: unknown): string[] {
  if (typeof raw === 'string') {
    return raw.split(',').map((t) => t.trim()).filter(Boolean)
  }
  return []
}

function toSkillFile(content: string, source: 'global' | 'project'): SkillFile {
  const { frontmatter, body } = parseFrontmatter(content)
  return {
    name: String(frontmatter.name || ''),
    description: String(frontmatter.description || ''),
    version: String(frontmatter.version || '1'),
    role: String(frontmatter.role || ''),
    tags: parseTags(frontmatter.tags),
    body: body.trim(),
    source,
  }
}

function getGlobalSkillsDir(): string {
  return join(__dirname, '../../resources/skills')
}

function getProjectSkillsDir(projectPath: string): string {
  return join(projectPath, '.orbiter', 'skills')
}

export async function loadSkill(name: string, projectPath?: string): Promise<SkillFile | null> {
  const filename = name.endsWith('.md') ? name : `${name}.md`

  // Project override first
  if (projectPath) {
    try {
      const content = await readFile(join(getProjectSkillsDir(projectPath), filename), 'utf-8')
      return toSkillFile(content, 'project')
    } catch { /* not found in project */ }
  }

  // Global fallback
  try {
    const content = await readFile(join(getGlobalSkillsDir(), filename), 'utf-8')
    return toSkillFile(content, 'global')
  } catch { /* not found */ }

  return null
}

export async function loadAllSkills(projectPath?: string): Promise<SkillFile[]> {
  const skills = new Map<string, SkillFile>()

  // Load global skills first
  try {
    const files = await readdir(getGlobalSkillsDir())
    for (const file of files) {
      if (!file.endsWith('.md')) continue
      try {
        const content = await readFile(join(getGlobalSkillsDir(), file), 'utf-8')
        skills.set(file, toSkillFile(content, 'global'))
      } catch { /* skip unreadable */ }
    }
  } catch { /* no global skills dir */ }

  // Project overrides by filename
  if (projectPath) {
    try {
      const files = await readdir(getProjectSkillsDir(projectPath))
      for (const file of files) {
        if (!file.endsWith('.md')) continue
        try {
          const content = await readFile(join(getProjectSkillsDir(projectPath), file), 'utf-8')
          skills.set(file, toSkillFile(content, 'project'))
        } catch { /* skip */ }
      }
    } catch { /* no project skills dir */ }
  }

  return [...skills.values()]
}
