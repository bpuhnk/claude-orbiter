import { app, type BrowserWindow } from 'electron'
import { readFileSync, writeFileSync, mkdirSync, existsSync, readFile } from 'fs'
import { join, dirname } from 'path'
import { watch, type FSWatcher } from 'chokidar'
import type {
  ClaudeSettings,
  SettingsScope,
  RuleType,
  HookEntry,
  McpServerConfig,
} from '../shared/claude-settings-types'

// ─── File Paths ───

function getUserSettingsPath(): string {
  return join(app.getPath('home'), '.claude', 'settings.json')
}

// Claude CLI stores user-scope MCP servers in ~/.claude.json (top-level
// `mcpServers`), NOT in ~/.claude/settings.json. We must read/write there
// or the CLI engine will keep loading servers Orbiter thinks were removed.
function getUserClaudeJsonPath(): string {
  return join(app.getPath('home'), '.claude.json')
}

function readUserClaudeJson(): Record<string, unknown> {
  const p = getUserClaudeJsonPath()
  try {
    if (existsSync(p)) return JSON.parse(readFileSync(p, 'utf-8'))
  } catch (err) {
    console.error(`[ClaudeSettings] Failed to read ${p}:`, err)
  }
  return {}
}

function writeUserClaudeJson(data: Record<string, unknown>): void {
  const p = getUserClaudeJsonPath()
  try {
    writeFileSync(p, JSON.stringify(data, null, 2) + '\n', 'utf-8')
  } catch (err) {
    console.error(`[ClaudeSettings] Failed to write ${p}:`, err)
  }
}

function readUserMcpServersFromClaudeJson(): Record<string, McpServerConfig> {
  const cj = readUserClaudeJson()
  const servers = cj.mcpServers
  if (servers && typeof servers === 'object' && !Array.isArray(servers)) {
    return servers as Record<string, McpServerConfig>
  }
  return {}
}

function getProjectSettingsPath(projectPath: string): string {
  return join(projectPath, '.claude', 'settings.json')
}

function getLocalSettingsPath(projectPath: string): string {
  return join(projectPath, '.claude', 'settings.local.json')
}

function getSettingsPath(projectPath: string, scope: SettingsScope): string {
  switch (scope) {
    case 'user': return getUserSettingsPath()
    case 'project': return getProjectSettingsPath(projectPath)
    case 'local': return getLocalSettingsPath(projectPath)
  }
}

// ─── Read / Write Helpers ───

function readJsonFile(filePath: string): ClaudeSettings {
  try {
    if (existsSync(filePath)) {
      const raw = readFileSync(filePath, 'utf-8')
      return JSON.parse(raw)
    }
  } catch (err) {
    console.error(`[ClaudeSettings] Failed to read ${filePath}:`, err)
  }
  return {}
}

function writeJsonFile(filePath: string, data: ClaudeSettings): void {
  try {
    const dir = dirname(filePath)
    if (!existsSync(dir)) {
      mkdirSync(dir, { recursive: true })
    }
    writeFileSync(filePath, JSON.stringify(data, null, 2) + '\n', 'utf-8')
  } catch (err) {
    console.error(`[ClaudeSettings] Failed to write ${filePath}:`, err)
  }
}

/** Deep merge b into a (b wins). Preserves unknown keys. */
function deepMerge(a: Record<string, unknown>, b: Record<string, unknown>): Record<string, unknown> {
  const result = { ...a }
  for (const [key, bVal] of Object.entries(b)) {
    const aVal = a[key]
    if (
      aVal && bVal &&
      typeof aVal === 'object' && !Array.isArray(aVal) &&
      typeof bVal === 'object' && !Array.isArray(bVal)
    ) {
      result[key] = deepMerge(aVal as Record<string, unknown>, bVal as Record<string, unknown>)
    } else {
      result[key] = bVal
    }
  }
  return result
}

