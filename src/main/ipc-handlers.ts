import { ipcMain, app, dialog, shell, nativeTheme, type BrowserWindow } from 'electron'
import { readdir, readFile, writeFile, mkdir, rm, rename, stat } from 'fs/promises'
import { execFile } from 'child_process'
import { promisify } from 'util'
import { join } from 'path'

const execFileAsync = promisify(execFile)
import { watch, type FSWatcher } from 'chokidar'
import { ClaudeProcessManager } from './claude-process-manager'
import { TerminalManager } from './terminal-manager'
import { FileServerManager } from './file-server'
import { ClaudeSettingsManager } from './claude-settings-manager'
import { AutoSaveManager } from './auto-save-manager'
import { saveSession, loadSession, listSessions, deleteSession } from './session-manager'
import * as settingsManager from './settings-manager'
import type { SpawnConfig, FileTreeEntry, SessionData, TerminalSpawnConfig } from '../shared/types'
import type { SettingsScope, RuleType, HookEntry, McpServerConfig } from '../shared/claude-settings-types'

let manager: ClaudeProcessManager | null = null
let terminalManager: TerminalManager | null = null
let fileServerManager: FileServerManager | null = null
let claudeSettingsManager: ClaudeSettingsManager | null = null
let autoSaveManager: AutoSaveManager | null = null
const watchers = new Map<string, FSWatcher>()

const IGNORED = [/node_modules/, /\.git/, /__pycache__/, /(^|[/\\])\../]

async function buildFileTree(dirPath: string, depth: number, maxDepth: number, showHidden = false): Promise<FileTreeEntry[]> {
  if (depth >= maxDepth) return []

  let entries
  try {
    entries = await readdir(dirPath, { withFileTypes: true })
  } catch {
    return []
  }

  // Filter noise; optionally include dotfiles
  const filtered = entries.filter((e) => {
    if (e.name === 'node_modules' || e.name === '__pycache__') return false
    if (e.name === '.git') return false
    if (!showHidden && e.name.startsWith('.')) return false
    return true
  })

  // Sort: directories first, then alphabetical
  filtered.sort((a, b) => {
    if (a.isDirectory() !== b.isDirectory()) return a.isDirectory() ? -1 : 1
    return a.name.localeCompare(b.name)
  })

  const result: FileTreeEntry[] = []
  for (const entry of filtered) {
    const fullPath = join(dirPath, entry.name)
    const node: FileTreeEntry = {
      name: entry.name,
      path: fullPath,
      isDirectory: entry.isDirectory()
    }
    if (entry.isDirectory() && depth < maxDepth - 1) {
      node.children = await buildFileTree(fullPath, depth + 1, maxDepth, showHidden)
    }
    result.push(node)
  }
  return result
}

