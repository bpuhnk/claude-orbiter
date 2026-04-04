import { readFileSync, existsSync } from 'fs'
import { join, dirname, resolve } from 'path'

interface ClaudeMdFile {
  path: string
  body: string
  frontmatter: Record<string, unknown>
}

/**
 * Walk from cwd upward to filesystem root, collecting CLAUDE.md files.
 * At each level, checks for both `CLAUDE.md` and `.claude/CLAUDE.md`.
 * Returns merged instructions (deepest/project-level first).
 */
export function loadClaudeMdFiles(cwd: string): ClaudeMdFile[] {
  const files: ClaudeMdFile[] = []
  let dir = resolve(cwd)
  const root = resolve('/')
  const visited = new Set<string>()

  while (dir && !visited.has(dir)) {
    visited.add(dir)

    // Check .claude/CLAUDE.md first (project-scoped)
    const dotClaudePath = join(dir, '.claude', 'CLAUDE.md')
    if (existsSync(dotClaudePath)) {
      const parsed = parseClaudeMd(dotClaudePath)
      if (parsed) files.push(parsed)
    }

    // Check CLAUDE.md at directory level
    const directPath = join(dir, 'CLAUDE.md')
    if (existsSync(directPath)) {
      const parsed = parseClaudeMd(directPath)
      if (parsed) files.push(parsed)
    }

    if (dir === root) break
    dir = dirname(dir)
  }

  return files
}

/**
 * Merge all CLAUDE.md bodies into a single system prompt section.
 * Deepest (project-level) files come first.
 */
export function mergeClaudeMdInstructions(cwd: string): string {
  const files = loadClaudeMdFiles(cwd)
  if (files.length === 0) return ''

  const sections = files.map((f) => {
    const label = f.path.includes('.claude/') ? 'Project CLAUDE.md' : 'CLAUDE.md'
    return `# ${label}\n${f.body}`
  })

  return sections.join('\n\n---\n\n')
}

function parseClaudeMd(filePath: string): ClaudeMdFile | null {
  try {
    const raw = readFileSync(filePath, 'utf-8')
    const { frontmatter, body } = parseFrontmatter(raw)
    if (!body.trim()) return null
    return { path: filePath, body: body.trim(), frontmatter }
  } catch {
    return null
  }
}

function parseFrontmatter(content: string): { frontmatter: Record<string, unknown>; body: string } {
  const match = content.match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n([\s\S]*)$/)
  if (!match) {
    return { frontmatter: {}, body: content }
  }

  const yamlText = match[1]
  const body = match[2]

  // Simple YAML key-value parsing (no dependency needed for basic frontmatter)
  const frontmatter: Record<string, unknown> = {}
  for (const line of yamlText.split('\n')) {
    const colonIdx = line.indexOf(':')
    if (colonIdx === -1) continue
    const key = line.slice(0, colonIdx).trim()
    const value = line.slice(colonIdx + 1).trim()
    if (key) {
      // Parse simple values
      if (value === 'true') frontmatter[key] = true
      else if (value === 'false') frontmatter[key] = false
      else if (/^\d+$/.test(value)) frontmatter[key] = parseInt(value)
      else frontmatter[key] = value.replace(/^['"]|['"]$/g, '')
    }
  }

  return { frontmatter, body }
}