/** Merge three scopes: user < project < local. For permissions, deny always wins. */
function mergeSettings(user: ClaudeSettings, project: ClaudeSettings, local: ClaudeSettings): ClaudeSettings {
  // Start with deep merge for most fields
  let merged = deepMerge(user as Record<string, unknown>, project as Record<string, unknown>) as ClaudeSettings
  merged = deepMerge(merged as Record<string, unknown>, local as Record<string, unknown>) as ClaudeSettings

  // Merge permissions arrays (concatenate, deduplicate)
  const perms = {
    allow: [...new Set([
      ...(user.permissions?.allow || []),
      ...(project.permissions?.allow || []),
      ...(local.permissions?.allow || []),
    ])],
    deny: [...new Set([
      ...(user.permissions?.deny || []),
      ...(project.permissions?.deny || []),
      ...(local.permissions?.deny || []),
    ])],
    ask: [...new Set([
      ...(user.permissions?.ask || []),
      ...(project.permissions?.ask || []),
      ...(local.permissions?.ask || []),
    ])],
  }
  if (perms.allow.length || perms.deny.length || perms.ask.length) {
    merged.permissions = perms
  }

  // Merge hooks (concatenate arrays per event)
  const allHooks: Record<string, HookEntry[]> = {}
  for (const scope of [user, project, local]) {
    if (scope.hooks) {
      for (const [event, entries] of Object.entries(scope.hooks)) {
        if (!allHooks[event]) allHooks[event] = []
        allHooks[event].push(...entries)
      }
    }
  }
  if (Object.keys(allHooks).length) {
    merged.hooks = allHooks
  }

  // Merge MCP servers (later scopes override)
  const allMcp: Record<string, McpServerConfig> = {}
  for (const scope of [user, project, local]) {
    if (scope.mcpServers) {
      Object.assign(allMcp, scope.mcpServers)
    }
  }
  if (Object.keys(allMcp).length) {
    merged.mcpServers = allMcp
  }

  return merged
}

// ─── Ensure .gitignore includes settings.local.json ───

function ensureGitignore(projectPath: string): void {
  const gitignorePath = join(projectPath, '.gitignore')
  const entry = '.claude/settings.local.json'
  try {
    if (existsSync(gitignorePath)) {
      const content = readFileSync(gitignorePath, 'utf-8')
      if (content.includes(entry)) return
      writeFileSync(gitignorePath, content.trimEnd() + '\n' + entry + '\n', 'utf-8')
    } else {
      writeFileSync(gitignorePath, entry + '\n', 'utf-8')
    }
  } catch (err) {
    console.error('[ClaudeSettings] Failed to update .gitignore:', err)
  }
}

// ─── Manager Class ───

export class ClaudeSettingsManager {
  private watchers = new Map<string, FSWatcher>()
  private window: BrowserWindow | null = null
  private debounceTimers = new Map<string, NodeJS.Timeout>()

  constructor(window: BrowserWindow) {
    this.window = window
    // Start watching user settings immediately
    this.watchFile(getUserSettingsPath(), 'user', '')
  }

  // ─── Read ───

  readScope(projectPath: string, scope: SettingsScope): ClaudeSettings {
    const settings = readJsonFile(getSettingsPath(projectPath, scope))
    if (scope === 'user') {
      // Surface user-scope MCP servers stored in ~/.claude.json alongside
      // anything that may also be in ~/.claude/settings.json. CLI-registered
      // servers live in ~/.claude.json; settings.json wins on name collision
      // since that's what Orbiter has been writing historically.
      const cliServers = readUserMcpServersFromClaudeJson()
      if (Object.keys(cliServers).length) {
        settings.mcpServers = { ...cliServers, ...(settings.mcpServers || {}) }
      }
    }
    return settings
  }

  readMerged(projectPath: string): ClaudeSettings {
    const user = this.readScope('', 'user')
    const project = projectPath ? readJsonFile(getProjectSettingsPath(projectPath)) : {}
    const local = projectPath ? readJsonFile(getLocalSettingsPath(projectPath)) : {}
    return mergeSettings(user, project, local)
  }

  readAll(projectPath: string): { merged: ClaudeSettings; user: ClaudeSettings; project: ClaudeSettings; local: ClaudeSettings } {
    const user = this.readScope('', 'user')
    const project = projectPath ? readJsonFile(getProjectSettingsPath(projectPath)) : {}
    const local = projectPath ? readJsonFile(getLocalSettingsPath(projectPath)) : {}
    return {
      merged: mergeSettings(user, project, local),
      user,
      project,
      local,
    }
  }