export function registerIpcHandlers(window: BrowserWindow): void {
  manager = new ClaudeProcessManager(window)
  terminalManager = new TerminalManager(window)
  fileServerManager = new FileServerManager()
  claudeSettingsManager = new ClaudeSettingsManager(window)
  autoSaveManager = new AutoSaveManager(window)
  autoSaveManager.start()

  ipcMain.on('claude:spawn', (_event, config: SpawnConfig) => {
    const processId = manager!.createProcess(config)
    console.log(`[IPC] Created process ${processId}`)
    window.webContents.send('claude:spawned', processId, config)
  })

  ipcMain.on('claude:send-message', (_event, processId: string, message: string, extraArgs?: string[]) => {
    console.log(`[IPC] send-message to ${processId}: ${message.substring(0, 100)}`)
    manager!.sendMessage(processId, message, extraArgs)
  })

  ipcMain.on('claude:stop', (_event, processId: string) => {
    manager!.stop(processId)
  })

  ipcMain.handle('dialog:select-directory', async () => {
    const result = await dialog.showOpenDialog(window, {
      properties: ['openDirectory'],
      title: 'Select Project Directory'
    })
    if (result.canceled || result.filePaths.length === 0) return null
    return result.filePaths[0]
  })

  ipcMain.handle('fs:list-directory', async (_event, dirPath: string, depth?: number, showHidden?: boolean) => {
    return buildFileTree(dirPath, 0, depth ?? 3, showHidden ?? false)
  })

  // ─── File Watching ───

  ipcMain.on('fs:watch', (_event, dirPath: string) => {
    if (watchers.has(dirPath)) return

    const watcher = watch(dirPath, {
      ignored: IGNORED,
      ignoreInitial: true,
      depth: 10,
      awaitWriteFinish: { stabilityThreshold: 200, pollInterval: 50 }
    })

    const emit = (type: string, filePath: string) => {
      if (!window.isDestroyed()) {
        window.webContents.send('fs:change', { type, path: filePath, rootPath: dirPath })
      }
    }

    watcher
      .on('add', (p) => emit('add', p))
      .on('unlink', (p) => emit('unlink', p))
      .on('addDir', (p) => emit('addDir', p))
      .on('unlinkDir', (p) => emit('unlinkDir', p))
      .on('change', (p) => emit('change', p))

    watchers.set(dirPath, watcher)
  })

  ipcMain.on('fs:unwatch', (_event, dirPath: string) => {
    const watcher = watchers.get(dirPath)
    if (watcher) {
      watcher.close()
      watchers.delete(dirPath)
    }
  })

  // ─── File CRUD ───

  ipcMain.handle('fs:create-file', async (_event, filePath: string) => {
    try {
      await writeFile(filePath, '', { flag: 'wx' })
      return { success: true }
    } catch (err: any) {
      return { success: false, error: err.message }
    }
  })

  ipcMain.handle('fs:create-folder', async (_event, folderPath: string) => {
    try {
      await mkdir(folderPath, { recursive: false })
      return { success: true }
    } catch (err: any) {
      return { success: false, error: err.message }
    }
  })

  ipcMain.handle('fs:delete', async (_event, entryPath: string, trash: boolean) => {
    try {
      if (trash) {
        await shell.trashItem(entryPath)
      } else {
        await rm(entryPath, { recursive: true })
      }
      return { success: true }
    } catch (err: any) {
      return { success: false, error: err.message }
    }
  })

  ipcMain.handle('fs:rename', async (_event, oldPath: string, newPath: string) => {
    try {
      await rename(oldPath, newPath)
      return { success: true }
    } catch (err: any) {
      return { success: false, error: err.message }
    }
  })

  ipcMain.handle('fs:read-file', async (_event, filePath: string) => {
    try {
      const content = await readFile(filePath, 'utf-8')
      return { success: true, content }
    } catch (err: any) {
      return { success: false, error: err.message }
    }
  })

  ipcMain.handle('fs:read-file-base64', async (_event, filePath: string) => {
    try {
      const buffer = await readFile(filePath)
      return { success: true, data: buffer.toString('base64') }
    } catch (err: any) {
      return { success: false, error: err.message }
    }
  })

  ipcMain.handle('fs:write-file', async (_event, filePath: string, content: string) => {
    try {
      // Ensure parent directory exists
      const dir = filePath.substring(0, filePath.lastIndexOf('/'))
      await mkdir(dir, { recursive: true })
      await writeFile(filePath, content, 'utf-8')
      return { success: true }
    } catch (err: any) {
      return { success: false, error: err.message }
    }
  })

  // ─── Terminal ───

  ipcMain.handle('terminal:spawn', async (_event, config: TerminalSpawnConfig) => {
    return terminalManager!.spawn(config)
  })

  ipcMain.on('terminal:write', (_event, ptyId: string, data: string) => {
    terminalManager!.write(ptyId, data)
  })

  ipcMain.on('terminal:resize', (_event, ptyId: string, cols: number, rows: number) => {
    terminalManager!.resize(ptyId, cols, rows)
  })

  ipcMain.on('terminal:kill', (_event, ptyId: string) => {
    terminalManager!.kill(ptyId)
  })

  ipcMain.handle('terminal:scrollback', (_event, ptyId: string) => {
    return terminalManager!.getScrollback(ptyId)
  })

  // ─── Git ───

  ipcMain.handle('git:diff-file', async (_event, filePath: string) => {
    try {
      const dir = filePath.substring(0, filePath.lastIndexOf('/'))
      const { stdout } = await execFileAsync('git', ['diff', 'HEAD', '--unified=0', '--', filePath], { cwd: dir })
      return { success: true, diff: stdout }
    } catch {
      return { success: false }
    }
  })

  ipcMain.handle('git:init', async (_event, cwd: string) => {
    try {
      await execFileAsync('git', ['init'], { cwd })
      return { success: true }
    } catch (err: any) {
      return { success: false, error: err.message }
    }
  })

  ipcMain.handle('fs:stat', async (_event, filePath: string) => {
    try {
      const stats = await stat(filePath)
      return { exists: true, isDirectory: stats.isDirectory() }
    } catch {
      return { exists: false, isDirectory: false }
    }
  })

  // ─── Session Persistence ───

  ipcMain.handle('session:save', async (_event, data: SessionData) => {
    return saveSession(data)
  })

  ipcMain.handle('session:load', async () => {
    return loadSession()
  })

  ipcMain.handle('session:list', async () => {
    return listSessions()
  })

  ipcMain.handle('session:load-by-name', async (_event, name: string) => {
    return loadSession(name)
  })

  ipcMain.handle('session:delete', async (_event, name: string) => {
    return deleteSession(name)
  })

  // ─── Settings ───

  ipcMain.handle('settings:get', () => {
    return settingsManager.getSettings()
  })

  ipcMain.handle('settings:update', (_event, partial: Record<string, unknown>) => {
    return settingsManager.updateSettings(partial)
  })

  ipcMain.handle('settings:reset', () => {
    return settingsManager.resetSettings()
  })

  // ─── Theme ───

  ipcMain.on('theme:set-native', (_event, themeType: 'dark' | 'light') => {
    nativeTheme.themeSource = themeType
  })

  // ─── File Server ───

  ipcMain.handle('file-server:start', async (_event, rootDir: string) => {
    return fileServerManager!.startServer(rootDir)
  })

  ipcMain.handle('file-server:stop', async (_event, serverId: string) => {
    fileServerManager!.stopServer(serverId)
  })

  // ─── Auto-Save ───

  ipcMain.handle('autosave:check-recovery', async () => {
    return autoSaveManager!.checkRecovery()
  })

  ipcMain.handle('autosave:load', async () => {
    return autoSaveManager!.loadAutoSave()
  })

  ipcMain.on('autosave:save', async (_event, data: SessionData) => {
    await autoSaveManager!.save(data)
  })

  ipcMain.on('autosave:force', () => {
    autoSaveManager!.requestSave()
  })

  // ─── Claude Settings (Claude Code's own settings files) ───

  ipcMain.handle('claude-settings:read-all', (_event, projectPath: string) => {
    return claudeSettingsManager!.readAll(projectPath)
  })

  ipcMain.handle('claude-settings:read-scope', (_event, projectPath: string, scope: SettingsScope) => {
    return claudeSettingsManager!.readScope(projectPath, scope)
  })

  ipcMain.handle('claude-settings:write-scope', (_event, projectPath: string, scope: SettingsScope, partial: Record<string, unknown>) => {
    claudeSettingsManager!.writeScope(projectPath, scope, partial)
    return claudeSettingsManager!.readAll(projectPath)
  })

  ipcMain.handle('claude-settings:add-permission', (_event, projectPath: string, scope: SettingsScope, type: RuleType, rule: string) => {
    claudeSettingsManager!.addPermissionRule(projectPath, scope, type, rule)
    return claudeSettingsManager!.readAll(projectPath)
  })

  ipcMain.handle('claude-settings:remove-permission', (_event, projectPath: string, scope: SettingsScope, type: RuleType, rule: string) => {
    claudeSettingsManager!.removePermissionRule(projectPath, scope, type, rule)
    return claudeSettingsManager!.readAll(projectPath)
  })

  ipcMain.handle('claude-settings:add-hook', (_event, projectPath: string, scope: SettingsScope, event: string, hook: HookEntry) => {
    claudeSettingsManager!.addHook(projectPath, scope, event, hook)
    return claudeSettingsManager!.readAll(projectPath)
  })

  ipcMain.handle('claude-settings:remove-hook', (_event, projectPath: string, scope: SettingsScope, event: string, index: number) => {
    claudeSettingsManager!.removeHook(projectPath, scope, event, index)
    return claudeSettingsManager!.readAll(projectPath)
  })

  ipcMain.handle('claude-settings:update-hook', (_event, projectPath: string, scope: SettingsScope, event: string, index: number, hook: HookEntry) => {
    claudeSettingsManager!.updateHook(projectPath, scope, event, index, hook)
    return claudeSettingsManager!.readAll(projectPath)
  })

  ipcMain.handle('claude-settings:add-mcp', (_event, projectPath: string, scope: SettingsScope, name: string, config: McpServerConfig) => {
    claudeSettingsManager!.addMcpServer(projectPath, scope, name, config)
    return claudeSettingsManager!.readAll(projectPath)
  })

  ipcMain.handle('claude-settings:remove-mcp', (_event, projectPath: string, scope: SettingsScope, name: string) => {
    claudeSettingsManager!.removeMcpServer(projectPath, scope, name)
    return claudeSettingsManager!.readAll(projectPath)
  })

  ipcMain.handle('claude-settings:update-mcp', (_event, projectPath: string, scope: SettingsScope, name: string, config: McpServerConfig) => {
    claudeSettingsManager!.updateMcpServer(projectPath, scope, name, config)
    return claudeSettingsManager!.readAll(projectPath)
  })

  ipcMain.handle('claude-settings:set-disable-hooks', (_event, projectPath: string, scope: SettingsScope, disabled: boolean) => {
    claudeSettingsManager!.setDisableAllHooks(projectPath, scope, disabled)
    return claudeSettingsManager!.readAll(projectPath)
  })

  ipcMain.on('claude-settings:watch-project', (_event, projectPath: string) => {
    claudeSettingsManager!.watchProject(projectPath)
  })

  ipcMain.on('claude-settings:unwatch-project', (_event, projectPath: string) => {
    claudeSettingsManager!.unwatchProject(projectPath)
  })

  // ─── Cleanup ───

  app.on('before-quit', () => {
    autoSaveManager?.requestSave()
    manager?.stopAll()
    terminalManager?.killAll()
    fileServerManager?.stopAll()
    claudeSettingsManager?.destroy()
    autoSaveManager?.destroy()
    for (const w of watchers.values()) w.close()
    watchers.clear()
  })

  window.on('closed', () => {
    manager?.stopAll()
    manager = null
    terminalManager?.killAll()
    terminalManager = null
    fileServerManager?.stopAll()
    fileServerManager = null
    claudeSettingsManager?.destroy()
    claudeSettingsManager = null
    autoSaveManager?.destroy()
    autoSaveManager = null
    for (const w of watchers.values()) w.close()
    watchers.clear()
  })
}