  // ─── Write (read-modify-write) ───

  writeScope(projectPath: string, scope: SettingsScope, partial: Partial<ClaudeSettings>): void {
    const filePath = getSettingsPath(projectPath, scope)
    // Re-read to avoid overwriting concurrent changes
    const current = readJsonFile(filePath)
    const merged = deepMerge(current as Record<string, unknown>, partial as Record<string, unknown>)

    // If writing to local scope, ensure gitignore
    if (scope === 'local' && projectPath) {
      ensureGitignore(projectPath)
    }

    writeJsonFile(filePath, merged as ClaudeSettings)
  }

  // ─── Permission CRUD ───

  addPermissionRule(projectPath: string, scope: SettingsScope, type: RuleType, rule: string): void {
    const filePath = getSettingsPath(projectPath, scope)
    const current = readJsonFile(filePath)
    if (!current.permissions) current.permissions = {}
    if (!current.permissions[type]) current.permissions[type] = []
    if (!current.permissions[type]!.includes(rule)) {
      current.permissions[type]!.push(rule)
    }
    if (scope === 'local' && projectPath) ensureGitignore(projectPath)
    writeJsonFile(filePath, current)
  }

  removePermissionRule(projectPath: string, scope: SettingsScope, type: RuleType, rule: string): void {
    const filePath = getSettingsPath(projectPath, scope)
    const current = readJsonFile(filePath)
    if (current.permissions?.[type]) {
      current.permissions[type] = current.permissions[type]!.filter((r) => r !== rule)
      if (current.permissions[type]!.length === 0) delete current.permissions[type]
      if (Object.keys(current.permissions).length === 0) delete current.permissions
    }
    writeJsonFile(filePath, current)
  }

  // ─── Hook CRUD ───

  addHook(projectPath: string, scope: SettingsScope, event: string, hook: HookEntry): void {
    const filePath = getSettingsPath(projectPath, scope)
    const current = readJsonFile(filePath)
    if (!current.hooks) current.hooks = {}
    if (!current.hooks[event]) current.hooks[event] = []
    current.hooks[event].push(hook)
    if (scope === 'local' && projectPath) ensureGitignore(projectPath)
    writeJsonFile(filePath, current)
  }

  removeHook(projectPath: string, scope: SettingsScope, event: string, index: number): void {
    const filePath = getSettingsPath(projectPath, scope)
    const current = readJsonFile(filePath)
    if (current.hooks?.[event]) {
      current.hooks[event].splice(index, 1)
      if (current.hooks[event].length === 0) delete current.hooks[event]
      if (Object.keys(current.hooks).length === 0) delete current.hooks
    }
    writeJsonFile(filePath, current)
  }

  updateHook(projectPath: string, scope: SettingsScope, event: string, index: number, hook: HookEntry): void {
    const filePath = getSettingsPath(projectPath, scope)
    const current = readJsonFile(filePath)
    if (current.hooks?.[event] && current.hooks[event][index]) {
      current.hooks[event][index] = hook
    }
    writeJsonFile(filePath, current)
  }

  // ─── MCP CRUD ───

  addMcpServer(projectPath: string, scope: SettingsScope, name: string, config: McpServerConfig): void {
    if (scope === 'user') {
      this.writeUserMcp(name, config)
      return
    }
    const filePath = getSettingsPath(projectPath, scope)
    const current = readJsonFile(filePath)
    if (!current.mcpServers) current.mcpServers = {}
    current.mcpServers[name] = config
    if (scope === 'local' && projectPath) ensureGitignore(projectPath)
    writeJsonFile(filePath, current)
  }

  removeMcpServer(projectPath: string, scope: SettingsScope, name: string): void {
    if (scope === 'user') {
      this.deleteUserMcp(name)
      // Also strip from ~/.claude/settings.json if a stale duplicate lives there.
      const sp = getUserSettingsPath()
      const s = readJsonFile(sp)
      if (s.mcpServers?.[name]) {
        delete s.mcpServers[name]
        if (Object.keys(s.mcpServers).length === 0) delete s.mcpServers
        writeJsonFile(sp, s)
      }
      return
    }
    const filePath = getSettingsPath(projectPath, scope)
    const current = readJsonFile(filePath)
    if (current.mcpServers?.[name]) {
      delete current.mcpServers[name]
      if (Object.keys(current.mcpServers).length === 0) delete current.mcpServers
    }
    writeJsonFile(filePath, current)
  }

  updateMcpServer(projectPath: string, scope: SettingsScope, name: string, config: McpServerConfig): void {
    if (scope === 'user') {
      this.writeUserMcp(name, config)
      return
    }
    const filePath = getSettingsPath(projectPath, scope)
    const current = readJsonFile(filePath)
    if (!current.mcpServers) current.mcpServers = {}
    current.mcpServers[name] = config
    writeJsonFile(filePath, current)
  }

  private writeUserMcp(name: string, config: McpServerConfig): void {
    const cj = readUserClaudeJson()
    const servers = (cj.mcpServers && typeof cj.mcpServers === 'object' && !Array.isArray(cj.mcpServers))
      ? cj.mcpServers as Record<string, McpServerConfig>
      : {}
    servers[name] = config
    cj.mcpServers = servers
    writeUserClaudeJson(cj)
  }

  private deleteUserMcp(name: string): void {
    const cj = readUserClaudeJson()
    const servers = cj.mcpServers
    if (servers && typeof servers === 'object' && !Array.isArray(servers) && name in (servers as Record<string, unknown>)) {
      delete (servers as Record<string, unknown>)[name]
      if (Object.keys(servers as Record<string, unknown>).length === 0) {
        delete cj.mcpServers
      }
      writeUserClaudeJson(cj)
    }
  }

  // ─── Disable All Hooks ───

  setDisableAllHooks(projectPath: string, scope: SettingsScope, disabled: boolean): void {
    const filePath = getSettingsPath(projectPath, scope)
    const current = readJsonFile(filePath)
    if (disabled) {
      current.disableAllHooks = true
    } else {
      delete current.disableAllHooks
    }
    writeJsonFile(filePath, current)
  }

  // ─── File Watching ───

  watchProject(projectPath: string): void {
    // Watch project and local settings files
    this.watchFile(getProjectSettingsPath(projectPath), 'project', projectPath)
    this.watchFile(getLocalSettingsPath(projectPath), 'local', projectPath)
  }

  unwatchProject(projectPath: string): void {
    const projectFile = getProjectSettingsPath(projectPath)
    const localFile = getLocalSettingsPath(projectPath)
    for (const file of [projectFile, localFile]) {
      const watcher = this.watchers.get(file)
      if (watcher) {
        watcher.close()
        this.watchers.delete(file)
      }
    }
  }

  private watchFile(filePath: string, scope: SettingsScope, projectPath: string): void {
    if (this.watchers.has(filePath)) return

    // Watch the parent directory for the file (in case it doesn't exist yet)
    const dir = dirname(filePath)
    const fileName = filePath.split('/').pop() || filePath.split('\\').pop() || ''

    try {
      const watcher = watch(dir, {
        ignoreInitial: true,
        depth: 0,
        awaitWriteFinish: { stabilityThreshold: 100, pollInterval: 50 },
      })

      watcher.on('all', (event, changedPath) => {
        if (!changedPath.endsWith(fileName)) return
        if (event !== 'change' && event !== 'add') return

        // Debounce 300ms
        const key = filePath
        const existing = this.debounceTimers.get(key)
        if (existing) clearTimeout(existing)

        this.debounceTimers.set(key, setTimeout(() => {
          this.debounceTimers.delete(key)
          this.notifyChange(projectPath)
        }, 300))
      })

      this.watchers.set(filePath, watcher)
    } catch {
      // Directory might not exist yet — that's fine
    }
  }

  private notifyChange(projectPath: string): void {
    if (this.window && !this.window.isDestroyed()) {
      // Re-read and send full state
      const all = this.readAll(projectPath)
      this.window.webContents.send('claude-settings:changed', projectPath, all)
    }
  }

  // ─── Cleanup ───

  destroy(): void {
    for (const watcher of this.watchers.values()) {
      watcher.close()
    }
    this.watchers.clear()
    for (const timer of this.debounceTimers.values()) {
      clearTimeout(timer)
    }
    this.debounceTimers.clear()
    this.window = null
  }
}
